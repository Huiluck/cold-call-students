use crate::error::{AppError, AppResult};
use calamine::{open_workbook_auto, Data, Reader};
use std::path::Path;

#[derive(Clone, Debug)]
pub struct SheetGrid {
    pub name: String,
    pub rows: Vec<Vec<String>>,
}

const MAX_READ_ROWS: usize = 3000;

fn cell_to_string(cell: &Data) -> String {
    match cell {
        Data::Empty => String::new(),
        Data::String(s) => s.clone(),
        Data::Float(f) => {
            if f.fract() == 0.0 && f.abs() < 1e15 {
                format!("{f:.0}")
            } else {
                f.to_string()
            }
        }
        Data::Int(i) => i.to_string(),
        Data::Bool(b) => b.to_string(),
        Data::DateTime(dt) => dt.to_string(),
        Data::DateTimeIso(s) => s.clone(),
        Data::DurationIso(s) => s.clone(),
        Data::Error(e) => format!("{e:?}"),
    }
}

pub fn read_bytes(file_name: &str, bytes: &[u8]) -> AppResult<Vec<SheetGrid>> {
    if bytes.is_empty() {
        return Err(AppError::new("EMPTY", "文件是空的"));
    }
    if bytes.len() > 20 * 1024 * 1024 {
        return Err(AppError::new("TOO_LARGE", "文件超过 20 MB"));
    }
    let ext = Path::new(file_name)
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    match ext.as_str() {
        "csv" | "txt" => read_csv(bytes),
        "xlsx" | "xls" | "ods" => read_excel(file_name, bytes, &ext),
        _ => Err(AppError::new("TYPE", "请选择 .xlsx / .xls / .csv 名单")),
    }
}

fn decode_text(bytes: &[u8]) -> String {
    if let Ok(s) = std::str::from_utf8(bytes) {
        return s.trim_start_matches('\u{feff}').to_string();
    }
    let (decoded, _, _) = encoding_rs::GB18030.decode(bytes);
    decoded.to_string()
}

fn detect_delimiter(text: &str) -> u8 {
    let first = text.lines().find(|l| !l.trim().is_empty()).unwrap_or("");
    let comma = first.matches(',').count();
    let tab = first.matches('\t').count();
    let semi = first.matches(';').count();
    if tab >= comma && tab >= semi && tab > 0 {
        b'\t'
    } else if semi > comma {
        b';'
    } else {
        b','
    }
}

fn read_csv(bytes: &[u8]) -> AppResult<Vec<SheetGrid>> {
    let text = decode_text(bytes);
    let delimiter = detect_delimiter(&text);
    let mut reader = csv::ReaderBuilder::new()
        .has_headers(false)
        .flexible(true)
        .delimiter(delimiter)
        .from_reader(text.as_bytes());
    let mut rows = Vec::new();
    for rec in reader.records().take(MAX_READ_ROWS) {
        let rec = rec.map_err(|e| AppError::new("CSV", format!("CSV 解析失败：{e}")))?;
        rows.push(rec.iter().map(|s| s.trim().to_string()).collect());
    }
    Ok(vec![SheetGrid {
        name: "Sheet1".to_string(),
        rows,
    }])
}

fn read_excel(file_name: &str, bytes: &[u8], ext: &str) -> AppResult<Vec<SheetGrid>> {
    let tmp = std::env::temp_dir().join(format!(
        "callname-{}.{}",
        crate::util::short_id(),
        ext
    ));
    std::fs::write(&tmp, bytes)?;
    let result = (|| -> AppResult<Vec<SheetGrid>> {
        let mut workbook = open_workbook_auto(&tmp)
            .map_err(|e| AppError::new("EXCEL", format!("无法打开 {file_name}：{e}")))?;
        let names = workbook.sheet_names().to_owned();
        let mut sheets = Vec::new();
        for name in names {
            let range = match workbook.worksheet_range(&name) {
                Ok(r) => r,
                Err(_) => continue,
            };
            let mut rows = Vec::new();
            for row in range.rows().take(MAX_READ_ROWS) {
                if row.iter().all(|c| matches!(c, Data::Empty)) {
                    rows.push(Vec::new());
                    continue;
                }
                rows.push(row.iter().map(cell_to_string).collect());
            }
            sheets.push(SheetGrid { name, rows });
        }
        if sheets.is_empty() {
            return Err(AppError::new("EXCEL", "这个工作簿没有可读的工作表"));
        }
        Ok(sheets)
    })();
    let _ = std::fs::remove_file(&tmp);
    result
}
