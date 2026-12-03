"""
Checkpoint manager for EduSec Journal Collector.
Persists the systemd journal cursor to a user-owned state file atomically.
"""

import json
import logging
import os
import tempfile
import time
from typing import Any, Dict, Optional

logger = logging.getLogger("edusec.collector.checkpoint")


DEFAULT_MAX_REJECTED_BYTES = 10 * 1024 * 1024  # 10 MiB bounded rotation for rejected_events.jsonl


class CheckpointManager:
    """Manages reading and atomic writing of journal checkpoints."""

    def __init__(self, state_file_path: str, max_rejected_bytes: int = DEFAULT_MAX_REJECTED_BYTES):
        self.state_file_path = os.path.abspath(os.path.expanduser(state_file_path))
        self.state_dir = os.path.dirname(self.state_file_path)
        self.rejected_events_file_path = os.path.join(self.state_dir, "rejected_events.jsonl")
        self.max_rejected_bytes = max(1024, int(max_rejected_bytes))
        os.makedirs(self.state_dir, mode=0o750, exist_ok=True)

    def load(self) -> Optional[Dict[str, Any]]:
        """
        Load the checkpoint state from disk.
        Returns a dict containing 'cursor' and metadata, or None if file does not exist.
        """
        if not os.path.exists(self.state_file_path):
            logger.info("No existing checkpoint found at %s. Starting fresh.", self.state_file_path)
            return None

        try:
            with open(self.state_file_path, "r", encoding="utf-8") as f:
                data = json.load(f)
                if isinstance(data, dict) and "cursor" in data:
                    logger.info("Loaded checkpoint cursor: %s", data["cursor"][:32] + "...")
                    return data
                else:
                    logger.warning("Checkpoint file %s contains invalid structure.", self.state_file_path)
                    return None
        except Exception as exc:
            logger.error("Error reading checkpoint file %s: %s", self.state_file_path, exc)
            backup_path = f"{self.state_file_path}.corrupt.{int(time.time())}"
            try:
                os.replace(self.state_file_path, backup_path)
                logger.warning("Moved corrupted checkpoint to %s", backup_path)
            except OSError:
                pass
            return None

    def save(self, cursor: str, last_event_id: Optional[str] = None, metadata: Optional[Dict[str, Any]] = None) -> bool:
        """
        Atomically write the cursor checkpoint to disk.
        Uses write-to-temp and atomic replace to guarantee consistency against crashes.
        """
        if not cursor or not isinstance(cursor, str):
            logger.error("Cannot save empty or invalid cursor.")
            return False

        payload = {
            "cursor": cursor.strip(),
            "last_event_id": last_event_id,
            "updated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "metadata": metadata or {}
        }

        temp_fd = None
        temp_path = None
        try:
            temp_fd, temp_path = tempfile.mkstemp(
                prefix="checkpoint_",
                suffix=".tmp",
                dir=self.state_dir
            )
            with os.fdopen(temp_fd, "w", encoding="utf-8") as f:
                temp_fd = None  # fdopen takes ownership of temp_fd
                json.dump(payload, f, indent=2)
                f.flush()
                os.fsync(f.fileno())

            os.replace(temp_path, self.state_file_path)
            temp_path = None
            return True
        except Exception as exc:
            logger.error("Failed to write checkpoint atomically: %s", exc)
            return False
        finally:
            if temp_fd is not None:
                try:
                    os.close(temp_fd)
                except OSError:
                    pass
            if temp_path and os.path.exists(temp_path):
                try:
                    os.remove(temp_path)
                except OSError:
                    pass

    def _rotate_rejected_events_if_needed(self) -> None:
        if not os.path.exists(self.rejected_events_file_path):
            return
        try:
            if os.path.getsize(self.rejected_events_file_path) >= self.max_rejected_bytes:
                rotated_path = f"{self.rejected_events_file_path}.1"
                os.replace(self.rejected_events_file_path, rotated_path)
                logger.info("Rotated oversized rejected_events file to %s", rotated_path)
        except OSError as exc:
            logger.warning("Failed to rotate rejected_events file %s: %s", self.rejected_events_file_path, exc)

    def record_rejected_event(
        self,
        event: Dict[str, Any],
        error: str,
        cursor: Optional[str] = None
    ) -> Optional[str]:
        """
        Appends a rejected event (e.g. HTTP 422) to an fsynced local JSONL file
        for investigation without advancing or modifying the checkpoint cursor.
        """
        record = {
            "recorded_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "cursor": cursor.strip() if isinstance(cursor, str) else cursor,
            "event_id": event.get("id") if isinstance(event, dict) else None,
            "error": str(error),
            "event": event,
        }
        try:
            self._rotate_rejected_events_if_needed()
            with open(self.rejected_events_file_path, "a", encoding="utf-8") as f:
                f.write(json.dumps(record) + "\n")
                f.flush()
                os.fsync(f.fileno())
            try:
                os.chmod(self.rejected_events_file_path, 0o640)
            except OSError:
                pass
            return self.rejected_events_file_path
        except Exception as exc:
            logger.error("Failed to preserve rejected event to %s: %s", self.rejected_events_file_path, exc)
            return None
