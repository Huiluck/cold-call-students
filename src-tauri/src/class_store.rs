use crate::db;
use crate::error::{AppError, AppResult};
use crate::models::{ClassList, ClassProblem, ClassSummary};
use crate::paths::AppPaths;
use rusqlite::Connection;
use std::path::Path;

#[derive(Clone)]
pub struct ClassStore {
    pub paths: AppPaths,
}

impl ClassStore {
    pub fn new(paths: AppPaths) -> Self {
        Self { paths }
    }

    pub fn list(&self) -> AppResult<ClassList> {
        let mut classes = Vec::new();
        let mut problems = Vec::new();
        let entries = match std::fs::read_dir(&self.paths.classes_dir) {
            Ok(v) => v,
            Err(_) => {
                return Ok(ClassList { classes, problems });
            }
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if path.extension().and_then(|e| e.to_str()) != Some("classdb") {
                continue;
            }
            match self.read_summary(&path) {
                Ok(summary) => classes.push(summary),
                Err(err) => problems.push(ClassProblem {
                    file_path: path.to_string_lossy().to_string(),
                    message: err.message,
                }),
            }
        }
        classes.sort_by(|a, b| {
            b.last_opened_at
                .cmp(&a.last_opened_at)
                .then_with(|| a.name.cmp(&b.name))
        });
        Ok(ClassList { classes, problems })
    }

    fn read_summary(&self, path: &Path) -> AppResult<ClassSummary> {
        let conn = Connection::open(path)?;
        let id = db::meta_get(&conn, "class_id")?
            .ok_or_else(|| AppError::new("CLASS", "缺少班级 ID"))?;
        let name = db::meta_get(&conn, "name")?.unwrap_or_else(|| "未命名班级".to_string());
        let updated_at = db::meta_get(&conn, "updated_at")?.unwrap_or_default();
        let last_opened_at = db::meta_get(&conn, "last_opened_at")?;
        let (total, active) = db::roster::counts(&conn)?;
        Ok(ClassSummary {
            id,
            name,
            file_path: path.to_string_lossy().to_string(),
            student_count: total,
            active_count: active,
            updated_at,
            last_opened_at,
        })
    }

    pub fn find_by_id(&self, id: &str) -> AppResult<ClassSummary> {
        let path = self.find_path_by_id(id)?;
        self.read_summary(&path)
    }

    pub fn find_path_by_id(&self, id: &str) -> AppResult<std::path::PathBuf> {
        let entries = std::fs::read_dir(&self.paths.classes_dir)?;
        for entry in entries.flatten() {
            let path = entry.path();
            if path.extension().and_then(|e| e.to_str()) != Some("classdb") {
                continue;
            }
            if let Ok(conn) = Connection::open(&path) {
                if let Ok(Some(cid)) = db::meta_get(&conn, "class_id") {
                    if cid == id {
                        return Ok(path);
                    }
                }
            }
        }
        Err(AppError::new("NOT_FOUND", "班级不存在"))
    }

    pub fn find_by_name(&self, name: &str) -> AppResult<Option<ClassSummary>> {
        let target = crate::util::normalize_class_name(name);
        if target.is_empty() {
            return Ok(None);
        }
        let list = self.list()?;
        Ok(list
            .classes
            .into_iter()
            .find(|c| crate::util::normalize_class_name(&c.name) == target))
    }

    pub fn create(&self, name: &str) -> AppResult<ClassSummary> {
        let name = crate::util::normalize_class_name(name);
        if name.is_empty() {
            return Err(AppError::new("NAME", "班级名称不能为空"));
        }
        if name.chars().count() > 30 {
            return Err(AppError::new("NAME", "班级名称不能超过 30 个字"));
        }
        if self.find_by_name(&name)?.is_some() {
            return Err(AppError::new("EXISTS", "已有同名班级"));
        }
        let id = uuid::Uuid::new_v4().to_string();
        let path = self.paths.classes_dir.join(format!(
            "{}-{}.classdb",
            crate::util::sanitize_file_stem(&name),
            crate::util::short_id()
        ));
        let conn = db::open(&path)?;
        db::meta_set(&conn, "class_id", &id)?;
        db::meta_set(&conn, "name", &name)?;
        db::meta_set(&conn, "created_at", &db::now())?;
        db::meta_set(&conn, "updated_at", &db::now())?;
        self.read_summary(&path)
    }

    pub fn ensure(&self, name: &str, existing: &mut std::collections::HashSet<String>) -> AppResult<(ClassSummary, bool)> {
        let name = crate::util::normalize_class_name(name);
        if let Some(c) = self.find_by_name(&name)? {
            existing.insert(crate::util::normalize_class_name(&c.name));
            return Ok((c, false));
        }
        let c = self.create(&name)?;
        existing.insert(crate::util::normalize_class_name(&c.name));
        Ok((c, true))
    }

    pub fn rename(&self, id: &str, new_name: &str) -> AppResult<ClassSummary> {
        let path = self.find_path_by_id(id)?;
        let name = crate::util::normalize_class_name(new_name);
        if name.is_empty() || name.chars().count() > 30 {
            return Err(AppError::new("NAME", "班级名称需为 1–30 个字"));
        }
        let target = crate::util::normalize_class_name(&name);
        let duplicated = self
            .list()?
            .classes
            .into_iter()
            .any(|c| c.id != id && crate::util::normalize_class_name(&c.name) == target);
        if duplicated {
            return Err(AppError::new("EXISTS", "已有同名班级"));
        }
        {
            let conn = db::open(&path)?;
            db::meta_set(&conn, "name", &name)?;
            db::meta_set(&conn, "updated_at", &db::now())?;
        }
        // Keep the file name in sync so the data folder stays readable. A locked
        // file (e.g. opened by another tool) must not fail the rename itself.
        let suffix = path
            .file_stem()
            .and_then(|s| s.to_str())
            .and_then(|s| s.rsplit_once('-').map(|(_, tail)| tail.to_string()))
            .filter(|s| s.len() == 8)
            .unwrap_or_else(crate::util::short_id);
        let new_path = path.with_file_name(format!(
            "{}-{}.classdb",
            crate::util::sanitize_file_stem(&name),
            suffix
        ));
        let in_use = new_path != path && !new_path.exists() && std::fs::rename(&path, &new_path).is_ok();
        let final_path = if in_use { new_path } else { path };
        self.read_summary(&final_path)
    }

    /// Snapshot then remove a class database. Backups are kept on purpose so a
    /// mistaken deletion can still be recovered from the data folder.
    pub fn delete(&self, id: &str) -> AppResult<()> {
        let path = self.find_path_by_id(id)?;
        {
            let conn = db::open(&path)?;
            self.backup(&conn, "delete")?;
        }
        let mut wal = path.clone().into_os_string();
        wal.push("-wal");
        let mut shm = path.clone().into_os_string();
        shm.push("-shm");
        let _ = std::fs::remove_file(std::path::PathBuf::from(wal));
        let _ = std::fs::remove_file(std::path::PathBuf::from(shm));
        std::fs::remove_file(&path)?;
        Ok(())
    }

    pub fn mark_opened(&self, id: &str) -> AppResult<()> {
        let path = self.find_path_by_id(id)?;
        let conn = db::open(&path)?;
        db::meta_set(&conn, "last_opened_at", &db::now())?;
        Ok(())
    }

    pub fn open_db(&self, id: &str) -> AppResult<(std::path::PathBuf, Connection)> {
        let path = self.find_path_by_id(id)?;
        let conn = db::open(&path)?;
        Ok((path, conn))
    }

    pub fn backup(&self, conn: &Connection, tag: &str) -> AppResult<std::path::PathBuf> {
        let key = db::meta_get(conn, "class_id")?
            .map(|id| id.chars().take(8).collect::<String>())
            .filter(|k| !k.is_empty())
            .unwrap_or_else(|| "unknown".to_string());
        let name = format!(
            "backup-{}-{}-{}.classdb",
            key,
            tag,
            db::now().replace([':', ' ', '-'], "").chars().take(14).collect::<String>()
        );
        let path = self.paths.backups_dir.join(name);
        if path.exists() {
            std::fs::remove_file(&path)?;
        }
        conn.execute("VACUUM INTO ?1", [path.to_string_lossy().to_string()])?;
        self.prune_backups(&key, 20)?;
        Ok(path)
    }

    /// Keep the newest snapshots *of this class only*; a shared backup folder
    /// must not let one class rotate away another class's safety net.
    fn prune_backups(&self, key: &str, keep: usize) -> AppResult<()> {
        let prefix = format!("backup-{key}-");
        let mut files: Vec<_> = std::fs::read_dir(&self.paths.backups_dir)?
            .flatten()
            .map(|e| e.path())
            .filter(|p| {
                p.extension().and_then(|e| e.to_str()) == Some("classdb")
                    && p.file_name()
                        .and_then(|n| n.to_str())
                        .map(|n| n.starts_with(&prefix))
                        .unwrap_or(false)
            })
            .collect();
        files.sort_by_key(|p| std::fs::metadata(p).and_then(|m| m.modified()).ok());
        while files.len() > keep {
            let oldest = files.remove(0);
            let _ = std::fs::remove_file(oldest);
        }
        Ok(())
    }

    /// Snapshot every class that has no backup newer than `hours`. Called once
    /// at startup so a teacher who only ever opens the app still gets a safety
    /// net before the next destructive import.
    pub fn backup_due(&self, hours: u64) -> AppResult<usize> {
        let cutoff = std::time::Duration::from_secs(hours.saturating_mul(3600));
        let mut made = 0;
        for class in self.list()?.classes {
            let key: String = class.id.chars().take(8).collect();
            let prefix = format!("backup-{key}-");
            let newest = std::fs::read_dir(&self.paths.backups_dir)?
                .flatten()
                .filter(|e| e.file_name().to_string_lossy().starts_with(&prefix))
                .filter_map(|e| e.metadata().and_then(|m| m.modified()).ok())
                .max();
            let due = match newest {
                Some(modified) => modified.elapsed().map(|d| d >= cutoff).unwrap_or(false),
                None => true,
            };
            if !due {
                continue;
            }
            if let Ok((_path, conn)) = self.open_db(&class.id) {
                if self.backup(&conn, "daily").is_ok() {
                    made += 1;
                }
            }
        }
        Ok(made)
    }

    /// Replace the class database with a snapshot from the backup folder.
    /// The snapshot path is validated so a stale import log can never point at
    /// an arbitrary file.
    pub fn restore_snapshot(&self, id: &str, snapshot: &Path) -> AppResult<()> {
        let db_path = self.find_path_by_id(id)?;
        if !snapshot.is_file() {
            return Err(AppError::new("NO_SNAPSHOT", "快照文件不存在"));
        }
        let backups = std::fs::canonicalize(&self.paths.backups_dir)?;
        let snap = std::fs::canonicalize(snapshot)?;
        if !snap.starts_with(&backups) {
            return Err(AppError::new("SNAPSHOT", "快照路径不在备份目录内"));
        }
        for suffix in ["-wal", "-shm"] {
            let mut side = db_path.clone().into_os_string();
            side.push(suffix);
            let _ = std::fs::remove_file(std::path::PathBuf::from(side));
        }
        let tmp = db_path.with_extension("restore.tmp");
        let _ = std::fs::remove_file(&tmp);
        std::fs::copy(&snap, &tmp)?;
        std::fs::rename(&tmp, &db_path)?;
        Ok(())
    }
}
