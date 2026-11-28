mod class_store;
mod commands;
mod db;
mod error;
mod export;
mod importer;
mod models;
mod paths;
mod util;

use class_store::ClassStore;
use commands::AppState;
use paths::AppPaths;
use tauri::Manager;

pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let paths = AppPaths::resolve()?;
            paths.ensure()?;
            let store = ClassStore::new(paths);
            // One snapshot per class per day; failures must never block startup.
            let _ = store.backup_due(24);
            app.manage(AppState { store });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::list_classes,
            commands::create_class,
            commands::rename_class,
            commands::delete_class,
            commands::open_class,
            commands::create_student,
            commands::update_student,
            commands::delete_student,
            commands::restore_student,
            commands::inspect_roster,
            commands::import_workbook,
            commands::list_imports,
            commands::restore_import,
            commands::ensure_session,
            commands::record_pick,
            commands::undo_last_pick,
            commands::end_session,
            commands::get_stats,
            commands::list_sessions,
            commands::export_stats,
            commands::backup_now,
            commands::open_data_folder,
        ])
        .run(tauri::generate_context!())
        .expect("error while running CallName");
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::ColumnMapping;

    fn store() -> (ClassStore, tempfile::TempDir) {
        let dir = tempfile::tempdir().unwrap();
        let paths = AppPaths::at(dir.path().join("CallName"));
        paths.ensure().unwrap();
        (ClassStore::new(paths), dir)
    }

    #[test]
    fn imports_basic_two_column_sheet_and_splits_classes() {
        let (store, _dir) = store();
        let csv = "25级电商1班,刘紫涵\n25级电商1班,康紫涵\n25级会计班,史梦佳\n";
        let mapping = ColumnMapping {
            class_name: Some(0),
            name: Some(1),
            ..Default::default()
        };
        let report = importer::apply::import_workbook(
            &store,
            "roster.csv",
            csv.as_bytes(),
            None,
            None,
            &mapping,
            None,
            false,
        )
        .unwrap();
        assert_eq!(report.classes.len(), 2);
        assert_eq!(report.total_rows, 3);
        let list = store.list().unwrap();
        assert_eq!(list.classes.len(), 2);
        let ecommerce = list.classes.iter().find(|c| c.name == "25级电商1班").unwrap();
        assert_eq!(ecommerce.active_count, 2);
        let opened = store.open_db(&ecommerce.id).unwrap();
        assert_eq!(db::roster::list_students(&opened.1, false).unwrap().len(), 2);
    }

    #[test]
    fn imports_xlsx_with_headers_and_optional_columns() {
        let (store, dir) = store();
        let path = dir.path().join("advanced.xlsx");
        let mut wb = rust_xlsxwriter::Workbook::new();
        let ws = wb.add_worksheet();
        for (col, text) in ["班级", "姓名", "性别", "小组"].iter().enumerate() {
            ws.write_string(0, col as u16, *text).unwrap();
        }
        let rows = [
            ("25级电商1班", "刘紫涵", "女", "1组"),
            ("25级电商1班", "马乐", "男", "1组"),
            ("25级会计班", "史梦佳", "女", "2组"),
        ];
        for (r, (class, name, gender, group)) in rows.iter().enumerate() {
            let row = (r + 1) as u32;
            ws.write_string(row, 0, *class).unwrap();
            ws.write_string(row, 1, *name).unwrap();
            ws.write_string(row, 2, *gender).unwrap();
            ws.write_string(row, 3, *group).unwrap();
        }
        wb.save(&path).unwrap();
        let bytes = std::fs::read(&path).unwrap();
        let mapping = ColumnMapping {
            class_name: Some(0),
            name: Some(1),
            gender: Some(2),
            group_name: Some(3),
            ..Default::default()
        };
        let report = importer::apply::import_workbook(
            &store, "advanced.xlsx", &bytes, None, Some(0), &mapping, None, false,
        )
        .unwrap();
        assert_eq!(report.classes.len(), 2);
        let list = store.list().unwrap();
        let c = list.classes.iter().find(|c| c.name == "25级电商1班").unwrap();
        let (_p, conn) = store.open_db(&c.id).unwrap();
        let students = db::roster::list_students(&conn, false).unwrap();
        assert_eq!(students.len(), 2);
        assert_eq!(students.iter().find(|s| s.name == "马乐").unwrap().gender.as_deref(), Some("男"));
    }

    #[test]
    fn normalizes_wrapped_cells_from_excel() {
        assert_eq!(util::normalize_name("刘紫\n涵").as_deref(), Some("刘紫涵"));
        assert_eq!(util::normalize_class_name("25级\n电商1\n班"), "25级电商1班");
        assert_eq!(util::normalize_class_name("25级（电商1）班"), "25级(电商1)班");
    }

    #[test]
    fn class_roster_and_picks_work() {
        let (store, _dir) = store();
        let class = store.create("25级电商1班").unwrap();
        let (_path, conn) = store.open_db(&class.id).unwrap();
        let a = db::roster::create_student(
            &conn,
            &models::NewStudent {
                name: "刘紫涵".into(),
                ..Default::default()
            },
        )
        .unwrap();
        let b = db::roster::create_student(
            &conn,
            &models::NewStudent {
                name: "康紫涵".into(),
                ..Default::default()
            },
        )
        .unwrap();
        let session = db::sessions::ensure_session(&conn, "no-repeat").unwrap();
        db::sessions::record_pick(&conn, session.id, a.id, "draw-1").unwrap();
        db::sessions::record_pick(&conn, session.id, b.id, "draw-2").unwrap();
        assert_eq!(db::sessions::student_stats(&conn).unwrap().len(), 2);
        let undone = db::sessions::undo_last_pick(&conn, session.id).unwrap().unwrap();
        assert_eq!(undone.student_id, b.id);
        let deleted = db::roster::delete_student(&conn, a.id, true).unwrap();
        assert!(deleted.forced);
        assert_eq!(deleted.picks, 1);
    }

    #[test]
    fn direct_delete_archives_when_history_exists() {
        let (store, _dir) = store();
        let class = store.create("25级会计班").unwrap();
        let (_path, conn) = store.open_db(&class.id).unwrap();
        let s = db::roster::create_student(
            &conn,
            &models::NewStudent {
                name: "史梦佳".into(),
                ..Default::default()
            },
        )
        .unwrap();
        let session = db::sessions::ensure_session(&conn, "no-repeat").unwrap();
        db::sessions::record_pick(&conn, session.id, s.id, "d1").unwrap();
        let result = db::roster::delete_student(&conn, s.id, false).unwrap();
        assert!(result.archived);
        assert_eq!(db::roster::list_students(&conn, false).unwrap().len(), 0);
        assert_eq!(db::roster::list_students(&conn, true).unwrap().len(), 1);
    }

    fn import_csv(store: &ClassStore, name: &str, csv: &str) -> models::ImportReport {
        importer::apply::import_workbook(
            store,
            name,
            csv.as_bytes(),
            None,
            None,
            &ColumnMapping {
                class_name: Some(0),
                name: Some(1),
                ..Default::default()
            },
            None,
            false,
        )
        .unwrap()
    }

    #[test]
    fn reimport_is_idempotent_and_snapshots_are_listed() {
        let (store, _dir) = store();
        let csv = "25级电商1班,刘紫涵\n25级电商1班,康紫涵\n";
        let first = import_csv(&store, "roster.csv", csv);
        assert!(first.classes[0].created);
        assert!(first.classes[0].snapshot_file.is_none());

        let second = import_csv(&store, "roster.csv", csv);
        assert_eq!(second.classes[0].added, 0);
        assert_eq!(second.classes[0].updated, 0);
        assert_eq!(second.classes[0].archived, 0);
        assert!(second.classes[0].snapshot_file.is_some());

        let (_p, conn) = store.open_db(&second.classes[0].class_id).unwrap();
        let imports = db::imports::list_imports(&conn, 10).unwrap();
        assert_eq!(imports.len(), 2);
        assert!(imports[0].can_restore);
        assert!(!imports[1].can_restore);
    }

    #[test]
    fn restoring_an_import_snapshot_rolls_the_roster_back() {
        let (store, _dir) = store();
        let before = import_csv(&store, "a.csv", "25级电商1班,刘紫涵\n25级电商1班,康紫涵\n");
        let class_id = before.classes[0].class_id.clone();
        let after = import_csv(&store, "b.csv", "25级电商1班,刘紫涵\n25级电商1班,马乐\n");
        let snapshot = after.classes[0].snapshot_file.clone().unwrap();

        store
            .restore_snapshot(&class_id, std::path::Path::new(&snapshot))
            .unwrap();
        let (_p, conn) = store.open_db(&class_id).unwrap();
        let names = db::roster::list_students(&conn, false)
            .unwrap()
            .into_iter()
            .map(|s| s.name)
            .collect::<Vec<_>>();
        assert_eq!(names, vec!["刘紫涵", "康紫涵"]);
        // The restored database predates the second import: its log stops at 1.
        assert_eq!(db::imports::list_imports(&conn, 10).unwrap().len(), 1);
    }

    #[test]
    fn archived_student_can_be_restored() {
        let (store, _dir) = store();
        let class = store.create("25级电商1班").unwrap();
        let (_p, conn) = store.open_db(&class.id).unwrap();
        let s = db::roster::create_student(
            &conn,
            &models::NewStudent {
                name: "张康".into(),
                ..Default::default()
            },
        )
        .unwrap();
        let session = db::sessions::ensure_session(&conn, "no-repeat").unwrap();
        db::sessions::record_pick(&conn, session.id, s.id, "d1").unwrap();
        db::roster::delete_student(&conn, s.id, false).unwrap();
        let restored = db::roster::restore_student(&conn, s.id).unwrap();
        assert!(restored.active);
        assert_eq!(db::roster::list_students(&conn, false).unwrap().len(), 1);
        assert_eq!(db::sessions::student_stats(&conn).unwrap()[0].picks, 1);
    }

    #[test]
    fn rename_rejects_duplicates_and_keeps_the_class_id() {
        let (store, _dir) = store();
        let a = store.create("25级电商1班").unwrap();
        let _b = store.create("25级会计班").unwrap();
        assert!(store.rename(&a.id, "25级会计班").is_err());
        let renamed = store.rename(&a.id, "25级电商2班").unwrap();
        assert_eq!(renamed.id, a.id);
        assert_eq!(renamed.name, "25级电商2班");
        assert!(store.find_by_id(&a.id).is_ok());
        assert!(renamed.file_path.contains("25级电商2班"));
    }

    #[test]
    fn deleting_a_class_removes_the_file_and_keeps_a_backup() {
        let (store, _dir) = store();
        let class = store.create("25级电商1班").unwrap();
        let path = store.find_path_by_id(&class.id).unwrap();
        assert!(path.exists());
        store.delete(&class.id).unwrap();
        assert!(!path.exists());
        assert!(store.list().unwrap().classes.is_empty());
        let backups = std::fs::read_dir(&store.paths.backups_dir).unwrap().count();
        assert!(backups >= 1);
    }
}
