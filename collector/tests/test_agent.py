"""
Unit tests for collector/agent.py.
Tests agent startup key enforcement, cycle/batch processing, checkpoint safety
across 200/201/409/401/403/5xx outcomes, and dry-run isolation.
"""

import json
import os
import shutil
import signal
import subprocess
import tempfile
import unittest
from unittest.mock import MagicMock, patch

from collector.agent import (
    EXIT_OK,
    EXIT_OPERATOR_INTERVENTION,
    ConfigurationError,
    JournalCollectorAgent,
)
from collector.sender import (
    INGEST_KEY_ENV_VAR,
    AuthenticationError,
    DeliveryError,
    EventConflictError,
    EventValidationError,
)


class TestJournalCollectorAgent(unittest.TestCase):

    def setUp(self):
        self.test_dir = tempfile.mkdtemp(prefix="edusec_test_agent_")
        self.state_file = os.path.join(self.test_dir, "cursor.json")
        self.config_file = os.path.join(self.test_dir, "config.json")

        config_data = {
            "api_base_url": "http://127.0.0.1:8080/api/v1",
            "state_file": self.state_file,
            "poll_interval_seconds": 0.1,
            "batch_size": 10,
            "max_retries": 1,
            "retry_backoff_base": 1.0,
            "initial_position": "head"
        }
        with open(self.config_file, "w", encoding="utf-8") as f:
            json.dump(config_data, f)

        self.env_patcher = patch.dict(
            os.environ,
            {INGEST_KEY_ENV_VAR: "test-agent-ingest-key-12345"},
            clear=False,
        )
        self.env_patcher.start()
        self.agent = JournalCollectorAgent(config_path=self.config_file)

    def tearDown(self):
        self.env_patcher.stop()
        if os.path.exists(self.test_dir):
            shutil.rmtree(self.test_dir)

    @staticmethod
    def _sec_entry(cursor: str, msg: str = "Failed password for root from 192.168.1.10 port 22 ssh2"):
        return {
            "MESSAGE": msg,
            "SYSLOG_IDENTIFIER": "sshd",
            "__CURSOR": cursor,
            "_BOOT_ID": "boot-1",
            "__REALTIME_TIMESTAMP": "1792304548021305"
        }

    def test_missing_ingest_key_fails_startup_unless_dry_run(self):
        with patch.dict(os.environ, {"EDUSEC_AUTH_ADMIN_KEY": "admin-secret"}, clear=True):
            with self.assertRaises(AuthenticationError):
                JournalCollectorAgent(config_path=self.config_file, dry_run=False)

            dry_agent = JournalCollectorAgent(config_path=self.config_file, dry_run=True)
            self.assertTrue(dry_agent.dry_run)
            self.assertFalse(os.path.exists(self.state_file))

    def test_forbidden_inline_secret_in_config_json_rejected(self):
        bad_config = os.path.join(self.test_dir, "bad_config.json")
        with open(bad_config, "w", encoding="utf-8") as f:
            json.dump({"state_file": self.state_file, "ingest_key": "hardcoded"}, f)

        with self.assertRaises(AuthenticationError):
            JournalCollectorAgent(config_path=bad_config, dry_run=False)

    def test_process_filtered_entry_advances_cursor(self):
        filtered_entry = {
            "MESSAGE": "systemd-hostnamed.service: Deactivated successfully.",
            "SYSLOG_IDENTIFIER": "systemd",
            "__CURSOR": "cursor-filtered-1"
        }
        success = self.agent.process_entry(filtered_entry)
        self.assertTrue(success)
        self.assertEqual(self.agent.current_cursor, "cursor-filtered-1")

    @patch("collector.sender.EventSender.send_event")
    def test_process_security_event_delivers_and_saves_checkpoint(self, mock_send):
        mock_send.return_value = True

        sec_entry = self._sec_entry("cursor-sec-1")
        success = self.agent.process_entry(sec_entry)
        self.assertTrue(success)
        self.assertEqual(self.agent.current_cursor, "cursor-sec-1")

        # Verify checkpoint file format and value committed to disk
        loaded = self.agent.checkpoint_mgr.load()
        self.assertIsNotNone(loaded)
        self.assertEqual(loaded["cursor"], "cursor-sec-1")
        self.assertIn("last_event_id", loaded)
        self.assertIn("updated_at", loaded)
        self.assertIn("metadata", loaded)

    @patch("collector.sender.EventSender.send_event")
    def test_process_event_delivery_failure_preserves_checkpoint_for_later_retry(self, mock_send):
        mock_send.side_effect = [DeliveryError("Network down"), True]

        self.agent.current_cursor = "cursor-initial"
        self.agent.checkpoint_mgr.save("cursor-initial")

        failing_entry = self._sec_entry("cursor-failing-event")

        success = self.agent.process_entry(failing_entry)
        self.assertFalse(success, "Process entry must return False on delivery error")
        self.assertTrue(self.agent.running, "Transient delivery exhaustion should keep agent running for retry")
        self.assertEqual(self.agent.current_cursor, "cursor-initial", "In-memory cursor must not advance")

        loaded = self.agent.checkpoint_mgr.load()
        self.assertEqual(loaded["cursor"], "cursor-initial", "Disk checkpoint must remain at uncommitted state")

        # Subsequent retry delivers cleanly and advances checkpoint
        retry_success = self.agent.process_entry(failing_entry)
        self.assertTrue(retry_success)
        self.assertEqual(self.agent.checkpoint_mgr.load()["cursor"], "cursor-failing-event")

    @patch("collector.agent.JournalCollectorAgent.fetch_journal_entries")
    @patch("collector.sender.EventSender.send_event")
    def test_conflict_409_stops_safely_without_advancing_checkpoint(self, mock_send, mock_fetch):
        mock_send.side_effect = [True, EventConflictError("Event ID conflict (HTTP 409)")]

        batch = [
            self._sec_entry("cursor-ok-1"),
            self._sec_entry("cursor-conflict-2"),
            self._sec_entry("cursor-unreached-3"),
        ]
        mock_fetch.return_value = batch

        processed = self.agent.run_cycle()
        self.assertEqual(processed, 1)
        self.assertFalse(self.agent.running, "Agent must stop retrying conflicting event")
        self.assertEqual(self.agent.current_cursor, "cursor-ok-1")
        self.assertEqual(self.agent.checkpoint_mgr.load()["cursor"], "cursor-ok-1")

    @patch("collector.agent.JournalCollectorAgent.fetch_journal_entries")
    @patch("collector.sender.EventSender.send_event")
    def test_authentication_error_stops_safely_without_losing_events(self, mock_send, mock_fetch):
        mock_send.side_effect = [True, AuthenticationError("Collector authentication failed with HTTP 401")]

        batch = [
            self._sec_entry("cursor-auth-ok-1"),
            self._sec_entry("cursor-auth-fail-2"),
        ]
        mock_fetch.return_value = batch

        processed = self.agent.run_cycle()
        self.assertEqual(processed, 1)
        self.assertFalse(self.agent.running, "Agent must stop safely on authentication failure")
        self.assertEqual(self.agent.current_cursor, "cursor-auth-ok-1")
        self.assertEqual(self.agent.checkpoint_mgr.load()["cursor"], "cursor-auth-ok-1")

    @patch("collector.agent.JournalCollectorAgent.fetch_journal_entries")
    @patch("collector.sender.EventSender.send_event")
    def test_run_cycle_processes_batch_in_order(self, mock_send, mock_fetch):
        mock_send.return_value = True

        batch = [
            {
                "MESSAGE": "Non-security message 1",
                "SYSLOG_IDENTIFIER": "kernel",
                "__CURSOR": "cursor-batch-1"
            },
            self._sec_entry("cursor-batch-2", "Failed password for test from 10.0.0.5 port 22 ssh2"),
            {
                "MESSAGE": "Non-security message 2",
                "SYSLOG_IDENTIFIER": "cron",
                "__CURSOR": "cursor-batch-3"
            }
        ]
        mock_fetch.return_value = batch

        processed = self.agent.run_cycle()
        self.assertEqual(processed, 3)
        self.assertEqual(self.agent.current_cursor, "cursor-batch-3")

    @patch("collector.agent.JournalCollectorAgent.fetch_journal_entries")
    @patch("collector.sender.EventSender.send_event")
    def test_dry_run_never_calls_checkpoint_save_and_does_not_mutate_disk(self, mock_send, mock_fetch):
        self.agent.dry_run = True
        batch = [
            {
                "MESSAGE": "Filtered system message",
                "SYSLOG_IDENTIFIER": "cron",
                "__CURSOR": "cursor-dry-1"
            },
            self._sec_entry("cursor-dry-2", "Failed password for root from 192.168.1.50 port 22 ssh2"),
            {
                "MESSAGE": "Another filtered message",
                "SYSLOG_IDENTIFIER": "kernel",
                "__CURSOR": "cursor-dry-3"
            }
        ]
        mock_fetch.return_value = batch

        with patch.object(self.agent.checkpoint_mgr, "save", wraps=self.agent.checkpoint_mgr.save) as spy_save:
            processed = self.agent.run_cycle()

            self.assertEqual(processed, 3)
            self.assertEqual(self.agent.current_cursor, "cursor-dry-3", "In-memory cursor should advance")
            mock_send.assert_not_called()
            spy_save.assert_not_called()
            self.assertFalse(os.path.exists(self.state_file), "Disk checkpoint must not be created in dry-run")

    @patch("subprocess.run")
    def test_dry_run_does_not_create_checkpoint_on_initial_tail_seek(self, mock_subproc):
        self.agent.dry_run = True
        self.agent.initial_position = "tail"
        self.agent.current_cursor = None
        mock_subproc.return_value = MagicMock(
            returncode=0,
            stdout='{"__CURSOR": "tail-cursor-999"}\n'
        )

        with patch.object(self.agent.checkpoint_mgr, "save") as mock_save:
            cursor = self.agent.get_initial_cursor()
            self.assertEqual(cursor, "tail-cursor-999")
            mock_save.assert_not_called()
            self.assertFalse(os.path.exists(self.state_file), "Tail checkpoint must not be written in dry-run")

    @patch("collector.agent.JournalCollectorAgent.fetch_journal_entries")
    def test_normal_mode_advances_checkpoint_on_filtered_batch(self, mock_fetch):
        self.agent.dry_run = False
        batch = [
            {
                "MESSAGE": "Filtered message 1",
                "SYSLOG_IDENTIFIER": "systemd",
                "__CURSOR": "cursor-filter-1"
            },
            {
                "MESSAGE": "Filtered message 2",
                "SYSLOG_IDENTIFIER": "cron",
                "__CURSOR": "cursor-filter-2"
            }
        ]
        mock_fetch.return_value = batch

        processed = self.agent.run_cycle()
        self.assertEqual(processed, 2)
        self.assertEqual(self.agent.current_cursor, "cursor-filter-2")

        # Verify disk checkpoint was saved for filtered batch
        loaded = self.agent.checkpoint_mgr.load()
        self.assertIsNotNone(loaded)
        self.assertEqual(loaded["cursor"], "cursor-filter-2")

    @patch("subprocess.run")
    def test_normal_mode_creates_checkpoint_on_initial_tail_seek(self, mock_subproc):
        self.agent.dry_run = False
        self.agent.initial_position = "tail"
        self.agent.current_cursor = None
        mock_subproc.return_value = MagicMock(
            returncode=0,
            stdout='{"__CURSOR": "tail-cursor-normal"}\n'
        )

        cursor = self.agent.get_initial_cursor()
        self.assertEqual(cursor, "tail-cursor-normal")

        # Verify disk checkpoint was saved
        loaded = self.agent.checkpoint_mgr.load()
        self.assertIsNotNone(loaded)
        self.assertEqual(loaded["cursor"], "tail-cursor-normal")
        self.assertEqual(loaded["metadata"], {"init": "tail"})

    @patch("collector.agent.JournalCollectorAgent.fetch_journal_entries")
    def test_empty_journal_results_logs_informational_message(self, mock_fetch):
        mock_fetch.return_value = []
        with self.assertLogs("edusec.collector.agent", level="INFO") as log_ctx:
            processed = self.agent.run_cycle()
            self.assertEqual(processed, 0)
            self.assertTrue(
                any("No new journal entries found after cursor. Journal is up to date." in msg for msg in log_ctx.output),
                f"Expected log message not found in {log_ctx.output}"
            )

    @patch("collector.agent.JournalCollectorAgent.fetch_journal_entries")
    @patch("collector.sender.EventSender.send_event")
    def test_http_422_halts_collector_preserves_checkpoint_and_records_rejected_event(self, mock_send, mock_fetch):
        mock_send.side_effect = [True, EventValidationError("Backend rejected event: username too long")]

        batch = [
            self._sec_entry("cursor-422-ok-1"),
            self._sec_entry("cursor-422-bad-2"),
            self._sec_entry("cursor-422-never-3"),
        ]
        mock_fetch.return_value = batch

        self.agent.start(run_once=False)
        self.assertFalse(self.agent.running, "HTTP 422 must halt collector without retrying")
        self.assertEqual(mock_send.call_count, 2, "Third entry must never be attempted after 422")
        self.assertEqual(self.agent.current_cursor, "cursor-422-ok-1")

        loaded = self.agent.checkpoint_mgr.load()
        self.assertIsNotNone(loaded)
        self.assertEqual(loaded["cursor"], "cursor-422-ok-1")
        self.assertIsNotNone(loaded["last_event_id"])

        # Rejected event must be preserved for investigation
        rejected_file = self.agent.checkpoint_mgr.rejected_events_file_path
        self.assertTrue(os.path.exists(rejected_file))
        with open(rejected_file, "r", encoding="utf-8") as f:
            records = [json.loads(line) for line in f if line.strip()]
        self.assertEqual(len(records), 1)
        self.assertEqual(records[0]["cursor"], "cursor-422-bad-2")
        self.assertIn("username too long", records[0]["error"])
        self.assertEqual(records[0]["event"]["metadata"]["cursor"], "cursor-422-bad-2")

    @patch("collector.agent.JournalCollectorAgent.fetch_journal_entries")
    @patch("collector.sender.EventSender.send_event")
    def test_end_of_batch_preserves_last_event_id_on_trailing_security_event(self, mock_send, mock_fetch):
        mock_send.return_value = True

        batch = [
            {"MESSAGE": "Filtered noise", "SYSLOG_IDENTIFIER": "systemd", "__CURSOR": "cursor-f-1"},
            self._sec_entry("cursor-sec-last"),
        ]
        mock_fetch.return_value = batch

        with patch.object(self.agent.checkpoint_mgr, "save", wraps=self.agent.checkpoint_mgr.save) as spy_save:
            processed = self.agent.run_cycle()
            self.assertEqual(processed, 2)
            # Only saved once for the security event; not overwritten by end-of-batch filtered save
            self.assertEqual(spy_save.call_count, 1)

        loaded = self.agent.checkpoint_mgr.load()
        self.assertEqual(loaded["cursor"], "cursor-sec-last")
        self.assertIsNotNone(loaded["last_event_id"])

    @patch("collector.agent.JournalCollectorAgent.fetch_journal_entries")
    @patch("collector.sender.EventSender.send_event")
    def test_checkpoint_save_failure_halts_without_advancing_in_memory_cursor(self, mock_send, mock_fetch):
        mock_send.return_value = True
        self.agent.current_cursor = "cursor-persisted-0"
        self.agent._last_persisted_cursor = "cursor-persisted-0"
        self.agent.checkpoint_mgr.save("cursor-persisted-0", last_event_id="evt-0")

        batch = [
            self._sec_entry("cursor-save-fail-1"),
            self._sec_entry("cursor-save-fail-2"),
        ]
        mock_fetch.return_value = batch

        with patch.object(self.agent.checkpoint_mgr, "save", return_value=False):
            processed = self.agent.run_cycle()

        self.assertEqual(processed, 0)
        self.assertFalse(self.agent.running, "Checkpoint save failure must stop collector")
        self.assertEqual(mock_send.call_count, 1, "Batch must stop on first checkpoint save failure")
        self.assertEqual(self.agent.current_cursor, "cursor-persisted-0", "In-memory cursor must not advance")
        self.assertEqual(self.agent.checkpoint_mgr.load()["cursor"], "cursor-persisted-0")

    @patch("collector.agent.JournalCollectorAgent.fetch_journal_entries")
    def test_filtered_batch_checkpoint_save_failure_reverts_in_memory_cursor(self, mock_fetch):
        self.agent.current_cursor = "cursor-persisted-0"
        self.agent._last_persisted_cursor = "cursor-persisted-0"
        self.agent.checkpoint_mgr.save("cursor-persisted-0")

        mock_fetch.return_value = [
            {"MESSAGE": "Filtered noise", "SYSLOG_IDENTIFIER": "systemd", "__CURSOR": "cursor-f-fail-1"}
        ]

        with patch.object(self.agent.checkpoint_mgr, "save", return_value=False):
            self.agent.run_cycle()

        self.assertFalse(self.agent.running)
        self.assertEqual(self.agent.current_cursor, "cursor-persisted-0")

    @patch("subprocess.run")
    def test_initial_tail_seek_save_failure_stops_without_setting_cursor(self, mock_subproc):
        self.agent.dry_run = False
        self.agent.initial_position = "tail"
        self.agent.current_cursor = None
        mock_subproc.return_value = MagicMock(returncode=0, stdout='{"__CURSOR": "tail-cursor-fail"}\n')

        with patch.object(self.agent.checkpoint_mgr, "save", return_value=False):
            cursor = self.agent.get_initial_cursor()

        self.assertIsNone(cursor)
        self.assertFalse(self.agent.running)

    @patch("collector.agent.JournalCollectorAgent.fetch_journal_entries")
    @patch("collector.sender.EventSender.send_event")
    def test_batch_stops_on_delivery_error_and_restart_recovers_remaining_entries(self, mock_send, mock_fetch):
        batch_first_run = [
            self._sec_entry("cursor-1"),
            self._sec_entry("cursor-2"),
            self._sec_entry("cursor-3"),
        ]
        mock_fetch.return_value = batch_first_run
        mock_send.side_effect = [True, DeliveryError("HTTP 503")]

        processed = self.agent.run_cycle()
        self.assertEqual(processed, 1)
        self.assertEqual(mock_send.call_count, 2, "Entry 3 must not be sent after entry 2 fails")
        self.assertEqual(self.agent.current_cursor, "cursor-1")
        self.assertEqual(self.agent.checkpoint_mgr.load()["cursor"], "cursor-1")

        # Simulate process restart with a fresh agent reading state from disk
        restarted = JournalCollectorAgent(config_path=self.config_file)
        self.assertEqual(restarted.current_cursor, "cursor-1")

        mock_fetch.return_value = [
            self._sec_entry("cursor-2"),
            self._sec_entry("cursor-3"),
        ]
        mock_send.side_effect = [True, True]
        with patch.object(restarted, "fetch_journal_entries", return_value=mock_fetch.return_value) as spy_fetch:
            processed_after_restart = restarted.run_cycle()
            spy_fetch.assert_called_once_with("cursor-1", limit=10)

        self.assertEqual(processed_after_restart, 2)
        self.assertEqual(restarted.checkpoint_mgr.load()["cursor"], "cursor-3")

    @patch("collector.agent.JournalCollectorAgent.fetch_journal_entries")
    @patch("collector.sender.EventSender.send_event")
    def test_restart_recovery_after_authentication_failure(self, mock_send, mock_fetch):
        mock_fetch.return_value = [
            self._sec_entry("cursor-a1"),
            self._sec_entry("cursor-a2"),
        ]
        mock_send.side_effect = [True, AuthenticationError("Collector authentication failed with HTTP 403")]

        self.agent.start(run_once=False)
        self.assertFalse(self.agent.running)
        self.assertEqual(self.agent.checkpoint_mgr.load()["cursor"], "cursor-a1")

        # Fix ingest key in environment and restart new agent instance
        with patch.dict(os.environ, {INGEST_KEY_ENV_VAR: "new-valid-ingest-key"}, clear=False):
            recovered = JournalCollectorAgent(config_path=self.config_file)
            self.assertEqual(recovered.current_cursor, "cursor-a1")
            mock_send.side_effect = [True]
            with patch.object(recovered, "fetch_journal_entries", return_value=[self._sec_entry("cursor-a2")]):
                self.assertEqual(recovered.run_cycle(), 1)
            self.assertEqual(recovered.checkpoint_mgr.load()["cursor"], "cursor-a2")

    @patch("collector.agent.JournalCollectorAgent.fetch_journal_entries")
    @patch("collector.sender.EventSender.send_event")
    def test_restart_recovery_after_conflict_resolution(self, mock_send, mock_fetch):
        mock_fetch.return_value = [
            self._sec_entry("cursor-c1"),
            self._sec_entry("cursor-c2"),
            self._sec_entry("cursor-c3"),
        ]
        mock_send.side_effect = [True, EventConflictError("Event ID conflict (HTTP 409)")]

        self.agent.start(run_once=False)
        self.assertFalse(self.agent.running)
        self.assertEqual(mock_send.call_count, 2)
        self.assertEqual(self.agent.checkpoint_mgr.load()["cursor"], "cursor-c1")

        # After conflict resolution, a restarted agent resumes from cursor-c1 cleanly
        recovered = JournalCollectorAgent(config_path=self.config_file)
        self.assertEqual(recovered.current_cursor, "cursor-c1")
        mock_send.side_effect = [True, True]
        with patch.object(
            recovered,
            "fetch_journal_entries",
            return_value=[self._sec_entry("cursor-c2"), self._sec_entry("cursor-c3")],
        ):
            self.assertEqual(recovered.run_cycle(), 2)
        self.assertEqual(recovered.checkpoint_mgr.load()["cursor"], "cursor-c3")

    def test_missing_or_invalid_config_fails_closed(self):
        missing_path = os.path.join(self.test_dir, "does-not-exist.json")
        with self.assertRaises(ConfigurationError):
            JournalCollectorAgent(config_path=missing_path)

        corrupt_path = os.path.join(self.test_dir, "corrupt.json")
        with open(corrupt_path, "w", encoding="utf-8") as f:
            f.write("{not-valid-json")
        with self.assertRaises(ConfigurationError):
            JournalCollectorAgent(config_path=corrupt_path)

        bad_url_path = os.path.join(self.test_dir, "bad_url.json")
        with open(bad_url_path, "w", encoding="utf-8") as f:
            json.dump({"api_base_url": "invalid-url", "state_file": self.state_file}, f)
        with self.assertRaises(ConfigurationError):
            JournalCollectorAgent(config_path=bad_url_path)

        bad_interval_path = os.path.join(self.test_dir, "bad_interval.json")
        with open(bad_interval_path, "w", encoding="utf-8") as f:
            json.dump({"poll_interval_seconds": 0, "state_file": self.state_file}, f)
        with self.assertRaises(ConfigurationError):
            JournalCollectorAgent(config_path=bad_interval_path)

    @patch("collector.agent.JournalCollectorAgent.fetch_journal_entries")
    @patch("collector.sender.EventSender.send_event")
    def test_fatal_halts_set_operator_intervention_exit_code_and_sigterm_exits_zero(self, mock_send, mock_fetch):
        mock_fetch.return_value = [self._sec_entry("cursor-exit-422")]
        mock_send.side_effect = EventValidationError("Invalid event")

        code = self.agent.start(run_once=False)
        self.assertEqual(code, EXIT_OPERATOR_INTERVENTION)
        self.assertFalse(self.agent.running)

        graceful = JournalCollectorAgent(config_path=self.config_file)
        graceful._handle_shutdown(signal.SIGTERM, None)
        self.assertFalse(graceful.running)
        self.assertEqual(graceful.start(run_once=False), EXIT_OK)

    @patch("subprocess.run", side_effect=subprocess.TimeoutExpired(cmd=["journalctl"], timeout=15))
    def test_journalctl_timeout_returns_empty_safely_without_crash(self, _mock_subproc):
        entries = self.agent.fetch_journal_entries(cursor="cursor-timeout-0", limit=10)
        self.assertEqual(entries, [])
        self.assertTrue(self.agent.running)


if __name__ == "__main__":
    unittest.main()
