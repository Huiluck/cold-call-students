use crate::error::{AppError, AppResult};
use std::path::PathBuf;

#[derive(Clone, Debug)]
pub struct AppPaths {
    pub root: PathBuf,
    pub classes_dir: PathBuf,
    pub backups_dir: PathBuf,
}

impl AppPaths {
    pub fn resolve() -> AppResult<Self> {
        let exe_dir = std::env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(|p| p.to_path_buf()));

        if let Some(dir) = &exe_dir {
            if dir.join("portable.txt").exists() {
                return Ok(Self::at(dir.join("CallNameData")));
            }
        }

        let root = std::env::var_os("LOCALAPPDATA")
            .map(PathBuf::from)
            .map(|p| p.join("CallName"))
            .or_else(|| exe_dir.map(|p| p.join("CallNameData")))
            .ok_or_else(|| AppError::new("PATHS", "无法确定数据目录"))?;
        Ok(Self::at(root))
    }

    pub fn at(root: PathBuf) -> Self {
        Self {
            classes_dir: root.join("classes"),
            backups_dir: root.join("backups"),
            root,
        }
    }

    pub fn ensure(&self) -> AppResult<()> {
        std::fs::create_dir_all(&self.classes_dir)?;
        std::fs::create_dir_all(&self.backups_dir)?;
        Ok(())
    }

}
