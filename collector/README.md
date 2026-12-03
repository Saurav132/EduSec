# EduSec — Linux Systemd Journal Log Collector (Phase 8)

The **EduSec Journal Collector** is a lightweight, loss-resistant daemon that reads local Linux authentication and security events from `systemd-journald`, normalizes them into the EduSec SIEM event contract, and delivers them to the Spring Boot backend (`http://127.0.0.1:8080/api/v1/events`).

---

## 1. Architecture & Design Principles

```
  +--------------------------------------------------------+
  |              Linux Kernel / Host System                 |
  |   (sshd, sudo, su, pam_unix, systemd authentication)   |
  +--------------------------------------------------------+
                             │
                             ▼
  +--------------------------------------------------------+
  |                   systemd-journald                     |
  +--------------------------------------------------------+
                             │  `journalctl -o json --after-cursor`
                             ▼
  +--------------------------------------------------------+
  |            EduSec Journal Collector Agent              |
  |                                                        |
  |  1. Chronological Journal Reader                       |
  |  2. Conservative Parser & Normalizer (parser.py)       |
  |     - OpenSSH Failure/Success -> "authentication"      |
  |     - Local Sudo / PAM        -> "linux_auth"          |
  |     - Invalid User Deduplication (No Double-Count)     |
  |  3. Resilient HTTP Sender (sender.py)                  |
  |     - Deterministic ID (UUIDv5 from boot_id + cursor)  |
  |     - X-EduSec-Ingest-Key Auth & Idempotent POST     |
  |  4. Atomic Checkpoint Manager (checkpoint.py)          |
  |     - Persists last confirmed cursor to user state     |
  +--------------------------------------------------------+
                             │  HTTP POST /api/v1/events
                             ▼
  +--------------------------------------------------------+
  |         EduSec Spring Boot Backend (Port 8080)         |
  |       SQLite Database (backend-java/data/edusec.db)    |
  +--------------------------------------------------------+
```

### Key Design Highlights
1. **Least-Privilege Execution (No Root / No Sudo)**:
   - On Kali Linux, users belonging to group `adm` (GID 4) or `systemd-journal` have native read access to system journal records.
   - The collector runs as a standard user process without needing `sudo`, root privileges, or suid binaries.
2. **Loss-Resistant Chronological Ordering**:
   - The collector polls journalctl in forward order using `--after-cursor="<cursor>"`.
   - The persistent cursor is **only advanced after** the backend confirms receipt (`HTTP 201 Created` or `HTTP 200 OK`).
   - If delivery fails due to a network drop, authentication failure, conflict, or server outage, processing pauses and the checkpoint remains at the uncommitted state.
3. **Idempotency & Duplicate Prevention**:
   - Generates a deterministic UUIDv5 for every event: `uuid.uuid5(NAMESPACE_URL, f"edusec:{boot_id}:{cursor}")`.
   - Retries safely via `POST /api/v1/events` with `X-EduSec-Ingest-Key` (from `EDUSEC_AUTH_INGEST_KEY`): the backend returns `HTTP 201` on creation, `HTTP 200` on identical duplicate (treated as delivered), and `HTTP 409` on payload conflict (halts without advancing checkpoint).
4. **False Detection Prevention**:
   - **OpenSSH Double-Counting Guard**: When an invalid user attempts SSH login, OpenSSH logs both `Invalid user <user>` and `Failed password for invalid user <user>`. The parser ignores the informational notice line and triggers solely on the authentication decision line.
   - **Local Activity Isolation**: Local `sudo` / PAM events are assigned `event_type: "linux_auth"` with `source_ip: None`. They do NOT trigger `NG-AUTH-001` or `NG-AUTH-002`, protecting against false brute-force alerts from normal developer activity.

---

## 2. Configuration (`config.json` & Production Options)

| Parameter | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `api_base_url` | string | `http://127.0.0.1:8080/api/v1` | Base URL (`http://` or `https://`) of the Spring Boot backend REST API |
| `state_file` | string | `~/.local/state/edusec/collector_cursor.json` | Path to persistent checkpoint file (outside Git repository) |
| `poll_interval_seconds` | float | `2.0` | Sleep duration (`> 0`) when no new journal events are present |
| `batch_size` | integer | `100` | Maximum journal entries fetched per iteration (`>= 1`) |
| `max_retries` | integer | `3` | Maximum retry attempts for transient `429` / `5xx` / network failures (`>= 1`) |
| `retry_backoff_base` | float | `1.5` | Exponential backoff base (`>= 1.0`) |
| `max_backoff_seconds` | float | `30.0` | Maximum bounded retry backoff wait (`>= 1.0`, also caps `Retry-After`) |
| `timeout_seconds` | float | `5.0` | Per-request HTTP timeout in seconds (`> 0`; use `10.0` for cloud TLS/Render) |
| `journalctl_timeout_seconds` | float | `15.0` | Timeout in seconds (`> 0`) for `journalctl` subprocess invocations |
| `max_message_chars` | integer | `256` | Maximum characters captured for raw message metadata (`>= 1`) |
| `max_rejected_bytes` | integer | `10485760` | Size threshold in bytes before rotating `rejected_events.jsonl` to `.1` |
| `initial_position` | string | `tail` | Starting position when no checkpoint exists (`tail` or `head`) |

> **Fail-Closed Validation & Exit Codes:** Missing/invalid config files, forbidden inline keys (`ingest_key`, `admin_key`, `api_key`, etc.), missing `EDUSEC_AUTH_INGEST_KEY`, `401`/`403` auth errors, `409` conflicts, `422` rejected events, and checkpoint save failures exit cleanly with **exit code `2`** (`RestartPreventExitStatus=2` in systemd) without advancing the checkpoint. Clean `SIGINT`/`SIGTERM` shutdown exits `0`.

---

## 3. Supported Event Normalization

### A. Remote OpenSSH Authentication
- **Syslog Identifiers**: `sshd`, `ssh`
- **Failure**:
  - `event_type`: `"authentication"`
  - `outcome`: `"failure"`
  - `username`: `<parsed_user>`
  - `source_ip`: `<parsed_ip>` (validated IPv4 or IPv6)
- **Success**:
  - `event_type`: `"authentication"`
  - `outcome`: `"success"`
  - `username`: `<parsed_user>`
  - `source_ip`: `<parsed_ip>` (validated IPv4 or IPv6)

### B. Local Sudo & PAM Activity
- **Syslog Identifiers**: `sudo`, `su`, `pam_unix`, `pam`, `login`
- **Failure** (Incorrect password, authentication failure, failed su):
  - `event_type`: `"linux_auth"`
  - `outcome`: `"failure"`
  - `username`: `<caller_user>`
  - `source_ip`: `None` *(null)*
- **Success** (Sudo command execution, session opened):
  - `event_type`: `"linux_auth"`
  - `outcome`: `"success"`
  - `username`: `<caller_user>`
  - `source_ip`: `None` *(null)*

---

## 4. Usage & Execution Commands

### Running Unit & Integration Tests
```bash
python3 -m unittest discover -s collector/tests -v
```

### Running the Collector in Dry-Run Mode
Test parsing on live journal entries without transmitting to the backend:
```bash
python3 -m collector.agent --dry-run --once
```

### Running the Collector Normally
```bash
python3 -m collector.agent --config collector/config.json
```

### Inspecting Checkpoint State
```bash
cat ~/.local/state/edusec/collector_cursor.json
```

---

## 5. Linux Production Deployment (Kali / Debian / Ubuntu)

Deployment manifests live under `collector/deploy/`:
- `collector/deploy/edusec-collector.service` — hardened `systemd` unit
- `collector/deploy/collector.env.example` — template for `/etc/edusec-collector/collector.env`
- `collector/deploy/config.production.example.json` — template for `/etc/edusec-collector/config.json`
- `collector/deploy/edusec-collector.logrotate` — optional `logrotate` policy

### 1) Install Collector & Dedicated Service User
Requirements: `python3` (`>= 3.9`, stdlib only; no `pip` dependencies required) and `systemd-journald`.

```bash
# Create least-privilege system user and grant read-only journal access
sudo groupadd --system edusec-collector
sudo useradd --system --gid edusec-collector --no-create-home --shell /usr/sbin/nologin edusec-collector
sudo usermod -aG systemd-journal,adm edusec-collector

# Install application code under /opt/edusec (copy only collector/ cleanly)
sudo mkdir -p /opt/edusec /etc/edusec-collector /var/lib/edusec-collector
sudo rsync -a --delete --exclude '__pycache__' --exclude '.pytest_cache' collector/ /opt/edusec/collector/
sudo chown -R root:root /opt/edusec
sudo chmod -R a+rX /opt/edusec
sudo chown -R edusec-collector:edusec-collector /var/lib/edusec-collector
sudo chmod 0750 /var/lib/edusec-collector
```

### 2) Configure Production Config & Ingest Key Securely
Never place `EDUSEC_AUTH_INGEST_KEY` in `config.json` or Git, and never use an administrator key.
Production requests route through the approved Cloudflare Worker `/api/*` proxy (`https://edusec.sauravdhapola17.workers.dev/api/v1`), which injects `X-EduSec-Proxy-Secret` and forwards `X-EduSec-Ingest-Key` to Render.

```bash
# Non-secret config (api_base_url targets the Cloudflare Worker proxy)
sudo cp /opt/edusec/collector/deploy/config.production.example.json /etc/edusec-collector/config.json
sudo chown root:edusec-collector /etc/edusec-collector/config.json
sudo chmod 0640 /etc/edusec-collector/config.json

# Secret ingest key environment file (systemd PID 1 reads 0600 root:root before privilege drop)
sudo cp /opt/edusec/collector/deploy/collector.env.example /etc/edusec-collector/collector.env
sudo chown root:root /etc/edusec-collector/collector.env
sudo chmod 0600 /etc/edusec-collector/collector.env
sudo nano /etc/edusec-collector/collector.env
```

### 3) Install, Enable, Start & Stop Service
```bash
sudo cp /opt/edusec/collector/deploy/edusec-collector.service /etc/systemd/system/edusec-collector.service
sudo cp /opt/edusec/collector/deploy/edusec-collector.logrotate /etc/logrotate.d/edusec-collector
sudo systemctl daemon-reload
sudo systemctl enable --now edusec-collector.service

# Stop / restart when needed:
sudo systemctl stop edusec-collector.service
sudo systemctl restart edusec-collector.service
```

### 4) Check Health, Logs, Checkpoint & Rejected Events
```bash
sudo systemctl status edusec-collector.service
sudo journalctl -u edusec-collector.service -f -n 100
sudo cat /var/lib/edusec-collector/collector_cursor.json
sudo cat /var/lib/edusec-collector/rejected_events.jsonl 2>/dev/null || echo "No rejected events"
```
If the service stops with `status=2`: inspect `journalctl -u edusec-collector.service` for `401/403` (bad `EDUSEC_AUTH_INGEST_KEY`), `409` (event ID conflict), `422` (validation payload saved to `rejected_events.jsonl`), or invalid `config.json`.

### 5) Test Event Delivery Safely
1. Verify read access & parser without sending or advancing disk state:
   ```bash
   sudo -u edusec-collector python3 -m collector.agent --config /etc/edusec-collector/config.json --dry-run --once
   ```
   *(Run from `/opt/edusec` with `PYTHONPATH=/opt/edusec`.)*
2. Trigger a harmless local PAM/SSH test event (e.g., `sudo -k true` with a single deliberate typo or an authenticated local `sudo true`), wait 2–5 seconds, and check `journalctl -u edusec-collector.service` for `Parsed security event` without delivery errors plus an updated timestamp in `/var/lib/edusec-collector/collector_cursor.json`.

### 6) Update & Rollback Procedure
Preserve `/var/lib/edusec-collector/` and `/etc/edusec-collector/` across updates so the journal cursor is never lost:

```bash
# Backup current collector code before updating
sudo cp -a /opt/edusec/collector /opt/edusec/collector.bak.$(date +%Y%m%d%H%M%S)
sudo systemctl stop edusec-collector.service
sudo rsync -a --delete --exclude '__pycache__' --exclude '.pytest_cache' collector/ /opt/edusec/collector/
sudo cp /opt/edusec/collector/deploy/edusec-collector.service /etc/systemd/system/edusec-collector.service
sudo systemctl daemon-reload
sudo systemctl start edusec-collector.service
sudo systemctl status edusec-collector.service
```

**Rollback:**
```bash
sudo systemctl stop edusec-collector.service
sudo rm -rf /opt/edusec/collector
sudo mv /opt/edusec/collector.bak.<TIMESTAMP> /opt/edusec/collector
sudo systemctl start edusec-collector.service
```
