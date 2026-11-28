use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ClassSummary {
    pub id: String,
    pub name: String,
    pub file_path: String,
    pub student_count: i64,
    pub active_count: i64,
    pub updated_at: String,
    pub last_opened_at: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ClassProblem {
    pub file_path: String,
    pub message: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ClassList {
    pub classes: Vec<ClassSummary>,
    pub problems: Vec<ClassProblem>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Student {
    pub id: i64,
    pub student_no: Option<String>,
    pub name: String,
    pub gender: Option<String>,
    pub group_name: Option<String>,
    pub active: bool,
    pub created_at: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct NewStudent {
    pub student_no: Option<String>,
    pub name: String,
    pub gender: Option<String>,
    pub group_name: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct DeleteResult {
    pub archived: bool,
    pub forced: bool,
    pub picks: i64,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Session {
    pub id: i64,
    pub mode: String,
    pub started_at: String,
    pub ended_at: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct OpenSession {
    pub session: Session,
    pub picked_student_ids: Vec<i64>,
    pub pick_count: i64,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Pick {
    pub id: i64,
    pub session_id: i64,
    pub student_id: i64,
    pub draw_id: String,
    pub seq: i64,
    pub picked_at: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct SessionSummary {
    pub total_picks: i64,
    pub unique_students: i64,
    pub started_at: String,
    pub ended_at: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ClassDetail {
    pub summary: ClassSummary,
    pub students: Vec<Student>,
    pub open_session: Option<OpenSession>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct ColumnMapping {
    pub class_name: Option<usize>,
    pub name: Option<usize>,
    pub student_no: Option<usize>,
    pub gender: Option<usize>,
    pub group_name: Option<usize>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ParsedStudent {
    pub class_name: Option<String>,
    pub student_no: Option<String>,
    pub name: String,
    pub gender: Option<String>,
    pub group_name: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RowError {
    pub row: usize,
    pub message: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ClassCount {
    pub name: String,
    pub count: usize,
    pub existing: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ImportPreview {
    pub file_name: String,
    pub sheets: Vec<String>,
    pub sheet: String,
    pub header_row: Option<usize>,
    pub header: Vec<String>,
    pub rows: Vec<Vec<String>>,
    pub total_rows: usize,
    pub mapping: ColumnMapping,
    pub warnings: Vec<String>,
    pub errors: Vec<RowError>,
    pub class_column_present: bool,
    pub classes: Vec<ClassCount>,
    pub fallback_required: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ImportClassResult {
    pub class_id: String,
    pub class_name: String,
    pub file_path: String,
    pub created: bool,
    pub added: usize,
    pub updated: usize,
    pub archived: usize,
    pub skipped: usize,
    pub snapshot_file: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ImportReport {
    pub total_rows: usize,
    pub classes: Vec<ImportClassResult>,
    pub errors: Vec<RowError>,
    pub warnings: Vec<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ImportRecord {
    pub id: i64,
    pub imported_at: String,
    pub source_name: String,
    pub rows_in: i64,
    pub added: i64,
    pub updated: i64,
    pub archived: i64,
    pub skipped: i64,
    pub snapshot_file: Option<String>,
    pub can_restore: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct StudentPickStat {
    pub student_id: i64,
    pub student_no: Option<String>,
    pub name: String,
    pub picks: i64,
    pub last_picked_at: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct SessionRow {
    pub id: i64,
    pub started_at: String,
    pub ended_at: Option<String>,
    pub picks: i64,
    pub unique_students: i64,
}
