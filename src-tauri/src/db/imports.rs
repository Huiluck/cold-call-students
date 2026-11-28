use crate::error::{AppError, AppResult};
use crate::models::ImportRecord;
use rusqlite::{params, Connection};

pub fn insert_import_log(
    conn: &Connection,
    source: &str,
    rows_in: usize,
    report: &crate::db::roster::ReplaceReport,
    skipped: usize,
    snapshot: Option<&str>,
) -> AppResult<()> {
    conn.execute(
        "INSERT INTO imports(imported_at, source_name, rows_in, added, updated, archived, skipped, snapshot_file)
         VALUES(datetime('now','localtime'), ?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![source, rows_in as i64, report.added as i64, report.updated as i64, report.archived as i64, skipped as i64, snapshot],
    )?;
    Ok(())
}

pub fn list_imports(conn: &Connection, limit: i64) -> AppResult<Vec<ImportRecord>> {
    let mut stmt = conn.prepare(
        "SELECT id, imported_at, source_name, rows_in, added, updated, archived, skipped, snapshot_file
         FROM imports ORDER BY id DESC LIMIT ?1",
    )?;
    let rows = stmt.query_map([limit], |r| {
        let snapshot: Option<String> = r.get(8)?;
        let can_restore = snapshot
            .as_deref()
            .map(|p| !p.is_empty() && std::path::Path::new(p).exists())
            .unwrap_or(false);
        Ok(ImportRecord {
            id: r.get(0)?,
            imported_at: r.get(1)?,
            source_name: r.get(2)?,
            rows_in: r.get(3)?,
            added: r.get(4)?,
            updated: r.get(5)?,
            archived: r.get(6)?,
            skipped: r.get(7)?,
            snapshot_file: snapshot,
            can_restore,
        })
    })?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

pub fn snapshot_for(conn: &Connection, import_id: i64) -> AppResult<Option<String>> {
    conn.query_row(
        "SELECT snapshot_file FROM imports WHERE id=?1",
        [import_id],
        |r| r.get::<_, Option<String>>(0),
    )
    .map_err(|_| AppError::new("NOT_FOUND", "找不到这条导入记录"))
}
