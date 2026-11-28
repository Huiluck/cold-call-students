use crate::class_store::ClassStore;
use crate::error::{AppError, AppResult};
use crate::importer::detect::{
    build_rows_preview, detect_header_row, group_by_class, header_for, parse_rows, suggest_mapping,
    MAX_ROSTER,
};
use crate::importer::read::{read_bytes, SheetGrid};
use crate::models::{ClassCount, ImportPreview, RowError};

pub fn pick_sheet<'a>(grids: &'a [SheetGrid], sheet: Option<&str>) -> AppResult<&'a SheetGrid> {
    if let Some(name) = sheet {
        grids
            .iter()
            .find(|g| g.name == name)
            .ok_or_else(|| AppError::new("SHEET", "找不到这张工作表"))
    } else {
        grids
            .first()
            .ok_or_else(|| AppError::new("SHEET", "这个文件没有工作表"))
    }
}

pub fn build_preview(
    file_name: &str,
    grids: &[SheetGrid],
    sheet: Option<&str>,
    fallback_class: Option<&str>,
    existing: &std::collections::HashSet<String>,
    mapping_override: Option<&crate::models::ColumnMapping>,
) -> AppResult<ImportPreview> {
    let grid = pick_sheet(grids, sheet)?;
    let header_row = detect_header_row(&grid.rows);
    let mapping = mapping_override
        .cloned()
        .unwrap_or_else(|| suggest_mapping(&header_for(header_row, &grid.rows), header_row.is_some()));
    let (students, errors) = parse_rows(&grid.rows, header_row, &mapping, MAX_ROSTER);

    let mut warnings = Vec::new();
    if header_row.is_none() {
        warnings.push("这张表没有表头，已按第一列班级、第二列姓名识别".to_string());
    }
    let no_class_values = !students.is_empty() && students.iter().all(|s| s.class_name.is_none());
    let blank_class_count = students.iter().filter(|s| s.class_name.is_none()).count();
    let needs_class = mapping.class_name.is_none() || no_class_values;
    if needs_class {
        if let Some(f) = fallback_class.filter(|v| !v.trim().is_empty()) {
            warnings.push(format!("没有可用的班级列，将全部导入「{}」", f.trim()));
        } else {
            warnings.push("没有可用的班级列，请在导入前填写班级名称".to_string());
        }
    } else if blank_class_count > 0 {
        warnings.push(format!(
            "有 {blank_class_count} 行没有班级，将放入「未分班」并跳过，建议补齐班级列"
        ));
    }
    if students.len() >= MAX_ROSTER {
        warnings.push(format!("名单超过 {MAX_ROSTER} 行，已截断"));
    }

    let groups = group_by_class(&students, fallback_class)?;
    let fallback_required = needs_class
        && fallback_class.map(|v| v.trim().is_empty()).unwrap_or(true);
    let classes = groups
        .iter()
        .filter(|(name, _)| !(fallback_required && name == "未分班"))
        .map(|(name, list)| ClassCount {
            name: name.clone(),
            count: list.len(),
            existing: existing.contains(&crate::util::normalize_class_name(name)),
        })
        .collect::<Vec<_>>();

    let mut seen = std::collections::HashMap::<String, usize>::new();
    for s in &students {
        *seen.entry(s.name.clone()).or_default() += 1;
    }
    let duplicated: Vec<String> = seen.iter().filter(|(_, n)| **n > 1).map(|(k, _)| k.clone()).collect();
    if !duplicated.is_empty() {
        warnings.push(format!(
            "班内重名 {} 人（{}），将按出现顺序匹配，建议手动区分",
            duplicated.len(),
            duplicated.iter().take(3).cloned().collect::<Vec<_>>().join("、")
        ));
    }

    Ok(ImportPreview {
        file_name: file_name.to_string(),
        sheets: grids.iter().map(|g| g.name.clone()).collect(),
        sheet: grid.name.clone(),
        header_row,
        header: header_for(header_row, &grid.rows),
        rows: build_rows_preview(&grid.rows, header_row),
        total_rows: students.len(),
        mapping: mapping.clone(),
        warnings,
        errors,
        class_column_present: mapping.class_name.is_some(),
        classes,
        fallback_required,
    })
}

pub fn preview_from_bytes(
    store: &ClassStore,
    file_name: &str,
    bytes: &[u8],
    sheet: Option<&str>,
    fallback_class: Option<&str>,
    mapping: Option<&crate::models::ColumnMapping>,
) -> AppResult<ImportPreview> {
    let grids = read_bytes(file_name, bytes)?;
    let existing = store
        .list()?
        .classes
        .into_iter()
        .map(|c| crate::util::normalize_class_name(&c.name))
        .collect();
    build_preview(file_name, &grids, sheet, fallback_class, &existing, mapping)
}

pub fn _row_error(row: usize, message: impl Into<String>) -> RowError {
    RowError {
        row,
        message: message.into(),
    }
}
