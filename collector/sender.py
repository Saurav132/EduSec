"""
HTTP Event Sender for EduSec SIEM Collector.
Delivers normalized security events to Spring Boot backend API with
ingest-key authentication, idempotent POST semantics, and bounded retry logic.
"""

import http.client
import json
import logging
import os
import time
from typing import Any, Dict, Optional
import urllib.error
import urllib.parse
import urllib.request

logger = logging.getLogger("edusec.collector.sender")

INGEST_KEY_ENV_VAR = "EDUSEC_AUTH_INGEST_KEY"
INGEST_KEY_HEADER = "X-EduSec-Ingest-Key"
DEFAULT_MAX_BACKOFF_SECONDS = 30.0


class AuthenticationError(Exception):
    """Raised when collector authentication is misconfigured or rejected (HTTP 401/403)."""
    pass


class DeliveryError(Exception):
    """Raised when an event cannot be delivered after exhausting all retries."""
    pass


class EventValidationError(Exception):
    """Raised when the backend rejects an event as invalid (HTTP 422)."""
    pass


class EventConflictError(Exception):
    """Raised when an existing event ID in backend has a conflicting payload (HTTP 409)."""
    pass


class EventSender:
    """Manages resilient authenticated HTTP transmission of events to the EduSec backend."""

    def __init__(
        self,
        api_base_url: str = "http://127.0.0.1:8080/api/v1",
        ingest_key: Optional[str] = None,
        max_retries: int = 3,
        backoff_base: float = 1.5,
        timeout: float = 5.0,
        max_backoff_seconds: float = DEFAULT_MAX_BACKOFF_SECONDS
    ):
        if not isinstance(api_base_url, str) or not api_base_url.strip():
            raise ValueError("api_base_url must be a non-empty http(s) URL.")
        parsed_url = urllib.parse.urlparse(api_base_url.strip())
        if parsed_url.scheme.lower() not in ("http", "https") or not parsed_url.netloc:
            raise ValueError(f"Invalid api_base_url '{api_base_url}': must use http:// or https:// with host.")
        if backoff_base < 1.0:
            raise ValueError("backoff_base must be >= 1.0.")
        if timeout <= 0:
            raise ValueError("timeout must be > 0.")

        self.api_base_url = api_base_url.strip().rstrip("/")
        self.events_url = f"{self.api_base_url}/events"
        self._ingest_key = os.environ.get(INGEST_KEY_ENV_VAR) if ingest_key is None else ingest_key
        self.max_retries = max(1, max_retries)
        self.backoff_base = backoff_base
        self.timeout = timeout
        self.max_backoff_seconds = max(1.0, max_backoff_seconds)

    def _require_ingest_key(self) -> str:
        if not self._ingest_key or not isinstance(self._ingest_key, str) or not self._ingest_key.strip():
            raise AuthenticationError(
                f"Collector ingest key is missing or empty. Set the {INGEST_KEY_ENV_VAR} environment variable."
            )
        return self._ingest_key

    def send_event(self, event: Dict[str, Any]) -> bool:
        """
        Sends an event to POST /api/v1/events using the dedicated collector ingest key.
        Relies on atomic backend idempotency on POST /api/v1/events:
        - HTTP 201: Created -> delivery confirmed.
        - HTTP 200: Identical duplicate already stored -> delivery confirmed.
        - HTTP 409: Conflicting payload for event ID -> raises EventConflictError without retry.
        - HTTP 401/403: Authentication failure -> raises AuthenticationError without retry.
        - HTTP 422: Validation error -> raises EventValidationError without retry.
        - HTTP 400 / other non-retryable 4xx -> raises DeliveryError without retry.
        - HTTP 5xx / 429 / network & HTTP protocol errors -> bounded retries with backoff, then DeliveryError.
        """
        ingest_key = self._require_ingest_key()

        event_id = event.get("id")
        if not event_id:
            raise ValueError("Event must contain a valid 'id' for idempotent tracking.")

        payload_bytes = json.dumps(event).encode("utf-8")
        headers = {
            "Content-Type": "application/json",
            "Accept": "application/json",
            "User-Agent": "EduSec-Linux-Collector/1.0",
            INGEST_KEY_HEADER: ingest_key,
        }

        last_error = None
        for attempt in range(1, self.max_retries + 1):
            req = urllib.request.Request(self.events_url, data=payload_bytes, headers=headers, method="POST")
            retry_after_seconds: Optional[float] = None
            try:
                with urllib.request.urlopen(req, timeout=self.timeout) as resp:
                    if resp.status in (200, 201):
                        logger.debug("Successfully ingested event %s (status %d)", event_id, resp.status)
                        return True
                    last_error = f"Unexpected HTTP status {resp.status}"

            except urllib.error.HTTPError as http_err:
                error_detail = self._read_error_body(http_err)

                if http_err.code in (401, 403):
                    logger.error(
                        "Collector authentication failed (HTTP %d) while sending event %s: %s",
                        http_err.code, event_id, error_detail
                    )
                    raise AuthenticationError(
                        f"Collector authentication failed with HTTP {http_err.code}. "
                        f"Verify {INGEST_KEY_ENV_VAR} configuration: {error_detail}"
                    ) from http_err

                if http_err.code == 409:
                    logger.error("Event ID conflict (HTTP 409) for event %s: %s", event_id, error_detail)
                    raise EventConflictError(
                        f"Event ID {event_id} conflict (HTTP 409): {error_detail}"
                    ) from http_err

                if http_err.code == 422:
                    logger.error("Backend validation rejected event %s (HTTP 422): %s", event_id, error_detail)
                    raise EventValidationError(f"Backend rejected event: {error_detail}") from http_err

                if 500 <= http_err.code < 600 or http_err.code == 429:
                    if http_err.code == 429:
                        retry_after_seconds = self._parse_retry_after(http_err)
                    logger.warning(
                        "Retryable HTTP %d sending event %s on attempt %d/%d: %s",
                        http_err.code, event_id, attempt, self.max_retries, error_detail
                    )
                    last_error = f"HTTP {http_err.code}: {error_detail}"
                else:
                    # 400 and all other non-429 4xx responses are non-retryable
                    logger.error(
                        "Non-retryable HTTP %d sending event %s: %s",
                        http_err.code, event_id, error_detail
                    )
                    raise DeliveryError(f"Non-retryable HTTP {http_err.code} delivering event {event_id}: {error_detail}") from http_err

            except (urllib.error.URLError, http.client.HTTPException, TimeoutError, OSError) as net_err:
                logger.warning(
                    "Network or HTTP protocol error sending event %s on attempt %d/%d: %s",
                    event_id, attempt, self.max_retries, net_err
                )
                last_error = str(net_err)

            if attempt < self.max_retries:
                sleep_sec = min(self.backoff_base ** attempt, self.max_backoff_seconds)
                if retry_after_seconds is not None:
                    sleep_sec = min(max(sleep_sec, retry_after_seconds), self.max_backoff_seconds)
                logger.info("Retrying event %s in %.1f seconds...", event_id, sleep_sec)
                time.sleep(sleep_sec)

        raise DeliveryError(f"Failed to deliver event {event_id} after {self.max_retries} attempts: {last_error}")

    @staticmethod
    def _parse_retry_after(http_err: urllib.error.HTTPError) -> Optional[float]:
        headers = getattr(http_err, "headers", None)
        if not headers:
            return None
        raw_val = headers.get("Retry-After")
        if not raw_val:
            return None
        try:
            parsed = float(str(raw_val).strip())
            return parsed if parsed > 0 else None
        except ValueError:
            return None

    @staticmethod
    def _read_error_body(http_err: urllib.error.HTTPError) -> str:
        try:
            body = http_err.read().decode("utf-8", errors="replace").strip()
            return body if body else (http_err.reason or "Unknown HTTP error")
        except Exception:
            return http_err.reason or "Unknown HTTP error"
