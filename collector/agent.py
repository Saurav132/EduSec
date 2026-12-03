"""
EduSec Systemd Journal Log Collector Agent.
Polls journalctl for authentication and security events, normalizes them,
delivers them to the Spring Boot SIEM backend, and maintains atomic checkpoints.
"""

import argparse
import json
import logging
import os
import signal
import subprocess
import sys
import threading
import urllib.parse
from typing import Any, Dict, List, Optional

from collector.checkpoint import DEFAULT_MAX_REJECTED_BYTES, CheckpointManager
from collector.parser import parse_journal_entry
from collector.sender import (
    DEFAULT_MAX_BACKOFF_SECONDS,
    INGEST_KEY_ENV_VAR,
    AuthenticationError,
    DeliveryError,
    EventConflictError,
    EventSender,
    EventValidationError,
)

# Exit codes (coordinated with systemd RestartPreventExitStatus=2 so permanent auth/409/422/config errors halt cleanly)
EXIT_OK = 0
EXIT_FATAL = 1
EXIT_OPERATOR_INTERVENTION = 2

DEFAULT_JOURNALCTL_TIMEOUT_SECONDS = 15.0


class ConfigurationError(Exception):
    """Raised when collector configuration is missing, unparseable, or invalid."""
    pass

# Configure clean logging
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S"
)
logger = logging.getLogger("edusec.collector.agent")


class JournalCollectorAgent:
    """Orchestrates systemd journal ingestion, event normalization, and delivery."""

    def __init__(self, config_path: str, dry_run: bool = False):
        self.config_path = os.path.abspath(config_path)
        self.config = self._load_config(self.config_path)
        self.dry_run = dry_run
        self.running = True
        self.exit_code = EXIT_OK
        self._stop_event = threading.Event()

        for forbidden_key_field in ("ingest_key", "admin_key", "api_key", "proxy_secret", "password", "admin_password"):
            if self.config.get(forbidden_key_field):
                raise AuthenticationError(
                    f"Hardcoded '{forbidden_key_field}' is not permitted in {self.config_path}. "
                    f"Provide the collector key via the {INGEST_KEY_ENV_VAR} environment variable."
                )

        self._validate_config(self.config)

        ingest_key = os.environ.get(INGEST_KEY_ENV_VAR)
        if not self.dry_run and (not ingest_key or not ingest_key.strip()):
            raise AuthenticationError(
                f"Missing required collector ingest key in environment variable {INGEST_KEY_ENV_VAR}."
            )

        state_file = self.config.get("state_file", "~/.local/state/edusec/collector_cursor.json")
        max_rejected_bytes = int(self.config.get("max_rejected_bytes", DEFAULT_MAX_REJECTED_BYTES))
        self.checkpoint_mgr = CheckpointManager(state_file, max_rejected_bytes=max_rejected_bytes)

        self.sender = EventSender(
            api_base_url=self.config.get("api_base_url", "http://127.0.0.1:8080/api/v1"),
            ingest_key=ingest_key,
            max_retries=int(self.config.get("max_retries", 3)),
            backoff_base=float(self.config.get("retry_backoff_base", 1.5)),
            timeout=float(self.config.get("timeout_seconds", 5.0)),
            max_backoff_seconds=float(self.config.get("max_backoff_seconds", DEFAULT_MAX_BACKOFF_SECONDS)),
        )

        self.poll_interval = float(self.config.get("poll_interval_seconds", 2.0))
        self.batch_size = int(self.config.get("batch_size", 100))
        self.max_message_chars = int(self.config.get("max_message_chars", 256))
        self.initial_position = str(self.config.get("initial_position", "tail")).strip().lower()
        self.journalctl_timeout = float(
            self.config.get("journalctl_timeout_seconds", DEFAULT_JOURNALCTL_TIMEOUT_SECONDS)
        )

        # Track active cursor in memory and last confirmed persisted cursor on disk
        state = self.checkpoint_mgr.load()
        self.current_cursor = state.get("cursor") if state else None
        self._last_persisted_cursor = self.current_cursor
        self._unpersisted_filtered_cursor: Optional[str] = None

        self._setup_signals()

    def _setup_signals(self):
        """Catch termination signals to enable clean shutdown."""
        if threading.current_thread() is threading.main_thread():
            signal.signal(signal.SIGINT, self._handle_shutdown)
            signal.signal(signal.SIGTERM, self._handle_shutdown)

    def _handle_shutdown(self, signum, frame):
        logger.info("Received termination signal (%d). Shutting down gracefully...", signum)
        self.running = False
        self._stop_event.set()

    @staticmethod
    def _load_config(path: str) -> Dict[str, Any]:
        """Loads configuration strictly from JSON file (fail-closed on missing or invalid config)."""
        if not os.path.isfile(path):
            raise ConfigurationError(f"Collector config file not found: {path}")
        try:
            with open(path, "r", encoding="utf-8") as f:
                data = json.load(f)
        except json.JSONDecodeError as exc:
            raise ConfigurationError(f"Invalid JSON in collector config {path}: {exc}") from exc
        except OSError as exc:
            raise ConfigurationError(f"Unable to read collector config {path}: {exc}") from exc

        if not isinstance(data, dict):
            raise ConfigurationError(f"Collector config {path} must be a JSON object.")
        return data

    @staticmethod
    def _validate_config(config: Dict[str, Any]) -> None:
        api_base_url = config.get("api_base_url", "http://127.0.0.1:8080/api/v1")
        if not isinstance(api_base_url, str) or not api_base_url.strip():
            raise ConfigurationError("Config 'api_base_url' must be a non-empty http(s) URL.")
        parsed = urllib.parse.urlparse(api_base_url.strip())
        if parsed.scheme.lower() not in ("http", "https") or not parsed.netloc:
            raise ConfigurationError(f"Invalid 'api_base_url' in config: {api_base_url}")

        state_file = config.get("state_file", "~/.local/state/edusec/collector_cursor.json")
        if not isinstance(state_file, str) or not state_file.strip():
            raise ConfigurationError("Config 'state_file' must be a non-empty path string.")

        initial_pos = str(config.get("initial_position", "tail")).strip().lower()
        if initial_pos not in ("tail", "head"):
            raise ConfigurationError("Config 'initial_position' must be 'tail' or 'head'.")

        positive_floats = {
            "poll_interval_seconds": config.get("poll_interval_seconds", 2.0),
            "timeout_seconds": config.get("timeout_seconds", 5.0),
            "journalctl_timeout_seconds": config.get("journalctl_timeout_seconds", DEFAULT_JOURNALCTL_TIMEOUT_SECONDS),
        }
        for name, val in positive_floats.items():
            try:
                if float(val) <= 0:
                    raise ValueError
            except (TypeError, ValueError) as exc:
                raise ConfigurationError(f"Config '{name}' must be > 0 (got {val!r}).") from exc

        try:
            if float(config.get("retry_backoff_base", 1.5)) < 1.0:
                raise ValueError
            if float(config.get("max_backoff_seconds", DEFAULT_MAX_BACKOFF_SECONDS)) < 1.0:
                raise ValueError
        except (TypeError, ValueError) as exc:
            raise ConfigurationError("Config 'retry_backoff_base' and 'max_backoff_seconds' must be >= 1.0.") from exc

        positive_ints = {
            "batch_size": (config.get("batch_size", 100), 1),
            "max_retries": (config.get("max_retries", 3), 1),
            "max_message_chars": (config.get("max_message_chars", 256), 1),
            "max_rejected_bytes": (config.get("max_rejected_bytes", DEFAULT_MAX_REJECTED_BYTES), 1024),
        }
        for name, (val, minimum) in positive_ints.items():
            try:
                if isinstance(val, bool) or int(val) < minimum:
                    raise ValueError
            except (TypeError, ValueError) as exc:
                raise ConfigurationError(f"Config '{name}' must be an integer >= {minimum} (got {val!r}).") from exc

    def get_initial_cursor(self) -> Optional[str]:
        """
        Retrieves an initial cursor from journalctl if no checkpoint exists.
        When initial_position is 'tail', finds the current journal tail cursor.
        """
        if self.current_cursor:
            return self.current_cursor

        if self.initial_position == "tail":
            logger.info("No checkpoint found. Seeking to journal tail to avoid historical flood...")
            try:
                cmd = ["journalctl", "-n", "1", "-o", "json"]
                result = subprocess.run(
                    cmd,
                    capture_output=True,
                    text=True,
                    check=True,
                    timeout=self.journalctl_timeout,
                )
                lines = result.stdout.strip().splitlines()
                if lines:
                    last_record = json.loads(lines[-1])
                    cursor = last_record.get("__CURSOR")
                    if cursor:
                        if not self.dry_run:
                            if not self.checkpoint_mgr.save(cursor, metadata={"init": "tail"}):
                                logger.critical("Failed to persist initial tail checkpoint. Stopping collector.")
                                self.exit_code = EXIT_OPERATOR_INTERVENTION
                                self.running = False
                                return None
                            self._last_persisted_cursor = cursor
                            self._unpersisted_filtered_cursor = None
                            logger.info("Initialized starting checkpoint at cursor: %s", cursor[:32] + "...")
                        else:
                            logger.info("[DRY RUN] Initialized starting in-memory cursor at tail: %s", cursor[:32] + "...")
                        return cursor
            except Exception as exc:
                logger.warning("Could not determine tail cursor: %s. Will start from head.", exc)

        return None

    def fetch_journal_entries(self, cursor: Optional[str], limit: int) -> List[Dict[str, Any]]:
        """
        Executes journalctl -o json to retrieve a batch of chronological journal records.
        """
        cmd = ["journalctl", "-o", "json", "-n", str(limit)]
        if cursor:
            cmd.extend(["--after-cursor", cursor])

        try:
            proc = subprocess.run(
                cmd,
                capture_output=True,
                text=True,
                check=False,
                timeout=self.journalctl_timeout,
            )
            if proc.returncode != 0:
                logger.error("journalctl command failed (code %d): %s", proc.returncode, proc.stderr.strip())
                return []

            entries = []
            for line in proc.stdout.splitlines():
                line = line.strip()
                if not line:
                    continue
                try:
                    entries.append(json.loads(line))
                except json.JSONDecodeError:
                    logger.debug("Skipping unparseable journal output line: %s", line[:50])
            return entries
        except subprocess.TimeoutExpired:
            logger.error("Timed out after %.1fs invoking journalctl.", self.journalctl_timeout)
            return []
        except FileNotFoundError:
            logger.critical("journalctl binary not found in PATH!")
            return []
        except Exception as exc:
            logger.error("Error invoking journalctl: %s", exc)
            return []

    def process_entry(self, entry: Dict[str, Any]) -> bool:
        """
        Processes a single journal record: parses, dispatches, and updates cursor.
        Returns True if processing succeeded and loop may continue.
        Returns False if a fatal delivery error occurred (checkpoint is NOT advanced).
        """
        cursor = entry.get("__CURSOR")
        if not cursor:
            return True

        parsed = parse_journal_entry(entry, max_msg_len=self.max_message_chars)
        if parsed is None:
            # Intentionally filtered or non-security event.
            # Advance in-memory cursor so subsequent batch will continue forward.
            self.current_cursor = cursor
            if not self.dry_run:
                self._unpersisted_filtered_cursor = cursor
            return True

        # Candidate security event recognized
        logger.info(
            "Parsed security event [type=%s, outcome=%s, user=%s, ip=%s]",
            parsed.get("event_type"),
            parsed.get("outcome"),
            parsed.get("username"),
            parsed.get("source_ip")
        )

        if self.dry_run:
            logger.info("[DRY RUN] Would send: %s", json.dumps(parsed, indent=2))
            self.current_cursor = cursor
            return True

        # Send to API
        try:
            self.sender.send_event(parsed)
            # Confirm delivery before persisting checkpoint; advance cursor only if save succeeds
            if not self.checkpoint_mgr.save(cursor, last_event_id=parsed.get("id")):
                logger.critical(
                    "Failed to persist checkpoint after delivering event %s. "
                    "Stopping collector without advancing in-memory cursor.",
                    parsed.get("id")
                )
                self.current_cursor = self._last_persisted_cursor
                self._unpersisted_filtered_cursor = None
                self.exit_code = EXIT_OPERATOR_INTERVENTION
                self.running = False
                return False
            self.current_cursor = cursor
            self._last_persisted_cursor = cursor
            self._unpersisted_filtered_cursor = None
            return True
        except AuthenticationError as auth_err:
            logger.critical(
                "Authentication error delivering event %s: %s. Stopping collector without advancing checkpoint.",
                parsed.get("id"),
                auth_err
            )
            self.exit_code = EXIT_OPERATOR_INTERVENTION
            self.running = False
            return False
        except EventConflictError as conflict_err:
            logger.error(
                "Event ID conflict for %s: %s. Stopping without advancing checkpoint or retrying.",
                parsed.get("id"),
                conflict_err
            )
            self.exit_code = EXIT_OPERATOR_INTERVENTION
            self.running = False
            return False
        except EventValidationError as val_err:
            rejected_path = self.checkpoint_mgr.record_rejected_event(
                parsed,
                str(val_err),
                cursor=cursor
            )
            logger.critical(
                "Validation error (HTTP 422) for event %s: %s. Preserved event at %s and halting without advancing checkpoint.",
                parsed.get("id"),
                val_err,
                rejected_path or "<in-memory only>"
            )
            self.exit_code = EXIT_OPERATOR_INTERVENTION
            self.running = False
            return False
        except DeliveryError as deliv_err:
            logger.error("Delivery failed for event %s: %s", parsed.get("id"), deliv_err)
            # DO NOT ADVANCE CHECKPOINT. Return False to pause and retry next cycle.
            return False

    def run_cycle(self) -> int:
        """
        Runs one iteration of journal reading and processing.
        Returns number of events successfully processed.
        """
        if not self.current_cursor:
            self.current_cursor = self.get_initial_cursor()
            if not self.running:
                return 0

        entries = self.fetch_journal_entries(self.current_cursor, limit=self.batch_size)
        if not entries:
            logger.info("No new journal entries found after cursor. Journal is up to date.")
            return 0

        processed_count = 0

        for entry in entries:
            if not self.running:
                break

            success = self.process_entry(entry)
            if not success:
                # Stop batch immediately. Checkpoint remains at last confirmed event.
                logger.warning("Pausing batch processing due to delivery error. Will retry from checkpoint.")
                break

            processed_count += 1

        # Persist trailing filtered cursor only if unpersisted filtered entries advanced past
        # the last persisted security-event checkpoint (never overwrite last_event_id/metadata).
        if not self.dry_run and self._unpersisted_filtered_cursor:
            if not self.checkpoint_mgr.save(self._unpersisted_filtered_cursor):
                logger.critical(
                    "Failed to persist filtered cursor checkpoint. "
                    "Stopping collector without advancing in-memory cursor."
                )
                self.current_cursor = self._last_persisted_cursor
                self._unpersisted_filtered_cursor = None
                self.exit_code = EXIT_OPERATOR_INTERVENTION
                self.running = False
            else:
                self._last_persisted_cursor = self._unpersisted_filtered_cursor
                self._unpersisted_filtered_cursor = None

        return processed_count

    def start(self, run_once: bool = False) -> int:
        """Starts the collector agent main loop and returns process exit status."""
        logger.info("Starting EduSec Journal Collector Agent (PID %d)...", os.getpid())
        logger.info("API endpoint: %s", self.sender.events_url)
        logger.info("State file:   %s", self.checkpoint_mgr.state_file_path)

        while self.running:
            try:
                processed = self.run_cycle()
                if run_once:
                    logger.info("Single-cycle run requested. Exiting.")
                    break

                if processed == 0 and self.running:
                    self._stop_event.wait(timeout=self.poll_interval)
            except KeyboardInterrupt:
                self.running = False
                break
            except Exception as exc:
                logger.error("Unexpected error in collector cycle: %s", exc, exc_info=True)
                self._stop_event.wait(timeout=self.poll_interval)

        logger.info("EduSec Journal Collector Agent stopped cleanly (exit_code=%d).", self.exit_code)
        return self.exit_code


def main():
    parser = argparse.ArgumentParser(description="EduSec Linux Journal Collector Agent")
    parser.add_argument(
        "--config",
        default=os.path.join(os.path.dirname(__file__), "config.json"),
        help="Path to configuration file"
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Parse and log events without sending to backend"
    )
    parser.add_argument(
        "--once",
        action="store_true",
        help="Run a single collection cycle and exit"
    )
    args = parser.parse_args()

    try:
        agent = JournalCollectorAgent(config_path=args.config, dry_run=args.dry_run)
        sys.exit(agent.start(run_once=args.once))
    except (AuthenticationError, ConfigurationError) as exc:
        logger.critical("Collector configuration/authentication failure: %s", exc)
        sys.exit(EXIT_OPERATOR_INTERVENTION)
    except Exception as exc:
        logger.critical("Unexpected collector startup failure: %s", exc, exc_info=True)
        sys.exit(EXIT_FATAL)


if __name__ == "__main__":
    main()
