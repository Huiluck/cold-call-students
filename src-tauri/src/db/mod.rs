use crate::error::AppResult;
use rusqlite::{Connection, OptionalExtension};
use std::path::Path;

pub mod imports;
pub mod roster;
pub mod sessions;

pub fn now() -> String {
    // SQLite local time keeps the app timezone-consistent with the OS.
    let conn = Connection::open_in_memory().ok();
    conn.and_then(|c| {
        c.query_row("SELECT datetime('now','localtime')", [], |r| r.get::<_, String>(0))
            .ok()
    })
    .unwrap_or_else(|| "1970-01-01 00:00:00".to_string())
}

pub fn open(path: &Path) -> AppResult<Connection> {
    let conn = Connection::open(path)?;
    conn.execute_batch(
        "PRAGMA journal_mode=WAL;
         PRAGMA foreign_keys=ON;
         PRAGMA synchronous=NORMAL;
         PRAGMA busy_timeout=3000;",
    )?;
    migrate(&conn)?;
    Ok(conn)
}

pub fn migrate(conn: &Connection) -> AppResult<()> {
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS meta (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS students (
            id INTEGER PRIMARY KEY,
            student_no TEXT,
            name TEXT NOT NULL CHECK(length(trim(name)) > 0),
            gender TEXT,
            group_name TEXT,
            active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
            archived_at TEXT,
            created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
        );
        CREATE UNIQUE INDEX IF NOT EXISTS ux_students_no
            ON students(student_no)
            WHERE student_no IS NOT NULL AND student_no <> '';
        CREATE INDEX IF NOT EXISTS ix_students_active ON students(active, name);

        CREATE TABLE IF NOT EXISTS sessions (
            id INTEGER PRIMARY KEY,
            mode TEXT NOT NULL,
            started_at TEXT NOT NULL,
            ended_at TEXT
        );

        CREATE TABLE IF NOT EXISTS picks (
            id INTEGER PRIMARY KEY,
            session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
            student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
            draw_id TEXT NOT NULL UNIQUE,
            seq INTEGER NOT NULL,
            picked_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS ix_picks_session ON picks(session_id, seq);

        CREATE TABLE IF NOT EXISTS imports (
            id INTEGER PRIMARY KEY,
            imported_at TEXT NOT NULL,
            source_name TEXT NOT NULL,
            rows_in INTEGER NOT NULL,
            added INTEGER NOT NULL,
            updated INTEGER NOT NULL,
            archived INTEGER NOT NULL,
            skipped INTEGER NOT NULL,
            snapshot_file TEXT
        );
        "#,
    )?;
    conn.pragma_update(None, "user_version", 1)?;
    Ok(())
}

pub fn meta_get(conn: &Connection, key: &str) -> AppResult<Option<String>> {
    let value = conn
        .query_row("SELECT value FROM meta WHERE key = ?1", [key], |r| {
            r.get::<_, String>(0)
        })
        .optional()?;
    Ok(value)
}

pub fn meta_set(conn: &Connection, key: &str, value: &str) -> AppResult<()> {
    conn.execute(
        "INSERT INTO meta(key, value) VALUES(?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        [key, value],
    )?;
    Ok(())
}

pub fn touch(conn: &Connection) -> AppResult<()> {
    meta_set(conn, "updated_at", &now())
}

