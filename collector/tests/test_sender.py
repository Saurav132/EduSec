"""
Unit tests for collector/sender.py.
Verifies ingest-key authentication headers, removal of GET verification fallback,
idempotent POST 200/201 handling, 409 conflicts, 401/403 auth failures,
bounded 5xx/network retries, and secret non-logging.
"""

import http.client
from io import BytesIO
import os
import unittest
from unittest.mock import patch
import urllib.error

from collector.sender import (
    INGEST_KEY_ENV_VAR,
    INGEST_KEY_HEADER,
    AuthenticationError,
    DeliveryError,
    EventConflictError,
    EventSender,
    EventValidationError,
)


class DummyHTTPResponse:
    def __init__(self, status: int, data: bytes):
        self.status = status
        self._data = data

    def read(self):
        return self._data

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc_val, exc_tb):
        pass


class TestEventSender(unittest.TestCase):

    def setUp(self):
        self.ingest_key = "test-collector-ingest-key-secret"
        self.sender = EventSender(
            api_base_url="http://127.0.0.1:8080/api/v1",
            ingest_key=self.ingest_key,
            max_retries=2,
            backoff_base=1.1,
            timeout=1.0
        )
        self.test_event = {
            "id": "test-uuid-1",
            "event_type": "authentication",
            "timestamp": "2026-10-18T12:00:00.000000Z",
            "source_ip": "192.168.1.100",
            "username": "admin",
            "outcome": "failure",
            "asset_id": "test-host",
            "metadata": {"test": "val"}
        }

    @patch("urllib.request.urlopen")
    def test_successful_201_delivery_sends_ingest_key_header_only_via_post(self, mock_urlopen):
        mock_urlopen.return_value = DummyHTTPResponse(201, b'{"id":"test-uuid-1"}')

        result = self.sender.send_event(self.test_event)
        self.assertTrue(result)
        self.assertEqual(mock_urlopen.call_count, 1)

        req = mock_urlopen.call_args[0][0]
        self.assertEqual(req.get_method(), "POST")
        self.assertEqual(req.full_url, "http://127.0.0.1:8080/api/v1/events")
        self.assertEqual(req.get_header(INGEST_KEY_HEADER.capitalize()), self.ingest_key)
        self.assertFalse(req.has_header("X-edusec-admin-key"))
        self.assertFalse(req.has_header("Authorization"))

    @patch("urllib.request.urlopen")
    def test_http_200_duplicate_treated_as_successful_delivery(self, mock_urlopen):
        mock_urlopen.return_value = DummyHTTPResponse(200, b'{"id":"test-uuid-1"}')

        result = self.sender.send_event(self.test_event)
        self.assertTrue(result)
        self.assertEqual(mock_urlopen.call_count, 1)
        self.assertEqual(mock_urlopen.call_args[0][0].get_method(), "POST")

    @patch("urllib.request.urlopen")
    def test_missing_or_empty_ingest_key_fails_before_http_and_never_uses_admin_key(self, mock_urlopen):
        with patch.dict(os.environ, {"EDUSEC_AUTH_ADMIN_KEY": "admin-should-never-be-used"}, clear=True):
            sender_no_key = EventSender(api_base_url="http://127.0.0.1:8080/api/v1")
            with self.assertRaises(AuthenticationError) as ctx:
                sender_no_key.send_event(self.test_event)
            self.assertIn(INGEST_KEY_ENV_VAR, str(ctx.exception))
            mock_urlopen.assert_not_called()

            sender_blank = EventSender(api_base_url="http://127.0.0.1:8080/api/v1", ingest_key="   ")
            with self.assertRaises(AuthenticationError):
                sender_blank.send_event(self.test_event)
            mock_urlopen.assert_not_called()

    @patch("urllib.request.urlopen")
    def test_reads_ingest_key_from_environment_variable(self, mock_urlopen):
        mock_urlopen.return_value = DummyHTTPResponse(201, b'{"id":"test-uuid-1"}')
        with patch.dict(os.environ, {INGEST_KEY_ENV_VAR: "env-ingest-key-value"}, clear=True):
            sender = EventSender(api_base_url="http://127.0.0.1:8080/api/v1")
            self.assertTrue(sender.send_event(self.test_event))
            req = mock_urlopen.call_args[0][0]
            self.assertEqual(req.get_header("X-edusec-ingest-key"), "env-ingest-key-value")

    @patch("urllib.request.urlopen")
    def test_http_409_conflict_raises_immediately_without_retries_or_get(self, mock_urlopen):
        conflict_err = urllib.error.HTTPError(
            url="http://127.0.0.1:8080/api/v1/events",
            code=409,
            msg="Conflict",
            hdrs={},
            fp=BytesIO(b'{"detail":"Security event conflict"}')
        )
        mock_urlopen.side_effect = conflict_err

        with self.assertRaises(EventConflictError):
            self.sender.send_event(self.test_event)

        self.assertEqual(mock_urlopen.call_count, 1)
        self.assertEqual(mock_urlopen.call_args[0][0].get_method(), "POST")

    @patch("urllib.request.urlopen")
    def test_http_401_and_403_stop_immediately_and_do_not_log_secret(self, mock_urlopen):
        for code in (401, 403):
            mock_urlopen.reset_mock()
            auth_err = urllib.error.HTTPError(
                url="http://127.0.0.1:8080/api/v1/events",
                code=code,
                msg="Auth Failure",
                hdrs={},
                fp=BytesIO(b'{"detail":"Unauthorized"}')
            )
            mock_urlopen.side_effect = auth_err

            with self.assertLogs("edusec.collector.sender", level="ERROR") as log_ctx:
                with self.assertRaises(AuthenticationError) as ctx:
                    self.sender.send_event(self.test_event)

            self.assertEqual(mock_urlopen.call_count, 1)
            self.assertEqual(mock_urlopen.call_args[0][0].get_method(), "POST")
            self.assertNotIn(self.ingest_key, str(ctx.exception))
            for line in log_ctx.output:
                self.assertNotIn(self.ingest_key, line)

    @patch("time.sleep")
    @patch("urllib.request.urlopen")
    def test_validation_error_422_raises_immediately_without_retry(self, mock_urlopen, mock_sleep):
        err = urllib.error.HTTPError(
            url="http://127.0.0.1:8080/api/v1/events",
            code=422,
            msg="Unprocessable Entity",
            hdrs={},
            fp=BytesIO(b'{"detail":"Invalid source IP"}')
        )
        mock_urlopen.side_effect = err

        with self.assertRaises(EventValidationError):
            self.sender.send_event(self.test_event)
        self.assertEqual(mock_urlopen.call_count, 1)
        mock_sleep.assert_not_called()

    @patch("time.sleep")
    @patch("urllib.request.urlopen")
    def test_http_400_and_404_are_not_retried(self, mock_urlopen, mock_sleep):
        for code in (400, 404):
            mock_urlopen.reset_mock()
            mock_sleep.reset_mock()
            err = urllib.error.HTTPError(
                url="http://127.0.0.1:8080/api/v1/events",
                code=code,
                msg="Client Error",
                hdrs={},
                fp=BytesIO(b'{"detail":"Bad request"}')
            )
            mock_urlopen.side_effect = err

            with self.assertRaises(DeliveryError):
                self.sender.send_event(self.test_event)
            self.assertEqual(mock_urlopen.call_count, 1)
            mock_sleep.assert_not_called()

    @patch("time.sleep")
    @patch("urllib.request.urlopen")
    def test_http_429_retries_with_bounded_backoff(self, mock_urlopen, mock_sleep):
        rate_limited = urllib.error.HTTPError(
            url="http://127.0.0.1:8080/api/v1/events",
            code=429,
            msg="Too Many Requests",
            hdrs={},
            fp=BytesIO(b'{"detail":"Rate limit exceeded"}')
        )
        post_201 = DummyHTTPResponse(201, b'{"id":"test-uuid-1"}')
        mock_urlopen.side_effect = [rate_limited, post_201]

        self.assertTrue(self.sender.send_event(self.test_event))
        self.assertEqual(mock_urlopen.call_count, 2)
        mock_sleep.assert_called_once()

    @patch("time.sleep")
    @patch("urllib.request.urlopen")
    def test_http_exception_retries_with_bounded_backoff(self, mock_urlopen, mock_sleep):
        # IncompleteRead and BadStatusLine inherit from http.client.HTTPException (not OSError)
        mock_urlopen.side_effect = [
            http.client.IncompleteRead(b"partial"),
            http.client.BadStatusLine("HTTP/1.1"),
        ]

        with self.assertRaises(DeliveryError):
            self.sender.send_event(self.test_event)
        self.assertEqual(mock_urlopen.call_count, 2)
        mock_sleep.assert_called_once()

        # Verify recovery succeeds when subsequent attempt returns 200/201
        mock_urlopen.reset_mock()
        mock_sleep.reset_mock()
        mock_urlopen.side_effect = [
            http.client.IncompleteRead(b"partial"),
            DummyHTTPResponse(201, b'{"id":"test-uuid-1"}'),
        ]
        self.assertTrue(self.sender.send_event(self.test_event))
        self.assertEqual(mock_urlopen.call_count, 2)
        mock_sleep.assert_called_once()

    @patch("time.sleep")
    @patch("urllib.request.urlopen")
    def test_http_5xx_retries_with_backoff_only_via_post_never_get(self, mock_urlopen, mock_sleep):
        post_503 = urllib.error.HTTPError(
            url="http://127.0.0.1:8080/api/v1/events",
            code=503,
            msg="Service Unavailable",
            hdrs={},
            fp=BytesIO(b'{"detail":"Temporary outage"}')
        )
        post_200 = DummyHTTPResponse(200, b'{"id":"test-uuid-1"}')
        mock_urlopen.side_effect = [post_503, post_200]

        result = self.sender.send_event(self.test_event)
        self.assertTrue(result)
        self.assertEqual(mock_urlopen.call_count, 2)
        for call in mock_urlopen.call_args_list:
            self.assertEqual(call[0][0].get_method(), "POST")
        mock_sleep.assert_called_once()

    @patch("time.sleep")
    @patch("urllib.request.urlopen")
    def test_network_and_5xx_failure_exhausting_retries_never_calls_get(self, mock_urlopen, mock_sleep):
        post_500 = urllib.error.HTTPError(
            url="http://127.0.0.1:8080/api/v1/events",
            code=500,
            msg="Internal Server Error",
            hdrs={},
            fp=BytesIO(b'{"detail":"DB error"}')
        )
        net_err = urllib.error.URLError("Connection refused")
        mock_urlopen.side_effect = [post_500, net_err]

        with self.assertRaises(DeliveryError):
            self.sender.send_event(self.test_event)

        self.assertEqual(mock_urlopen.call_count, 2)
        for call in mock_urlopen.call_args_list:
            self.assertEqual(call[0][0].get_method(), "POST")
        mock_sleep.assert_called_once()

    def test_no_verify_stored_event_get_fallback_method_exists(self):
        self.assertFalse(hasattr(self.sender, "verify_stored_event"))

    def test_invalid_sender_configuration_rejected(self):
        with self.assertRaises(ValueError):
            EventSender(api_base_url="not-a-url")
        with self.assertRaises(ValueError):
            EventSender(api_base_url="ftp://example.com/api/v1")
        with self.assertRaises(ValueError):
            EventSender(api_base_url="http://127.0.0.1:8080/api/v1", backoff_base=0.5)
        with self.assertRaises(ValueError):
            EventSender(api_base_url="http://127.0.0.1:8080/api/v1", timeout=0)

    @patch("time.sleep")
    @patch("urllib.request.urlopen")
    def test_429_respects_retry_after_header_and_caps_max_backoff(self, mock_urlopen, mock_sleep):
        sender = EventSender(
            api_base_url="http://127.0.0.1:8080/api/v1",
            ingest_key=self.ingest_key,
            max_retries=2,
            backoff_base=2.0,
            max_backoff_seconds=5.0,
        )
        rate_limited = urllib.error.HTTPError(
            url="http://127.0.0.1:8080/api/v1/events",
            code=429,
            msg="Too Many Requests",
            hdrs={"Retry-After": "120"},
            fp=BytesIO(b'{"detail":"Rate limit exceeded"}')
        )
        mock_urlopen.side_effect = [rate_limited, DummyHTTPResponse(201, b'{"id":"test-uuid-1"}')]

        self.assertTrue(sender.send_event(self.test_event))
        mock_sleep.assert_called_once_with(5.0)


if __name__ == "__main__":
    unittest.main()
