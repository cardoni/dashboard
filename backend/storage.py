"""Lightweight SQLite telemetry and audit-event store using Python stdlib `sqlite3`."""

from __future__ import annotations

import sqlite3
import threading
from datetime import UTC, datetime, timedelta
from pathlib import Path

from backend.models import ActivityEvent, HistoryPoint


def _to_iso_utc(ts: datetime | str | None) -> str:
    if ts is None:
        return datetime.now(UTC).isoformat()
    if isinstance(ts, str):
        return ts
    if ts.tzinfo is None:
        return ts.replace(tzinfo=UTC).isoformat()
    return ts.astimezone(UTC).isoformat()


def _parse_iso(ts_str: str) -> datetime:
    parsed = datetime.fromisoformat(ts_str)
    if parsed.tzinfo is None:
        return parsed.replace(tzinfo=UTC)
    return parsed


class TelemetryStore:
    """Persistent (or `:memory:`) SQLite store for time-series metrics and audit events."""

    def __init__(self, db_path: str | Path = "data/dashboard.db") -> None:
        self._db_path = str(db_path)
        self._lock = threading.Lock()

        if self._db_path != ":memory:":
            Path(self._db_path).parent.mkdir(parents=True, exist_ok=True, mode=0o700)
            Path(self._db_path).touch(mode=0o600, exist_ok=True)
            Path(self._db_path).chmod(0o600)

        self._conn = sqlite3.connect(self._db_path, check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._init_schema()

    def _init_schema(self) -> None:
        with self._lock:
            cur = self._conn.cursor()
            if self._db_path != ":memory:":
                cur.execute("PRAGMA journal_mode=WAL;")
            cur.execute(
                """
                CREATE TABLE IF NOT EXISTS metric_samples (
                    series TEXT NOT NULL,
                    ts TEXT NOT NULL,
                    value REAL NOT NULL
                )
                """
            )
            cur.execute(
                """
                CREATE INDEX IF NOT EXISTS idx_metric_samples_series_ts
                ON metric_samples (series, ts)
                """
            )
            cur.execute(
                """
                CREATE TABLE IF NOT EXISTS audit_events (
                    id TEXT PRIMARY KEY,
                    ts TEXT NOT NULL,
                    domain TEXT NOT NULL,
                    severity TEXT NOT NULL,
                    title TEXT NOT NULL,
                    detail TEXT NOT NULL,
                    actor TEXT NOT NULL
                )
                """
            )
            cur.execute(
                """
                CREATE INDEX IF NOT EXISTS idx_audit_events_ts
                ON audit_events (ts)
                """
            )
            self._conn.commit()

    def record_metric(
        self,
        series: str,
        value: float,
        ts: datetime | str | None = None,
    ) -> None:
        """Record a single time-series metric sample."""
        self.record_sample({series: value}, ts)

    def record_sample(self, values: dict[str, float], ts: datetime | str | None = None) -> None:
        """Commit all measurements from one check with the same timestamp."""
        ts_iso = _to_iso_utc(ts)
        with self._lock, self._conn:
            self._conn.executemany(
                "INSERT INTO metric_samples (series, ts, value) VALUES (?, ?, ?)",
                [(series, ts_iso, float(value)) for series, value in values.items()],
            )

    def get_series(self, series: str, limit: int = 48) -> list[HistoryPoint]:
        """Return up to `limit` most recent samples for `series` in chronological order."""
        safe_limit = max(1, int(limit))
        with self._lock:
            rows = self._conn.execute(
                """
                SELECT ts, value
                FROM metric_samples
                WHERE series = ?
                ORDER BY ts DESC, rowid DESC
                LIMIT ?
                """,
                (series, safe_limit),
            ).fetchall()

        points = [
            HistoryPoint(timestamp=_parse_iso(row["ts"]), value=float(row["value"]))
            for row in reversed(rows)
        ]
        return points

    def record_event(self, event: ActivityEvent) -> None:
        """Persist an `ActivityEvent` in the audit log."""
        ts_iso = _to_iso_utc(event.timestamp)
        with self._lock:
            self._conn.execute(
                """
                INSERT OR REPLACE INTO audit_events
                    (id, ts, domain, severity, title, detail, actor)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    event.id,
                    ts_iso,
                    event.domain,
                    event.severity,
                    event.title,
                    event.detail,
                    event.actor,
                ),
            )
            self._conn.commit()

    def list_events(self, limit: int = 30) -> list[ActivityEvent]:
        """Return up to `limit` most recent audit events (newest first)."""
        safe_limit = max(1, int(limit))
        with self._lock:
            rows = self._conn.execute(
                """
                SELECT id, ts, domain, severity, title, detail, actor
                FROM audit_events
                ORDER BY ts DESC, rowid DESC
                LIMIT ?
                """,
                (safe_limit,),
            ).fetchall()

        return [
            ActivityEvent(
                id=row["id"],
                timestamp=_parse_iso(row["ts"]),
                domain=row["domain"],
                severity=row["severity"],
                title=row["title"],
                detail=row["detail"],
                actor=row["actor"],
            )
            for row in rows
        ]

    def wan_uptime(self) -> float | None:
        since = _to_iso_utc(datetime.now(UTC) - timedelta(hours=24))
        with self._lock:
            row = self._conn.execute(
                "SELECT ROUND(AVG(value)*100, 2) FROM metric_samples WHERE series='wan_online' AND ts>=?",
                (since,),
            ).fetchone()
            return row[0]

    def prune(self) -> None:
        now = datetime.now(UTC)
        with self._lock, self._conn:
            self._conn.execute(
                "DELETE FROM metric_samples WHERE ts < ?", (_to_iso_utc(now - timedelta(days=2)),)
            )
            self._conn.execute(
                "DELETE FROM audit_events WHERE ts < ?", (_to_iso_utc(now - timedelta(days=30)),)
            )

    def close(self) -> None:
        """Close the underlying SQLite connection."""
        with self._lock:
            self._conn.close()
