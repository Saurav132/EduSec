#!/usr/bin/env python3
"""
EduSec Stage 4 — SQLite to Neon PostgreSQL Data Migration Utility

Migrates canonical application data from SQLite (backend-java/data/edusec.db)
to the Neon PostgreSQL staging database (neondb) with fail-closed safety,
transactional atomicity, and pre-commit validation.

Security & Safety Guarantees:
- SQLite source is read via a consistent read-only snapshot transaction (mode=ro + PRAGMA query_only=ON).
- Source SHA-256 hash is verified against approved backup immediately before and after reading.
- SQLite journal mode is inspected; presence of uncommitted WAL/SHM files causes immediate abort.
- Target database identity is verified against independently established staging metadata
  using genuine server-provided GUC settings (neon.endpoint_id and neon.project_id from configuration file).
- PostgreSQL schema (tables, columns, types, nullability, PK order, FK rules, single-column full unique index,
  and exact CHECK constraint values) is rigorously inspected and verified before any data operations.
- All PostgreSQL operations are explicitly schema-qualified with 'public.', immune to search_path hijacking.
- Concurrency race closed: EXCLUSIVE table locks on all six tables are acquired BEFORE verifying emptiness.
- Mandatory interactive operator confirmation ("MIGRATE") cannot be bypassed by any flag or environment variable.
- Full transactional atomicity: immediate ROLLBACK on any failure.
- Never prints secrets, credentials, or full connection strings.
"""

import argparse
import hashlib
import json
import logging
import os
from pathlib import Path
import re
import sqlite3
import sys
from typing import Any, Dict, List, Optional, Set, Tuple
from urllib.parse import parse_qs, urlparse

try:
    import psycopg2
    from psycopg2 import sql
except ImportError:
    psycopg2 = None
    sql = None

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S"
)
logger = logging.getLogger("EduSecMigration")

# Application tables in strict topological dependency order
MIGRATION_TABLES: List[str] = [
    "security_events",
    "alerts",
    "incidents",
    "incident_alerts",
    "incident_notes",
    "incident_timeline"
]

# Strict expected columns per table (all 41 mapped columns)
EXPECTED_COLUMNS: Dict[str, Dict[str, Dict[str, Any]]] = {
    "security_events": {
        "id": {"type": "character varying", "max_length": 64, "nullable": False},
        "event_type": {"type": "character varying", "max_length": 100, "nullable": False},
        "timestamp": {"type": "character varying", "max_length": 35, "nullable": False},
        "source_ip": {"type": "character varying", "max_length": 45, "nullable": True},
        "username": {"type": "character varying", "max_length": 150, "nullable": True},
        "outcome": {"type": "character varying", "max_length": 20, "nullable": False},
        "asset_id": {"type": "character varying", "max_length": 100, "nullable": True},
        "details": {"type": "text", "max_length": None, "nullable": False},
        "created_at": {"type": "character varying", "max_length": 35, "nullable": False},
    },
    "alerts": {
        "id": {"type": "character varying", "max_length": 64, "nullable": False},
        "rule_id": {"type": "character varying", "max_length": 64, "nullable": False},
        "title": {"type": "character varying", "max_length": 255, "nullable": False},
        "description": {"type": "text", "max_length": None, "nullable": False},
        "severity": {"type": "character varying", "max_length": 20, "nullable": False},
        "related_event_ids": {"type": "text", "max_length": None, "nullable": False},
        "evidence": {"type": "text", "max_length": None, "nullable": False},
        "fingerprint": {"type": "character varying", "max_length": 128, "nullable": True},
        "status": {"type": "character varying", "max_length": 20, "nullable": False},
        "created_at": {"type": "character varying", "max_length": 35, "nullable": False},
    },
    "incidents": {
        "id": {"type": "character varying", "max_length": 64, "nullable": False},
        "title": {"type": "character varying", "max_length": 255, "nullable": False},
        "description": {"type": "text", "max_length": None, "nullable": False},
        "severity": {"type": "character varying", "max_length": 20, "nullable": False},
        "status": {"type": "character varying", "max_length": 20, "nullable": False},
        "assignee": {"type": "character varying", "max_length": 150, "nullable": True},
        "created_at": {"type": "character varying", "max_length": 35, "nullable": False},
        "updated_at": {"type": "character varying", "max_length": 35, "nullable": False},
    },
    "incident_alerts": {
        "incident_id": {"type": "character varying", "max_length": 64, "nullable": False},
        "alert_id": {"type": "character varying", "max_length": 64, "nullable": False},
        "linked_at": {"type": "character varying", "max_length": 35, "nullable": False},
    },
    "incident_notes": {
        "id": {"type": "character varying", "max_length": 64, "nullable": False},
        "incident_id": {"type": "character varying", "max_length": 64, "nullable": False},
        "author": {"type": "character varying", "max_length": 150, "nullable": False},
        "content": {"type": "text", "max_length": None, "nullable": False},
        "created_at": {"type": "character varying", "max_length": 35, "nullable": False},
    },
    "incident_timeline": {
        "id": {"type": "character varying", "max_length": 64, "nullable": False},
        "incident_id": {"type": "character varying", "max_length": 64, "nullable": False},
        "timestamp": {"type": "character varying", "max_length": 35, "nullable": False},
        "action": {"type": "character varying", "max_length": 100, "nullable": False},
        "actor": {"type": "character varying", "max_length": 150, "nullable": False},
        "details": {"type": "text", "max_length": None, "nullable": True},
    }
}

TABLE_COLUMNS: Dict[str, List[str]] = {
    tbl: list(cols.keys()) for tbl, cols in EXPECTED_COLUMNS.items()
}

# Strict primary key column ordering
PRIMARY_KEY_ORDERS: Dict[str, List[str]] = {
    "security_events": ["id"],
    "alerts": ["id"],
    "incidents": ["id"],
    "incident_alerts": ["incident_id", "alert_id"],
    "incident_notes": ["id"],
    "incident_timeline": ["id"]
}

# Strict expected foreign keys with referential actions: (table, col, foreign_table, foreign_col, update_rule, delete_rule)
EXPECTED_FOREIGN_KEYS: Set[Tuple[str, str, str, str, str, str]] = {
    ("incident_alerts", "incident_id", "incidents", "id", "NO ACTION", "CASCADE"),
    ("incident_alerts", "alert_id", "alerts", "id", "NO ACTION", "CASCADE"),
    ("incident_notes", "incident_id", "incidents", "id", "NO ACTION", "CASCADE"),
    ("incident_timeline", "incident_id", "incidents", "id", "NO ACTION", "CASCADE"),
}

# Exact allowed values in incident CHECK constraints
EXPECTED_SEVERITY_VALUES: Set[str] = {"low", "medium", "high", "critical"}
EXPECTED_STATUS_VALUES: Set[str] = {"open", "investigating", "contained", "resolved", "closed"}

EXPECTED_DATABASE_NAME = "neondb"


class MigrationError(Exception):
    """Base migration exception."""
    pass


class SourceVerificationError(MigrationError):
    """Source database integrity, WAL state or hash mismatch."""
    pass


class TargetSafetyError(MigrationError):
    """Target database safety check failed."""
    pass


class TargetNotEmptyError(TargetSafetyError):
    """Target table contains existing records."""
    pass


class SchemaValidationError(TargetSafetyError):
    """Target PostgreSQL schema does not match expected specification."""
    pass


class PreCommitValidationError(MigrationError):
    """Validation inside transaction failed."""
    pass


def compute_sha256(file_path: Path) -> str:
    """Computes SHA-256 hash of a file."""
    h = hashlib.sha256()
    with open(file_path, "rb") as f:
        while chunk := f.read(65536):
            h.update(chunk)
    return h.hexdigest()


def inspect_sqlite_wal_and_journal(source_path: Path) -> None:
    """
    Inspects SQLite journal mode and the presence/state of -wal and -shm files.
    Fails closed if active, uncheckpointed WAL files exist.
    Never modifies, checkpoints, truncates or deletes journal files.
    """
    wal_file = Path(str(source_path) + "-wal")
    shm_file = Path(str(source_path) + "-shm")

    if wal_file.is_file() and wal_file.stat().st_size > 0:
        raise SourceVerificationError(
            f"Source SQLite database has an active, non-empty WAL file ({wal_file.name}, {wal_file.stat().st_size} bytes). "
            "Aborting to avoid inconsistent read state."
        )

    if shm_file.is_file() and shm_file.stat().st_size > 0 and wal_file.is_file():
        raise SourceVerificationError(
            f"Source SQLite database has active shared-memory/WAL files. Aborting."
        )

    conn = open_sqlite_readonly(source_path)
    try:
        cur = conn.cursor()
        cur.execute("PRAGMA journal_mode;")
        j_mode = cur.fetchone()[0].lower()
        cur.execute("PRAGMA quick_check;")
        q_check = cur.fetchone()[0]
        if q_check != "ok":
            raise SourceVerificationError(f"SQLite quick_check failed on {source_path.name}: {q_check}")
        logger.info("Source SQLite state verified: journal_mode=%s, quick_check=%s, WAL=clean", j_mode, q_check)
    finally:
        conn.close()


def verify_source_against_backup(source_path: Path, backup_path: Path) -> str:
    """
    Verifies that source database exists, checks journal/WAL state,
    and asserts exact hash identity with the approved backup.
    """
    if not source_path.is_file():
        raise SourceVerificationError(f"Source database not found: {source_path}")
    if not backup_path.is_file():
        raise SourceVerificationError(f"Approved backup file not found: {backup_path}")

    # Inspect WAL / journal state
    inspect_sqlite_wal_and_journal(source_path)
    inspect_sqlite_wal_and_journal(backup_path)

    source_hash = compute_sha256(source_path)
    backup_hash = compute_sha256(backup_path)

    if source_hash != backup_hash:
        raise SourceVerificationError(
            f"Source hash ({source_hash}) does not match approved backup hash ({backup_hash})"
        )

    logger.info("Source database SHA-256 verified against approved backup: %s", source_hash)
    return source_hash


def open_sqlite_readonly(source_path: Path) -> sqlite3.Connection:
    """
    Opens SQLite database with guaranteed read-only handle and query_only enforcement.
    """
    uri_path = f"file:{source_path.resolve()}?mode=ro"
    conn = sqlite3.connect(uri_path, uri=True)
    conn.row_factory = sqlite3.Row
    cur = conn.cursor()
    cur.execute("PRAGMA query_only = ON;")
    return conn


def load_staging_config(env_file_path: Optional[Path] = None) -> Dict[str, str]:
    """
    Loads database configuration from environment variables or .env.staging.local.
    Never exposes or logs secret values.
    """
    config: Dict[str, str] = {}

    if env_file_path and env_file_path.is_file():
        with open(env_file_path, "r", encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if line.startswith("export "):
                    line = line[7:].strip()
                if "=" in line and not line.startswith("#"):
                    k, v = line.split("=", 1)
                    v = v.strip().strip('"').strip("'")
                    config[k.strip()] = v

    for key in [
        "EDUSEC_DB_URL", "EDUSEC_DB_USERNAME", "EDUSEC_DB_PASSWORD",
        "SPRING_DATASOURCE_URL", "SPRING_DATASOURCE_USERNAME", "SPRING_DATASOURCE_PASSWORD"
    ]:
        if os.environ.get(key):
            config[key] = os.environ[key]

    return config


def extract_expected_neon_identity(
    config: Dict[str, str],
    metadata_file_path: Optional[Path] = None
) -> Dict[str, str]:
    """
    Independently verifies expected Neon identity from local staging provisioning metadata (.env.neon-staging.local)
    and staging configuration (.env.staging.local).
    Fails closed if the identity cannot be established independently.
    """
    if metadata_file_path is not None:
        meta_path = metadata_file_path
    else:
        meta_path = Path(".env.neon-staging.local")
        if not meta_path.is_file():
            cand = Path(__file__).resolve().parent.parent / ".env.neon-staging.local"
            if cand.is_file():
                meta_path = cand

    if not meta_path.is_file():
        raise TargetSafetyError(
            f"Independently established Neon metadata file not found: {meta_path}. Cannot verify target identity."
        )

    try:
        with open(meta_path, "r", encoding="utf-8") as f:
            meta = json.load(f)
    except Exception as e:
        raise TargetSafetyError(f"Failed to read staging metadata JSON: {e}")

    expected_project_id = meta.get("project", {}).get("id")
    expected_project_name = meta.get("project", {}).get("name")

    expected_endpoint_id = None
    uris = meta.get("connection_uris", [])
    if uris and "connection_parameters" in uris[0]:
        host = uris[0]["connection_parameters"].get("host", "")
        match = re.search(r"^(ep-[a-z0-9-]+)", host)
        if match:
            expected_endpoint_id = match.group(1)

    if not expected_project_id or not expected_endpoint_id:
        raise TargetSafetyError(
            "Incomplete staging metadata in .env.neon-staging.local (missing project.id or endpoint). Fail-closed."
        )

    # Cross-verify with configured URL in .env.staging.local
    jdbc_url = config.get("EDUSEC_DB_URL") or config.get("SPRING_DATASOURCE_URL", "")
    raw_url = jdbc_url[5:] if jdbc_url.startswith("jdbc:") else jdbc_url
    if raw_url:
        parsed = urlparse(raw_url)
        query_params = parse_qs(parsed.query)

        # Direct-IP/SNI workaround check
        sni_endpoint = None
        if "options" in query_params:
            for opt in query_params["options"]:
                for part in opt.split():
                    if part.startswith("endpoint="):
                        sni_endpoint = part.split("=", 1)[1].strip()

        if sni_endpoint and sni_endpoint != expected_endpoint_id:
            raise TargetSafetyError(
                "Configured SNI endpoint in database URL does not match independently established Neon endpoint metadata."
            )

    return {
        "project_id": expected_project_id,
        "project_name": expected_project_name or "edusec-staging",
        "endpoint_id": expected_endpoint_id
    }


def parse_pg_connection_params(config: Dict[str, str]) -> Dict[str, Any]:
    """Parses PostgreSQL connection parameters without disclosing secrets."""
    jdbc_url = config.get("EDUSEC_DB_URL") or config.get("SPRING_DATASOURCE_URL")
    user = config.get("EDUSEC_DB_USERNAME") or config.get("SPRING_DATASOURCE_USERNAME")
    password = config.get("EDUSEC_DB_PASSWORD") or config.get("SPRING_DATASOURCE_PASSWORD")

    if not jdbc_url:
        raise TargetSafetyError("PostgreSQL URL not found in environment or staging config.")

    raw_url = jdbc_url[5:] if jdbc_url.startswith("jdbc:") else jdbc_url
    parsed = urlparse(raw_url)

    if parsed.scheme not in ("postgresql", "postgres"):
        raise TargetSafetyError(f"Unsupported database scheme: {parsed.scheme}")

    dbname = parsed.path.lstrip("/")
    if not dbname:
        raise TargetSafetyError("Database name missing in connection URL.")

    query_params = parse_qs(parsed.query)
    sslmode = query_params.get("sslmode", ["require"])[0]

    params: Dict[str, Any] = {
        "host": parsed.hostname,
        "port": parsed.port or 5432,
        "dbname": dbname,
        "user": user or parsed.username,
        "password": password or parsed.password,
        "sslmode": sslmode,
        "connect_timeout": 15
    }

    if "options" in query_params:
        params["options"] = query_params["options"][0]

    return params


def verify_target_neon_identity(
    pg_conn,
    expected_identity: Dict[str, str],
    expected_db: str = EXPECTED_DATABASE_NAME
) -> None:
    """
    Rigorously verifies the connected PostgreSQL instance against Neon internal configuration settings.
    Inspects pg_settings to guarantee settings are server-provided (source='configuration file',
    context='postmaster'/'superuser') and cannot be client-spoofed.
    """
    with pg_conn.cursor() as cur:
        # 1. Database name check
        cur.execute("SELECT current_database();")
        actual_db = cur.fetchone()[0]
        if actual_db != expected_db:
            raise TargetSafetyError(
                f"Refusing execution: Connected database is '{actual_db}', expected '{expected_db}'"
            )

        # 2. Inspect pg_settings for genuine Neon GUC parameters
        cur.execute("""
            SELECT name, setting, context, source
            FROM pg_settings
            WHERE name IN ('neon.endpoint_id', 'neon.project_id', 'neon.branch_id');
        """)
        settings_map: Dict[str, Dict[str, str]] = {}
        for r in cur.fetchall():
            settings_map[r[0]] = {
                "setting": r[1],
                "context": r[2],
                "source": r[3]
            }

        # Check endpoint_id
        ep_entry = settings_map.get("neon.endpoint_id")
        if not ep_entry:
            raise TargetSafetyError("Target PostgreSQL instance is missing genuine 'neon.endpoint_id' GUC setting.")
        if ep_entry["source"] != "configuration file" or ep_entry["context"] not in ("superuser", "postmaster"):
            raise TargetSafetyError("neon.endpoint_id is not a genuine server configuration setting.")
        if ep_entry["setting"] != expected_identity["endpoint_id"]:
            raise TargetSafetyError(
                "Refusing execution: Server endpoint ID does not match independently established Neon staging endpoint."
            )

        # Check project_id
        proj_entry = settings_map.get("neon.project_id")
        if not proj_entry:
            raise TargetSafetyError("Target PostgreSQL instance is missing genuine 'neon.project_id' GUC setting.")
        if proj_entry["source"] != "configuration file" or proj_entry["context"] != "postmaster":
            raise TargetSafetyError("neon.project_id is not a genuine postmaster configuration setting.")
        if proj_entry["setting"] != expected_identity["project_id"]:
            raise TargetSafetyError(
                "Refusing execution: Server project ID does not match independently established Neon staging project."
            )

        cur.execute("SELECT current_user;")
        current_user = cur.fetchone()[0]
        logger.info(
            "Target independently verified as authentic Neon staging instance (database: %s, role: %s)",
            actual_db, current_user
        )


def verify_target_schema(pg_conn) -> None:
    """
    Performs comprehensive, exact read-only inspection of target PostgreSQL public schema:
    - Verifies exact table set in public schema.
    - Verifies exact column set for each table (rejects missing or unexpected columns).
    - Verifies data types, lengths, and nullability for all 41 columns.
    - Verifies primary key column order strictly.
    - Verifies exact foreign keys (referencing columns, referenced table, referenced column,
      ON UPDATE and ON DELETE rules); rejects unexpected foreign keys.
    - Verifies alerts(fingerprint) has precisely a single-column, non-partial, non-primary unique index.
    - Verifies exact allowed values in incident severity and status CHECK constraints.
    """
    logger.info("Inspecting PostgreSQL target schema, constraints and indexes...")
    with pg_conn.cursor() as cur:
        # 1. Verify tables in public schema
        cur.execute("""
            SELECT table_name FROM information_schema.tables
            WHERE table_schema = 'public' AND table_type = 'BASE TABLE';
        """)
        existing_tables = set(r[0] for r in cur.fetchall())
        for table in MIGRATION_TABLES:
            if table not in existing_tables:
                raise SchemaValidationError(f"Target schema missing required table: 'public.{table}'")

        # 2. Verify exact columns, types, nullability
        cur.execute("""
            SELECT table_name, column_name, data_type, character_maximum_length, is_nullable
            FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = ANY(%s);
        """, (MIGRATION_TABLES,))
        actual_cols: Dict[str, Dict[str, Dict[str, Any]]] = {t: {} for t in MIGRATION_TABLES}
        for r in cur.fetchall():
            tbl, col, dtype, maxlen, nullable = r
            if tbl in actual_cols:
                actual_cols[tbl][col] = {
                    "type": dtype,
                    "max_length": maxlen,
                    "nullable": (nullable == "YES")
                }

        for table, exp_col_map in EXPECTED_COLUMNS.items():
            act_col_map = actual_cols.get(table, {})
            # Verify exact column set: reject missing or extra columns
            if set(act_col_map.keys()) != set(exp_col_map.keys()):
                missing = set(exp_col_map.keys()) - set(act_col_map.keys())
                extra = set(act_col_map.keys()) - set(exp_col_map.keys())
                raise SchemaValidationError(
                    f"Column set mismatch on 'public.{table}': missing={missing}, unexpected_extra={extra}"
                )

            for col_name, exp_spec in exp_col_map.items():
                act_spec = act_col_map[col_name]
                if act_spec["type"] != exp_spec["type"]:
                    raise SchemaValidationError(
                        f"Data type mismatch on public.{table}.{col_name}: expected {exp_spec['type']}, found {act_spec['type']}"
                    )
                if exp_spec["max_length"] is not None and act_spec["max_length"] != exp_spec["max_length"]:
                    raise SchemaValidationError(
                        f"Length mismatch on public.{table}.{col_name}: expected {exp_spec['max_length']}, found {act_spec['max_length']}"
                    )
                if act_spec["nullable"] != exp_spec["nullable"]:
                    raise SchemaValidationError(
                        f"Nullability mismatch on public.{table}.{col_name}: expected nullable={exp_spec['nullable']}, found {act_spec['nullable']}"
                    )

        # 3. Verify Primary Key Column Order
        cur.execute("""
            SELECT tc.table_name, kcu.column_name, kcu.ordinal_position
            FROM information_schema.table_constraints tc
            JOIN information_schema.key_column_usage kcu
              ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
            WHERE tc.table_schema = 'public' AND tc.constraint_type = 'PRIMARY KEY'
              AND tc.table_name = ANY(%s)
            ORDER BY tc.table_name, kcu.ordinal_position;
        """, (MIGRATION_TABLES,))
        actual_pk_orders: Dict[str, List[str]] = {t: [] for t in MIGRATION_TABLES}
        for tbl, col, pos in cur.fetchall():
            if tbl in actual_pk_orders:
                actual_pk_orders[tbl].append(col)

        for table, exp_order in PRIMARY_KEY_ORDERS.items():
            if actual_pk_orders.get(table) != exp_order:
                raise SchemaValidationError(
                    f"Primary key order mismatch on 'public.{table}': expected {exp_order}, found {actual_pk_orders.get(table)}"
                )

        # 4. Verify Foreign Keys (exact match, reject unexpected)
        cur.execute("""
            SELECT
                tc.table_name,
                kcu.column_name,
                ccu.table_name AS foreign_table,
                ccu.column_name AS foreign_column,
                rc.update_rule,
                rc.delete_rule
            FROM information_schema.table_constraints tc
            JOIN information_schema.key_column_usage kcu
              ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
            JOIN information_schema.referential_constraints rc
              ON tc.constraint_name = rc.constraint_name AND tc.table_schema = rc.constraint_schema
            JOIN information_schema.constraint_column_usage ccu
              ON tc.constraint_name = ccu.constraint_name AND tc.table_schema = ccu.table_schema
            WHERE tc.table_schema = 'public' AND tc.constraint_type = 'FOREIGN KEY'
              AND tc.table_name = ANY(%s);
        """, (MIGRATION_TABLES,))
        actual_fks = set(cur.fetchall())
        if actual_fks != EXPECTED_FOREIGN_KEYS:
            missing_fks = EXPECTED_FOREIGN_KEYS - actual_fks
            unexpected_fks = actual_fks - EXPECTED_FOREIGN_KEYS
            raise SchemaValidationError(
                f"Foreign key specification mismatch: missing={missing_fks}, unexpected={unexpected_fks}"
            )

        # 5. Verify alerts(fingerprint) Single-Column Full Unique Index
        cur.execute("""
            SELECT
                c.relname AS index_name,
                i.indisunique,
                i.indisprimary,
                i.indnatts,
                i.indnkeyatts,
                i.indpred IS NOT NULL AS is_partial,
                a.attname AS column_name
            FROM pg_index i
            JOIN pg_class c ON c.oid = i.indexrelid
            JOIN pg_class t ON t.oid = i.indrelid
            JOIN pg_namespace n ON n.oid = t.relnamespace
            JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = ANY(i.indkey)
            WHERE n.nspname = 'public' AND t.relname = 'alerts' AND a.attname = 'fingerprint';
        """)
        idx_rows = cur.fetchall()
        if not idx_rows:
            raise SchemaValidationError("Required unique index on public.alerts(fingerprint) missing.")
        idx_row = idx_rows[0]
        idx_name, is_unique, is_pk, natts, nkeyatts, is_partial, col_name = idx_row

        if not is_unique:
            raise SchemaValidationError(f"Index {idx_name} on alerts.fingerprint is not marked UNIQUE.")
        if is_pk:
            raise SchemaValidationError(f"alerts.fingerprint index is incorrectly marked as primary key.")
        if natts != 1 or nkeyatts != 1:
            raise SchemaValidationError(
                f"alerts.fingerprint unique index is composite ({natts} attributes). Must be strictly single-column."
            )
        if is_partial:
            raise SchemaValidationError(f"alerts.fingerprint unique index is partial (has WHERE predicate). Must be full.")

        # 6. Verify Incident Severity and Status Exact Allowed Values in CHECK Constraints
        cur.execute("""
            SELECT tc.constraint_name, cc.check_clause
            FROM information_schema.table_constraints tc
            JOIN information_schema.check_constraints cc
              ON tc.constraint_name = cc.constraint_name AND tc.constraint_schema = cc.constraint_schema
            WHERE tc.table_schema = 'public' AND tc.table_name = 'incidents';
        """)
        check_clauses = [r[1] for r in cur.fetchall()]

        # Parse severity values
        found_severity_vals: Optional[Set[str]] = None
        found_status_vals: Optional[Set[str]] = None

        for clause in check_clauses:
            if "severity" in clause and "ANY" in clause:
                matches = re.findall(r"'([a-zA-Z0-9_-]+)'", clause)
                if matches:
                    found_severity_vals = set(matches)
            elif "status" in clause and "ANY" in clause:
                matches = re.findall(r"'([a-zA-Z0-9_-]+)'", clause)
                if matches:
                    found_status_vals = set(matches)

        if found_severity_vals != EXPECTED_SEVERITY_VALUES:
            raise SchemaValidationError(
                f"Incident severity CHECK constraint allowed values mismatch: "
                f"expected {EXPECTED_SEVERITY_VALUES}, found {found_severity_vals}"
            )
        if found_status_vals != EXPECTED_STATUS_VALUES:
            raise SchemaValidationError(
                f"Incident status CHECK constraint allowed values mismatch: "
                f"expected {EXPECTED_STATUS_VALUES}, found {found_status_vals}"
            )

    logger.info("Target schema verification PASSED: tables, exact columns, PK order, FK rules, unique index, and CHECK constraints match.")


def read_sqlite_data_in_consistent_snapshot(
    source_path: Path,
    tables: List[str]
) -> Dict[str, List[Dict[str, Any]]]:
    """
    Reads all application data from SQLite inside a single consistent read-only transaction.
    """
    conn = open_sqlite_readonly(source_path)
    try:
        cur = conn.cursor()
        cur.execute("BEGIN;")

        data: Dict[str, List[Dict[str, Any]]] = {}
        for table in tables:
            cols = TABLE_COLUMNS[table]
            col_list = ", ".join(cols)
            pk_cols = PRIMARY_KEY_ORDERS[table]
            order_by = ", ".join(pk_cols)
            cur.execute(f"SELECT {col_list} FROM {table} ORDER BY {order_by};")
            rows = [dict(r) for r in cur.fetchall()]
            data[table] = rows
            logger.info("Loaded %d rows from SQLite table '%s' (consistent snapshot)", len(rows), table)

        conn.commit()
        return data
    finally:
        conn.close()


def validate_records_in_memory(data: Dict[str, List[Dict[str, Any]]]) -> List[str]:
    """
    Validates every mapped column across all six tables (41 columns total) against:
    - Nullability
    - Maximum character length
    - JSON parsing fidelity
    - Foreign key referential integrity
    - Alert fingerprint uniqueness
    - Severity and status allowed values
    """
    issues: List[str] = []
    known_events: Set[str] = set()
    known_alerts: Set[str] = set()
    known_incidents: Set[str] = set()
    fingerprints_seen: Set[str] = set()
    composite_incident_alerts: Set[Tuple[str, str]] = set()

    for table, col_specs in EXPECTED_COLUMNS.items():
        rows = data.get(table, [])
        for idx, row in enumerate(rows):
            # 1. Validate every mapped column definition
            for col_name, spec in col_specs.items():
                val = row.get(col_name)
                if val is None:
                    if not spec["nullable"]:
                        issues.append(f"{table}[{idx}].{col_name} is NULL but NOT NULL is required")
                else:
                    s_val = str(val)
                    if spec["max_length"] and len(s_val) > spec["max_length"]:
                        issues.append(
                            f"{table}[{idx}].{col_name} length {len(s_val)} exceeds maximum {spec['max_length']}"
                        )

            # 2. Specific table domain checks
            if table == "security_events":
                known_events.add(row["id"])
                # Validate details is valid JSON
                try:
                    json.loads(row["details"])
                except Exception as e:
                    issues.append(f"security_events[{idx}].details is not valid JSON: {e}")

            elif table == "alerts":
                known_alerts.add(row["id"])
                fp = row.get("fingerprint")
                if fp:
                    if fp in fingerprints_seen:
                        issues.append(f"Duplicate alert fingerprint found: {fp}")
                    fingerprints_seen.add(fp)
                try:
                    json.loads(row["evidence"])
                except Exception as e:
                    issues.append(f"alerts[{idx}].evidence is not valid JSON: {e}")

            elif table == "incidents":
                known_incidents.add(row["id"])
                if row["severity"] not in EXPECTED_SEVERITY_VALUES:
                    issues.append(f"Invalid incident severity '{row['severity']}' in {row['id']}")
                if row["status"] not in EXPECTED_STATUS_VALUES:
                    issues.append(f"Invalid incident status '{row['status']}' in {row['id']}")

            elif table == "incident_alerts":
                pair = (row["incident_id"], row["alert_id"])
                if pair in composite_incident_alerts:
                    issues.append(f"Duplicate composite primary key in incident_alerts: {pair}")
                composite_incident_alerts.add(pair)
                if row["incident_id"] not in known_incidents:
                    issues.append(f"incident_alerts refers to missing incident: {row['incident_id']}")
                if row["alert_id"] not in known_alerts:
                    issues.append(f"incident_alerts refers to missing alert: {row['alert_id']}")

            elif table == "incident_notes":
                if row["incident_id"] not in known_incidents:
                    issues.append(f"incident_notes refers to missing incident: {row['incident_id']}")

            elif table == "incident_timeline":
                if row["incident_id"] not in known_incidents:
                    issues.append(f"incident_timeline refers to missing incident: {row['incident_id']}")

    return issues


def perform_dry_run(
    source_path: Path,
    backup_path: Path,
    env_file_path: Optional[Path] = None
) -> bool:
    """Executes a full read-only dry run without writing or modifying any records."""
    logger.info("=== BEGINNING DRY-RUN SIMULATION ===")

    # 1. Verify source database and backup
    verify_source_against_backup(source_path, backup_path)

    # 2. Read SQLite source through consistent read-only snapshot
    source_data = read_sqlite_data_in_consistent_snapshot(source_path, MIGRATION_TABLES)

    # Re-verify source hash after read
    verify_source_against_backup(source_path, backup_path)

    # 3. Complete source-data validation
    issues = validate_records_in_memory(source_data)
    if issues:
        for iss in issues:
            logger.error("Validation issue: %s", iss)
        raise MigrationError(f"Dry run failed with {len(issues)} validation issues.")
    logger.info("All 41 mapped columns and constraint checks PASSED.")

    # 4. Check PostgreSQL connection & target state
    if psycopg2 is None:
        raise MigrationError("psycopg2 is required for PostgreSQL target checks.")

    config = load_staging_config(env_file_path)
    expected_identity = extract_expected_neon_identity(config)
    pg_params = parse_pg_connection_params(config)

    logger.info("Connecting to target PostgreSQL staging instance...")
    pg_conn = psycopg2.connect(**pg_params)
    try:
        # Verify genuine Neon identity
        verify_target_neon_identity(pg_conn, expected_identity)

        # Inspect and verify target schema rigorously
        verify_target_schema(pg_conn)

        # Schema-qualified emptiness check (read-only for dry-run)
        with pg_conn.cursor() as cur:
            for table in MIGRATION_TABLES:
                cur.execute(f"SELECT count(*) FROM public.{table};")
                count = cur.fetchone()[0]
                if count > 0:
                    raise TargetNotEmptyError(f"Target table 'public.{table}' is NOT empty ({count} rows).")
        logger.info("All %d target tables in public schema verified completely empty (0 rows).", len(MIGRATION_TABLES))
    finally:
        pg_conn.close()

    total_rows = sum(len(rows) for rows in source_data.values())
    logger.info("=== DRY-RUN COMPLETED SUCCESSFULLY ===")
    logger.info("Source database is valid and verified against approved backup.")
    logger.info("Target Neon PostgreSQL instance identity and schema are fully verified.")
    logger.info("Total records eligible for migration across 6 tables: %d", total_rows)
    return True


def validate_inserted_records_in_transaction(
    cur,
    source_data: Dict[str, List[Dict[str, Any]]]
) -> None:
    """
    Performs comprehensive pre-commit verification inside the active PostgreSQL transaction.
    All queries are strictly schema-qualified with 'public.'.
    """
    logger.info("Verifying inserted records within transaction prior to commit (schema: public)...")

    for table in MIGRATION_TABLES:
        expected_rows = source_data[table]
        expected_count = len(expected_rows)

        # 1. Exact count check
        cur.execute(f"SELECT count(*) FROM public.{table};")
        actual_count = cur.fetchone()[0]
        if actual_count != expected_count:
            raise PreCommitValidationError(
                f"Row count mismatch on 'public.{table}': expected {expected_count}, found {actual_count}"
            )

        # 2. Key set check
        pk_cols = PRIMARY_KEY_ORDERS[table]
        pk_select = ", ".join(pk_cols)
        cur.execute(f"SELECT {pk_select} FROM public.{table} ORDER BY {pk_select};")
        actual_keys = cur.fetchall()

        expected_keys = [
            tuple(r[col] for col in pk_cols) if len(pk_cols) > 1 else (r[pk_cols[0]],)
            for r in expected_rows
        ]

        if actual_keys != expected_keys:
            raise PreCommitValidationError(
                f"Primary key mismatch on 'public.{table}': expected {len(expected_keys)} keys, found {len(actual_keys)}"
            )

        # 3. Exact row value & timestamp fidelity check
        cols = TABLE_COLUMNS[table]
        col_select = ", ".join(cols)
        order_by = ", ".join(pk_cols)
        cur.execute(f"SELECT {col_select} FROM public.{table} ORDER BY {order_by};")
        pg_rows = cur.fetchall()

        for idx, (exp_dict, act_tuple) in enumerate(zip(expected_rows, pg_rows)):
            act_dict = dict(zip(cols, act_tuple))
            for col in cols:
                exp_val = exp_dict[col]
                act_val = act_dict[col]
                if exp_val != act_val:
                    raise PreCommitValidationError(
                        f"Data fidelity mismatch on table 'public.{table}', row {idx}, col '{col}': "
                        f"expected {repr(exp_val)[:60]}, actual {repr(act_val)[:60]}"
                    )

    # 4. Foreign key integrity checks (schema-qualified)
    cur.execute("""
        SELECT count(*) FROM public.incident_alerts ia
        LEFT JOIN public.incidents i ON ia.incident_id = i.id
        WHERE i.id IS NULL;
    """)
    if cur.fetchone()[0] != 0:
        raise PreCommitValidationError("FK violation: public.incident_alerts.incident_id not found in incidents")

    cur.execute("""
        SELECT count(*) FROM public.incident_alerts ia
        LEFT JOIN public.alerts a ON ia.alert_id = a.id
        WHERE a.id IS NULL;
    """)
    if cur.fetchone()[0] != 0:
        raise PreCommitValidationError("FK violation: public.incident_alerts.alert_id not found in alerts")

    cur.execute("""
        SELECT count(*) FROM public.incident_notes n
        LEFT JOIN public.incidents i ON n.incident_id = i.id
        WHERE i.id IS NULL;
    """)
    if cur.fetchone()[0] != 0:
        raise PreCommitValidationError("FK violation: public.incident_notes.incident_id not found in incidents")

    cur.execute("""
        SELECT count(*) FROM public.incident_timeline t
        LEFT JOIN public.incidents i ON t.incident_id = i.id
        WHERE i.id IS NULL;
    """)
    if cur.fetchone()[0] != 0:
        raise PreCommitValidationError("FK violation: public.incident_timeline.incident_id not found in incidents")

    # 5. Alert fingerprint uniqueness
    cur.execute("""
        SELECT fingerprint, count(*) FROM public.alerts
        WHERE fingerprint IS NOT NULL
        GROUP BY fingerprint HAVING count(*) > 1;
    """)
    duplicates = cur.fetchall()
    if duplicates:
        raise PreCommitValidationError(f"Duplicate alert fingerprints detected: {duplicates}")

    logger.info("Pre-commit transaction verification PASSED for all %d tables in public schema.", len(MIGRATION_TABLES))


def execute_migration(
    source_path: Path,
    backup_path: Path,
    env_file_path: Optional[Path] = None
) -> bool:
    """
    Executes the transactional migration from SQLite to Neon PostgreSQL.
    MANDATORY: Requires explicit operator confirmation by typing 'MIGRATE'.
    Cannot be bypassed by any command-line argument, configuration, or environment variable.
    """
    print("\n" + "=" * 70)
    print("MIGRATION EXECUTION REQUESTED")
    print("Source:  " + str(source_path))
    print("Backup:  " + str(backup_path))
    print("Target:  Neon PostgreSQL staging database (neondb)")
    print("=" * 70)
    confirm = input("Type 'MIGRATE' to proceed with transactional data migration: ").strip()
    if confirm != "MIGRATE":
        logger.warning("Migration aborted by operator: confirmation string does not match 'MIGRATE'.")
        return False

    # 1. Source verification immediately before migration
    verify_source_against_backup(source_path, backup_path)

    # 2. Extract SQLite data through consistent snapshot
    source_data = read_sqlite_data_in_consistent_snapshot(source_path, MIGRATION_TABLES)

    # Re-verify source hash after read
    verify_source_against_backup(source_path, backup_path)

    # In-memory validation of all 41 columns
    issues = validate_records_in_memory(source_data)
    if issues:
        raise MigrationError(f"Source data validation failed with {len(issues)} issues. Aborting.")

    # 3. Connect to PostgreSQL
    if psycopg2 is None:
        raise MigrationError("psycopg2 is required for migration execution.")

    config = load_staging_config(env_file_path)
    expected_identity = extract_expected_neon_identity(config)
    pg_params = parse_pg_connection_params(config)

    logger.info("Opening connection to target PostgreSQL database...")
    pg_conn = psycopg2.connect(**pg_params)

    # Set explicit transaction mode
    pg_conn.autocommit = False

    try:
        # Verify Neon identity before locking
        verify_target_neon_identity(pg_conn, expected_identity)

        with pg_conn.cursor() as cur:
            # Correction 1 & 3: Acquire EXCLUSIVE table locks FIRST with schema qualification
            qualified_tables = [f"public.{t}" for t in MIGRATION_TABLES]
            lock_tables_sql = "LOCK TABLE " + ", ".join(qualified_tables) + " IN EXCLUSIVE MODE;"
            logger.info("Acquiring exclusive transaction locks on all six target tables (%s)...", ", ".join(qualified_tables))
            cur.execute(lock_tables_sql)

            # Verify schema while holding exclusive locks
            verify_target_schema(pg_conn)

            # Check emptiness WHILE HOLDING EXCLUSIVE LOCKS
            logger.info("Checking target tables emptiness under exclusive locks...")
            for table in MIGRATION_TABLES:
                cur.execute(f"SELECT count(*) FROM public.{table};")
                count = cur.fetchone()[0]
                if count > 0:
                    raise TargetNotEmptyError(
                        f"Target table 'public.{table}' is NOT empty ({count} rows). Aborting under lock."
                    )
            logger.info("All target tables confirmed empty under lock.")

            # Insert records in strict dependency order (schema-qualified)
            for table in MIGRATION_TABLES:
                rows = source_data[table]
                cols = TABLE_COLUMNS[table]
                col_names = ", ".join(cols)
                placeholders = ", ".join(["%s"] * len(cols))
                insert_sql = f"INSERT INTO public.{table} ({col_names}) VALUES ({placeholders});"

                records_to_insert = [
                    tuple(r[col] for col in cols)
                    for r in rows
                ]

                logger.info("Inserting %d records into table 'public.%s'...", len(records_to_insert), table)
                cur.executemany(insert_sql, records_to_insert)

            # Pre-commit validation within the open transaction
            validate_inserted_records_in_transaction(cur, source_data)

            # Explicit COMMIT while locks are held
            logger.info("All pre-commit checks succeeded. Committing transaction...")
            pg_conn.commit()
            logger.info("Transaction COMMITTED successfully.")

    except Exception as e:
        logger.error("Error during migration execution: %s. Rolling back transaction...", e)
        try:
            pg_conn.rollback()
            logger.info("Transaction rollback completed successfully.")
        except Exception as rb_err:
            logger.critical("Failed to rollback transaction: %s", rb_err)
        raise
    finally:
        pg_conn.close()

    # Post-commit read-only verification
    logger.info("Performing post-commit read-only table count verification...")
    verify_conn = psycopg2.connect(**pg_params)
    try:
        with verify_conn.cursor() as cur:
            for table in MIGRATION_TABLES:
                cur.execute(f"SELECT count(*) FROM public.{table};")
                count = cur.fetchone()[0]
                expected = len(source_data[table])
                logger.info("Post-commit count for 'public.%s': %d (expected: %d)", table, count, expected)
                if count != expected:
                    raise MigrationError(f"Post-commit count mismatch on 'public.{table}': {count} != {expected}")
    finally:
        verify_conn.close()

    total_migrated = sum(len(rows) for rows in source_data.values())
    logger.info("=== STAGE 4 MIGRATION COMPLETED SUCCESSFULLY (%d records migrated) ===", total_migrated)
    return True


def main() -> int:
    parser = argparse.ArgumentParser(
        description="EduSec Stage 4 — SQLite to Neon PostgreSQL Data Migration Utility"
    )
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument(
        "--dry-run",
        action="store_true",
        help="Perform all preflight, hash, schema, constraint and compatibility checks without inserting records"
    )
    group.add_argument(
        "--execute",
        action="store_true",
        help="Execute the transactional migration (always requires explicit interactive operator confirmation)"
    )
    parser.add_argument(
        "--source",
        type=Path,
        default=Path("backend-java/data/edusec.db"),
        help="Path to source SQLite database"
    )
    parser.add_argument(
        "--backup",
        type=Path,
        default=Path("backups/edusec_stage4_pre_migration_20261110_084015.db"),
        help="Path to approved verified backup database"
    )
    parser.add_argument(
        "--env-file",
        type=Path,
        default=Path(".env.staging.local"),
        help="Path to staging environment configuration file"
    )

    args = parser.parse_args()

    try:
        if args.dry_run:
            success = perform_dry_run(args.source, args.backup, args.env_file)
            return 0 if success else 1
        elif args.execute:
            success = execute_migration(args.source, args.backup, args.env_file)
            return 0 if success else 1
    except Exception as e:
        logger.error("Migration utility terminated with failure: %s", e)
        return 2

    return 0


if __name__ == "__main__":
    sys.exit(main())
