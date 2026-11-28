use crate::class_store::ClassStore;
use crate::db;
use crate::error::{AppError, AppResult};
use crate::models::*;
use tauri::State;

pub struct AppState {
    pub store: ClassStore,
}

impl AppState {
    fn store(&self) -> &ClassStore {
        &self.store
    }
}

#[tauri::command]
pub fn list_classes(state: State<'_, AppState>) -> AppResult<ClassList> {
    state.store().list()
}

#[tauri::command]
pub fn create_class(state: State<'_, AppState>, name: String) -> AppResult<ClassSummary> {
    state.store().create(&name)
}

#[tauri::command]
pub fn rename_class(state: State<'_, AppState>, id: String, name: String) -> AppResult<ClassSummary> {
    state.store().rename(&id, &name)
}

#[tauri::command]
pub fn delete_class(state: State<'_, AppState>, id: String) -> AppResult<()> {
    state.store().delete(&id)
}

fn load_detail(store: &ClassStore, id: &str) -> AppResult<ClassDetail> {
    store.mark_opened(id)?;
    let summary = store.find_by_id(id)?;
    let (_path, conn) = store.open_db(id)?;
    let students = db::roster::list_students(&conn, true)?;
    let open_session = db::sessions::open_session(&conn)?;
    Ok(ClassDetail {
        summary,
        students,
        open_session,
    })
}

#[tauri::command]
pub fn open_class(state: State<'_, AppState>, id: String) -> AppResult<ClassDetail> {
    load_detail(state.store(), &id)
}

#[tauri::command]
pub fn create_student(state: State<'_, AppState>, class_id: String, student: NewStudent) -> AppResult<Student> {
    let (_path, conn) = state.store().open_db(&class_id)?;
    db::roster::create_student(&conn, &student)
}

#[tauri::command]
pub fn update_student(
    state: State<'_, AppState>,
    class_id: String,
    id: i64,
    student: NewStudent,
) -> AppResult<Student> {
    let (_path, conn) = state.store().open_db(&class_id)?;
    db::roster::update_student(&conn, id, &student)
}

#[tauri::command]
pub fn delete_student(
    state: State<'_, AppState>,
    class_id: String,
    id: i64,
    force: bool,
) -> AppResult<DeleteResult> {
    let (_path, conn) = state.store().open_db(&class_id)?;
    db::roster::delete_student(&conn, id, force)
}

#[tauri::command]
pub fn restore_student(state: State<'_, AppState>, class_id: String, id: i64) -> AppResult<Student> {
    let (_path, conn) = state.store().open_db(&class_id)?;
    db::roster::restore_student(&conn, id)
}

#[tauri::command]
pub fn inspect_roster(
    state: State<'_, AppState>,
    file_name: String,
    bytes: Vec<u8>,
    sheet: Option<String>,
    fallback_class: Option<String>,
    mapping: Option<ColumnMapping>,
) -> AppResult<ImportPreview> {
    crate::importer::preview::preview_from_bytes(
        state.store(),
        &file_name,
        &bytes,
        sheet.as_deref(),
        fallback_class.as_deref(),
        mapping.as_ref(),
    )
}

#[tauri::command]
pub fn import_workbook(
    state: State<'_, AppState>,
    file_name: String,
    bytes: Vec<u8>,
    sheet: Option<String>,
    header_row: Option<usize>,
    mapping: ColumnMapping,
    fallback_class: Option<String>,
    clear_history: bool,
) -> AppResult<ImportReport> {
    crate::importer::apply::import_workbook(
        state.store(),
        &file_name,
        &bytes,
        sheet.as_deref(),
        header_row,
        &mapping,
        fallback_class.as_deref(),
        clear_history,
    )
}

#[tauri::command]
pub fn ensure_session(state: State<'_, AppState>, class_id: String, mode: String) -> AppResult<Session> {
    let (_path, conn) = state.store().open_db(&class_id)?;
    db::sessions::ensure_session(&conn, &mode)
}

#[tauri::command]
pub fn record_pick(
    state: State<'_, AppState>,
    class_id: String,
    session_id: i64,
    student_id: i64,
    draw_id: String,
) -> AppResult<Pick> {
    let (_path, conn) = state.store().open_db(&class_id)?;
    db::sessions::record_pick(&conn, session_id, student_id, &draw_id)
}

#[tauri::command]
pub fn undo_last_pick(
    state: State<'_, AppState>,
    class_id: String,
    session_id: i64,
) -> AppResult<Option<Pick>> {
    let (_path, conn) = state.store().open_db(&class_id)?;
    db::sessions::undo_last_pick(&conn, session_id)
}

#[tauri::command]
pub fn end_session(
    state: State<'_, AppState>,
    class_id: String,
    session_id: i64,
) -> AppResult<SessionSummary> {
    let (_path, conn) = state.store().open_db(&class_id)?;
    db::sessions::end_session(&conn, session_id)
}

#[tauri::command]
pub fn list_imports(
    state: State<'_, AppState>,
    class_id: String,
    limit: Option<i64>,
) -> AppResult<Vec<ImportRecord>> {
    let (_path, conn) = state.store().open_db(&class_id)?;
    db::imports::list_imports(&conn, limit.unwrap_or(20))
}

/// Roll a class database back to the snapshot taken right before an import.
#[tauri::command]
pub fn restore_import(
    state: State<'_, AppState>,
    class_id: String,
    import_id: i64,
) -> AppResult<ClassDetail> {
    let store = state.store();
    let (_db_path, conn) = store.open_db(&class_id)?;
    let snapshot = db::imports::snapshot_for(&conn, import_id)?;
    // Keep the current state too: rolling back is itself destructive.
    let _ = store.backup(&conn, "pre-restore");
    drop(conn);
    let snapshot = snapshot
        .filter(|s| !s.is_empty())
        .ok_or_else(|| AppError::new("NO_SNAPSHOT", "这次导入没有快照，无法回滚"))?;
    store.restore_snapshot(&class_id, std::path::Path::new(&snapshot))?;
    // The snapshot predates this import, so its `imports` table already stops
    // at the previous entry: no manual log cleanup is needed.
    load_detail(store, &class_id)
}

#[tauri::command]
pub fn get_stats(state: State<'_, AppState>, class_id: String) -> AppResult<Vec<StudentPickStat>> {
    let (_path, conn) = state.store().open_db(&class_id)?;
    db::sessions::student_stats(&conn)
}

#[tauri::command]
pub fn list_sessions(
    state: State<'_, AppState>,
    class_id: String,
    limit: Option<i64>,
) -> AppResult<Vec<SessionRow>> {
    let (_path, conn) = state.store().open_db(&class_id)?;
    db::sessions::list_sessions(&conn, limit.unwrap_or(50))
}

#[tauri::command]
pub fn export_stats(state: State<'_, AppState>, class_id: String) -> AppResult<String> {
    let summary = state.store().find_by_id(&class_id)?;
    let (_path, conn) = state.store().open_db(&class_id)?;
    let date = db::now().chars().take(10).collect::<String>().replace('-', "");
    let name = format!(
        "{}-点名记录-{}.xlsx",
        crate::util::sanitize_file_stem(&summary.name),
        date
    );
    let dest = crate::export::default_export_path(&name);
    let path = crate::export::export_stats(&conn, &dest)?;
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
pub fn backup_now(state: State<'_, AppState>, class_id: String) -> AppResult<String> {
    let (_path, conn) = state.store().open_db(&class_id)?;
    let path = state.store().backup(&conn, "manual")?;
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
pub fn open_data_folder(state: State<'_, AppState>) -> AppResult<()> {
    let dir = state.store().paths.root.clone();
    std::fs::create_dir_all(&dir)?;
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer")
            .arg(dir)
            .spawn()
            .map_err(|e| AppError::new("OPEN", format!("无法打开文件夹：{e}")))?;
    }
    Ok(())
}
