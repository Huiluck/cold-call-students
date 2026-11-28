use crate::error::AppResult;
use crate::models::{ColumnMapping, ParsedStudent, RowError};
use crate::util::{clean_cell, has_cjk, normalize_class_name, normalize_name, normalize_student_no};

pub const MAX_ROSTER: usize = 500;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Field {
    Class,
    Name,
    StudentNo,
    Gender,
    Group,
}

fn norm_header(s: &str) -> String {
    clean_cell(s)
        .chars()
        .filter(|c| !c.is_whitespace())
        .collect::<String>()
        .to_ascii_lowercase()
}

fn header_kind(s: &str) -> Option<Field> {
    let h = norm_header(s);
    if h.is_empty() {
        return None;
    }
    let class = ["班级", "班别", "班级名称", "班", "class", "clazz"];
    let name = ["姓名", "名字", "名称", "学生姓名", "学生", "name"];
    let no = ["学号", "学籍号", "考号", "编号", "studentno", "student_no", "id"];
    let gender = ["性别", "sex", "gender"];
    let group = ["小组", "组别", "分组", "group"];
    if class.contains(&h.as_str()) {
        Some(Field::Class)
    } else if name.contains(&h.as_str()) {
        Some(Field::Name)
    } else if no.contains(&h.as_str()) {
        Some(Field::StudentNo)
    } else if gender.contains(&h.as_str()) {
        Some(Field::Gender)
    } else if group.contains(&h.as_str()) {
        Some(Field::Group)
    } else {
        None
    }
}

fn looks_like_class(s: &str) -> bool {
    let t = normalize_class_name(s);
    !t.is_empty() && (t.contains('班') || t.to_ascii_lowercase().contains("class"))
}

fn looks_like_name(s: &str) -> bool {
    let Some(name) = normalize_name(s) else { return false };
    let n = name.chars().count();
    (2..=12).contains(&n) && (has_cjk(&name) || name.contains('·') || name.chars().all(|c| c.is_alphabetic() || c == ' '))
}

pub fn detect_header_row(rows: &[Vec<String>]) -> Option<usize> {
    let limit = rows.len().min(5);
    for (idx, row) in rows.iter().take(limit).enumerate() {
        let has_name = row.iter().any(|c| matches!(header_kind(c), Some(Field::Name)));
        let has_class = row.iter().any(|c| matches!(header_kind(c), Some(Field::Class)));
        if has_name && (has_class || row.len() <= 8) {
            return Some(idx);
        }
    }
    // No header aliases: treat the first non-empty row as data when it looks like
    // "班级 | 姓名" (the usual two-column export).
    if let Some(row) = rows.iter().find(|r| r.iter().any(|c| !clean_cell(c).is_empty())) {
        if row.len() >= 2 && looks_like_class(&row[0]) && looks_like_name(&row[1]) {
            return None;
        }
    }
    None
}

pub fn suggest_mapping(header: &[String], has_header: bool) -> ColumnMapping {
    if !has_header {
        return ColumnMapping {
            class_name: Some(0),
            name: Some(1),
            student_no: None,
            gender: None,
            group_name: None,
        };
    }
    let mut mapping = ColumnMapping::default();
    for (idx, cell) in header.iter().enumerate() {
        match header_kind(cell) {
            Some(Field::Class) if mapping.class_name.is_none() => mapping.class_name = Some(idx),
            Some(Field::Name) if mapping.name.is_none() => mapping.name = Some(idx),
            Some(Field::StudentNo) if mapping.student_no.is_none() => mapping.student_no = Some(idx),
            Some(Field::Gender) if mapping.gender.is_none() => mapping.gender = Some(idx),
            Some(Field::Group) if mapping.group_name.is_none() => mapping.group_name = Some(idx),
            _ => {}
        }
    }
    if mapping.name.is_none() {
        mapping.name = Some(1);
        if mapping.class_name.is_none() {
            mapping.class_name = Some(0);
        }
    }
    mapping
}

pub fn parse_rows(
    rows: &[Vec<String>],
    header_row: Option<usize>,
    mapping: &ColumnMapping,
    max: usize,
) -> (Vec<ParsedStudent>, Vec<RowError>) {
    let start = header_row.map(|i| i + 1).unwrap_or(0);
    let mut out = Vec::new();
    let mut errors = Vec::new();
    let mut seen_no = std::collections::HashSet::<String>::new();
    let mut seen_class_rows = 0usize;

    for (offset, row) in rows.iter().enumerate().skip(start) {
        if row.iter().all(|c| clean_cell(c).is_empty()) {
            continue;
        }
        if seen_class_rows >= max {
            errors.push(RowError {
                row: offset + 1,
                message: format!("超过 {max} 行，已截断"),
            });
            break;
        }
        let get = |idx: Option<usize>| -> Option<String> {
            idx.and_then(|i| row.get(i))
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
        };
        let Some(name) = get(mapping.name).and_then(|s| normalize_name(&s)) else {
            continue;
        };
        let class_name = get(mapping.class_name).map(|s| normalize_class_name(&s)).filter(|s| !s.is_empty());
        let student_no = get(mapping.student_no).and_then(|s| normalize_student_no(&s));
        if let Some(ref no) = student_no {
            if !seen_no.insert(no.clone()) {
                errors.push(RowError {
                    row: offset + 1,
                    message: format!("学号 {no} 在文件内重复"),
                });
                continue;
            }
        }
        seen_class_rows += 1;
        out.push(ParsedStudent {
            class_name,
            student_no,
            name,
            gender: get(mapping.gender),
            group_name: get(mapping.group_name),
        });
    }
    (out, errors)
}

pub fn build_rows_preview(rows: &[Vec<String>], header_row: Option<usize>) -> Vec<Vec<String>> {
    let start = header_row.map(|i| i + 1).unwrap_or(0);
    rows.iter()
        .skip(start)
        .filter(|r| r.iter().any(|c| !clean_cell(c).is_empty()))
        .take(12)
        .cloned()
        .collect()
}

pub fn header_for(header_row: Option<usize>, rows: &[Vec<String>]) -> Vec<String> {
    match header_row {
        Some(i) => rows.get(i).cloned().unwrap_or_default(),
        None => vec!["班级".to_string(), "姓名".to_string()],
    }
}

pub fn group_by_class(
    students: &[ParsedStudent],
    fallback: Option<&str>,
) -> AppResult<Vec<(String, Vec<ParsedStudent>)>> {
    use std::collections::BTreeMap;
    let mut groups: BTreeMap<String, Vec<ParsedStudent>> = BTreeMap::new();
    for s in students {
        let name = s
            .class_name
            .clone()
            .or_else(|| fallback.map(normalize_class_name))
            .filter(|v| !v.is_empty())
            .unwrap_or_else(|| "未分班".to_string());
        groups.entry(name).or_default().push(s.clone());
    }
    Ok(groups.into_iter().collect())
}
