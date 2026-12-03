"""
Unit tests for collector/checkpoint.py.
Verifies atomic saving, loading, corruption recovery, and path expansion.
"""

import json
import os
import shutil
import tempfile
import unittest

from collector.checkpoint import CheckpointManager


class TestCheckpointManager(unittest.TestCase):

    def setUp(self):
        self.test_dir = tempfile.mkdtemp(prefix="edusec_test_checkpoint_")
        self.state_file = os.path.join(self.test_dir, "test_cursor.json")
        self.mgr = CheckpointManager(self.state_file)

    def tearDown(self):
        if os.path.exists(self.test_dir):
            shutil.rmtree(self.test_dir)

    def test_load_when_file_does_not_exist(self):
        self.assertIsNone(self.mgr.load())

    def test_save_and_load_success(self):
        saved = self.mgr.save(cursor="cursor-12345", last_event_id="evt-1", metadata={"test": True})
        self.assertTrue(saved)
        self.assertTrue(os.path.exists(self.state_file))

        loaded = self.mgr.load()
        self.assertIsNotNone(loaded)
        self.assertEqual(loaded["cursor"], "cursor-12345")
        self.assertEqual(loaded["last_event_id"], "evt-1")
        self.assertEqual(loaded["metadata"]["test"], True)

    def test_save_empty_cursor_fails(self):
        self.assertFalse(self.mgr.save(cursor=""))
        self.assertFalse(self.mgr.save(cursor=None))

    def test_atomic_overwrite(self):
        self.mgr.save(cursor="cursor-initial")
        loaded1 = self.mgr.load()
        self.assertEqual(loaded1["cursor"], "cursor-initial")

        self.mgr.save(cursor="cursor-updated")
        loaded2 = self.mgr.load()
        self.assertEqual(loaded2["cursor"], "cursor-updated")

    def test_corrupted_file_recovery(self):
        # Write corrupted non-JSON data
        with open(self.state_file, "w", encoding="utf-8") as f:
            f.write("NOT_VALID_JSON{:::;")

        loaded = self.mgr.load()
        self.assertIsNone(loaded, "Corrupted file must return None and not raise exception")

        # Check that corrupted file was moved out of the way
        files = os.listdir(self.test_dir)
        corrupted_backups = [f for f in files if "corrupt" in f]
        self.assertTrue(len(corrupted_backups) > 0, "Corrupted file must be backed up")

    def test_record_rejected_event_preserves_payload_without_advancing_cursor(self):
        self.mgr.save(cursor="cursor-good-1", last_event_id="evt-good-1")

        event = {"id": "evt-bad-422", "event_type": "authentication", "username": "x" * 200}
        rejected_path = self.mgr.record_rejected_event(event, "Backend rejected event: 422", cursor="cursor-bad-2")

        self.assertIsNotNone(rejected_path)
        self.assertTrue(os.path.exists(rejected_path))

        # Existing cursor checkpoint remains untouched
        loaded = self.mgr.load()
        self.assertEqual(loaded["cursor"], "cursor-good-1")
        self.assertEqual(loaded["last_event_id"], "evt-good-1")

        with open(rejected_path, "r", encoding="utf-8") as f:
            lines = [json.loads(line) for line in f if line.strip()]
        self.assertEqual(len(lines), 1)
        self.assertEqual(lines[0]["event_id"], "evt-bad-422")
        self.assertEqual(lines[0]["cursor"], "cursor-bad-2")
        self.assertEqual(lines[0]["event"], event)
        self.assertIn("422", lines[0]["error"])

    def test_rejected_events_rotates_when_exceeding_max_bytes(self):
        mgr = CheckpointManager(self.state_file, max_rejected_bytes=1024)
        big_event = {"id": "evt-big", "payload": "x" * 1200}

        mgr.record_rejected_event(big_event, "422 first", cursor="c-1")
        mgr.record_rejected_event({"id": "evt-second"}, "422 second", cursor="c-2")

        rotated_path = f"{mgr.rejected_events_file_path}.1"
        self.assertTrue(os.path.exists(rotated_path))
        self.assertTrue(os.path.exists(mgr.rejected_events_file_path))

        with open(rotated_path, "r", encoding="utf-8") as f:
            rotated = [json.loads(line) for line in f if line.strip()]
        with open(mgr.rejected_events_file_path, "r", encoding="utf-8") as f:
            current = [json.loads(line) for line in f if line.strip()]

        self.assertEqual(rotated[0]["event_id"], "evt-big")
        self.assertEqual(current[0]["event_id"], "evt-second")


if __name__ == "__main__":
    unittest.main()
