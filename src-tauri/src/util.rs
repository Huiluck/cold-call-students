pub fn has_cjk(s: &str) -> bool {
    s.chars().any(|c| ('\u{4e00}'..='\u{9fff}').contains(&c))
}

pub fn clean_cell(s: &str) -> String {
    s.replace('\u{feff}', "")
        .replace('\u{200b}', "")
        .trim()
        .to_string()
}

pub fn normalize_name(raw: &str) -> Option<String> {
    let cleaned = clean_cell(raw);
    if cleaned.is_empty() {
        return None;
    }
    let name = if has_cjk(&cleaned) {
        cleaned.chars().filter(|c| !c.is_whitespace()).collect::<String>()
    } else {
        cleaned.split_whitespace().collect::<Vec<_>>().join(" ")
    };
    if name.is_empty() || name.chars().count() > 40 {
        return None;
    }
    Some(name)
}

pub fn normalize_class_name(raw: &str) -> String {
    clean_cell(raw)
        .chars()
        .filter(|c| !c.is_whitespace())
        .map(|c| match c {
            '（' => '(',
            '）' => ')',
            other => other,
        })
        .collect::<String>()
}

pub fn normalize_student_no(raw: &str) -> Option<String> {
    let mut s = clean_cell(raw);
    if s.is_empty() {
        return None;
    }
    s = s.replace('\u{3000}', " ");
    let s = s.trim().to_string();
    if s.is_empty() {
        return None;
    }
    if let Some(stripped) = s.strip_suffix(".0") {
        if stripped.chars().all(|c| c.is_ascii_digit()) {
            return Some(stripped.to_string());
        }
    }
    if s.contains('E') || s.contains('e') {
        if let Ok(v) = s.parse::<f64>() {
            if v.fract() == 0.0 && v.abs() < 1e15 {
                return Some(format!("{v:.0}"));
            }
        }
    }
    Some(s)
}

pub fn sanitize_file_stem(name: &str) -> String {
    let mut out = String::new();
    for c in name.chars() {
        if matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') || c.is_control() {
            out.push('_');
        } else {
            out.push(c);
        }
    }
    let out = out.trim().trim_end_matches('.').trim().to_string();
    let out = if out.is_empty() { "班级".to_string() } else { out };
    let upper = out.to_uppercase();
    let reserved = ["CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "LPT1", "LPT2"];
    if reserved.contains(&upper.as_str()) {
        format!("_{out}")
    } else {
        out.chars().take(60).collect()
    }
}

pub fn short_id() -> String {
    uuid::Uuid::new_v4().to_string().chars().take(8).collect()
}
