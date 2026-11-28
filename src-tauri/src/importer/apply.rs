use crate::class_store::ClassStore;
use crate::db;
use crate::error::{AppError, AppResult};
use crate::importer::detect::{group_by_class, parse_rows};
use crate::importer::preview::pick_sheet;
use crate::importer::read::read_bytes;
use crate::models::{ImportClassResult, ImportReport, RowError};

pub fn import_workbook(
    store: &ClassStore,
    file_name: &str,
    bytes: &[u8],
    sheet: Option<&str>,
    header_row: Option<usize>,
    mapping: &crate::models::ColumnMapping,
    fallback_class: Option<&str>,
    clear_history: bool,
) -> AppResult<ImportReport> {
    let grids = read_bytes(file_name, bytes)?;
    let grid = pick_sheet(&grids, sheet)?;
    let (students, errors) = parse_rows(&grid.rows, header_row, mapping, crate::importer::detect::MAX_ROSTER);
    if students.is_empty() {
        return Err(AppError::new("EMPTY_ROSTER", "没有读到有效学生，请检查列映射"));
    }
    let groups = group_by_class(&students, fallback_class)?;
    let mut report = ImportReport {
        total_rows: students.len(),
        classes: Vec::new(),
        errors,
        warnings: Vec::new(),
    };
    let mut existing_names = std::collections::HashSet::new();
    for (name, list) in groups {
        let normalized = crate::util::normalize_class_name(&name);
        if normalized.is_empty() || normalized == "未分班" {
            report.warnings.push("有学生没有班级，已跳过".to_string());
            continue;
        }
        let result = (|| -> AppResult<ImportClassResult> {
            let (summary, created) = store.ensure(&name, &mut existing_names)?;
            let (_path, mut conn) = store.open_db(&summary.id)?;
            let snapshot_file = if created {
                None
            } else {
                Some(store.backup(&conn, "import")?.to_string_lossy().to_string())
            };
            let import_students = list
                .iter()
                .map(|s| db::roster::ImportStudent {
                    student_no: s.student_no.clone(),
                    name: s.name.clone(),
                    gender: s.gender.clone(),
                    group_name: s.group_name.clone(),
                })
                .collect::<Vec<_>>();
            let replaced = db::roster::replace_roster(
                &mut conn,
                &import_students,
                &db::roster::ReplaceOptions { clear_history },
            )?;
            let skipped = list.len().saturating_sub(import_students.len());
            db::imports::insert_import_log(
                &conn,
                file_name,
                list.len(),
                &replaced,
                skipped,
                snapshot_file.as_deref(),
            )?;
            Ok(ImportClassResult {
                class_id: summary.id.clone(),
                class_name: summary.name.clone(),
                file_path: summary.file_path.clone(),
                created,
                added: replaced.added,
                updated: replaced.updated,
                archived: replaced.archived,
                skipped,
                snapshot_file,
            })
        })();
        match result {
            Ok(r) => report.classes.push(r),
            Err(err) => report.warnings.push(format!("班级「{name}」导入失败：{}", err.message)),
        }
    }
    if report.classes.is_empty() {
        let msg = report
            .warnings
            .first()
            .cloned()
            .unwrap_or_else(|| "没有导入任何班级".to_string());
        return Err(AppError::new("IMPORT", msg));
    }
    Ok(report)
}

pub fn _row_error(row: usize, message: impl Into<String>) -> RowError {
    RowError { row, message: message.into() }
}
