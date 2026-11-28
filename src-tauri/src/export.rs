use crate::error::{AppError, AppResult};
use rusqlite::Connection;
use rust_xlsxwriter::{Color, Format, Workbook};
use std::path::Path;

pub fn export_stats(conn: &Connection, dest: &Path) -> AppResult<std::path::PathBuf> {
    let stats = crate::db::sessions::student_stats(conn)?;

    let mut wb = Workbook::new();
    let header = Format::new()
        .set_bold()
        .set_background_color(Color::RGB(0xF4EFE4));
    let body = Format::new();

    let summary = wb.add_worksheet();
    summary
        .set_name("汇总")
        .map_err(|e| AppError::new("EXPORT", e.to_string()))?;
    let has_no = stats
        .iter()
        .any(|s| s.student_no.as_deref().map(|v| !v.is_empty()).unwrap_or(false));
    let mut col: u16 = 0;
    if has_no {
        summary
            .write_string_with_format(0, 0, "学号", &header)
            .map_err(|e| AppError::new("EXPORT", e.to_string()))?;
        col = 1;
    }
    summary
        .write_string_with_format(0, col, "姓名", &header)
        .map_err(|e| AppError::new("EXPORT", e.to_string()))?;
    summary
        .write_string_with_format(0, col + 1, "被点次数", &header)
        .map_err(|e| AppError::new("EXPORT", e.to_string()))?;
    summary
        .write_string_with_format(0, col + 2, "最近被点", &header)
        .map_err(|e| AppError::new("EXPORT", e.to_string()))?;
    for (i, s) in stats.iter().enumerate() {
        let row = (i + 1) as u32;
        if has_no {
            summary
                .write_string_with_format(row, 0, s.student_no.clone().unwrap_or_default(), &body)
                .ok();
        }
        summary
            .write_string_with_format(row, col, s.name.clone(), &body)
            .ok();
        summary
            .write_number_with_format(row, col + 1, s.picks as f64, &body)
            .ok();
        summary
            .write_string_with_format(row, col + 2, s.last_picked_at.clone().unwrap_or_default(), &body)
            .ok();
    }
    summary.set_column_width(0, 16).ok();
    summary.set_column_width(1, 16).ok();
    summary.set_column_width(2, 12).ok();
    summary.set_column_width(3, 22).ok();

    let detail = wb.add_worksheet();
    detail
        .set_name("明细")
        .map_err(|e| AppError::new("EXPORT", e.to_string()))?;
    detail.write_string_with_format(0, 0, "轮次开始", &header).ok();
    detail.write_string_with_format(0, 1, "抽中时间", &header).ok();
    detail.write_string_with_format(0, 2, "姓名", &header).ok();
    let mut stmt = conn.prepare(
        "SELECT s.started_at, p.picked_at, st.name
         FROM picks p JOIN sessions s ON s.id=p.session_id
         JOIN students st ON st.id=p.student_id ORDER BY p.id",
    )?;
    let rows = stmt.query_map([], |r| {
        Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?))
    })?;
    for (i, row) in rows.enumerate() {
        let (started, picked, name) = row?;
        let r = (i + 1) as u32;
        detail.write_string_with_format(r, 0, started, &body).ok();
        detail.write_string_with_format(r, 1, picked, &body).ok();
        detail.write_string_with_format(r, 2, name, &body).ok();
    }
    detail.set_column_width(0, 22).ok();
    detail.set_column_width(1, 22).ok();
    detail.set_column_width(2, 16).ok();

    wb.save(dest)?;
    Ok(dest.to_path_buf())
}

pub fn default_export_path(file_name: &str) -> std::path::PathBuf {
    let base = std::env::var_os("USERPROFILE")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|| std::path::PathBuf::from("."))
        .join("Downloads");
    let _ = std::fs::create_dir_all(&base);
    base.join(file_name)
}
