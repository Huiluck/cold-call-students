use crate::error::{AppError, AppResult};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct ReplaceOptions {
    pub clear_history: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct ReplaceReport {
    pub added: usize,
    pub updated: usize,
    pub archived: usize,
    pub unchanged: usize,
}

#[derive(Clone, Debug)]
pub struct ImportStudent {
    pub student_no: Option<String>,
    pub name: String,
    pub gender: Option<String>,
    pub group_name: Option<String>,
}

pub fn list_students(conn: &Connection, include_archived: bool) -> AppResult<Vec<crate::models::Student>> {
    let sql = if include_archived {
        "SELECT id, student_no, name, gender, group_name, active, created_at
         FROM students ORDER BY active DESC, (student_no IS NULL OR student_no=''), student_no, name"
    } else {
        "SELECT id, student_no, name, gender, group_name, active, created_at
         FROM students WHERE active = 1 ORDER BY (student_no IS NULL OR student_no=''), student_no, name"
    };
    let mut stmt = conn.prepare(sql)?;
    let rows = stmt.query_map([], |r| {
        Ok(crate::models::Student {
            id: r.get(0)?,
            student_no: r.get(1)?,
            name: r.get(2)?,
            gender: r.get(3)?,
            group_name: r.get(4)?,
            active: r.get::<_, i64>(5)? != 0,
            created_at: r.get(6)?,
        })
    })?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

pub fn counts(conn: &Connection) -> AppResult<(i64, i64)> {
    let total = conn.query_row("SELECT COUNT(*) FROM students", [], |r| r.get(0))?;
    let active = conn.query_row("SELECT COUNT(*) FROM students WHERE active=1", [], |r| r.get(0))?;
    Ok((total, active))
}

pub fn create_student(conn: &Connection, input: &crate::models::NewStudent) -> AppResult<crate::models::Student> {
    let name = crate::util::normalize_name(&input.name)
        .ok_or_else(|| AppError::new("NAME", "姓名不能为空"))?;
    let no = input.student_no.as_deref().map(str::trim).filter(|s| !s.is_empty());
    conn.execute(
        "INSERT INTO students(student_no, name, gender, group_name) VALUES(?1, ?2, ?3, ?4)",
        params![no, name, input.gender.as_deref(), input.group_name.as_deref()],
    )?;
    crate::db::touch(conn)?;
    let id = conn.last_insert_rowid();
    get_student(conn, id)
}

pub fn update_student(conn: &Connection, id: i64, input: &crate::models::NewStudent) -> AppResult<crate::models::Student> {
    let name = crate::util::normalize_name(&input.name)
        .ok_or_else(|| AppError::new("NAME", "姓名不能为空"))?;
    let no = input.student_no.as_deref().map(str::trim).filter(|s| !s.is_empty());
    conn.execute(
        "UPDATE students SET student_no=?1, name=?2, gender=?3, group_name=?4,
         updated_at=datetime('now','localtime') WHERE id=?5",
        params![no, name, input.gender.as_deref(), input.group_name.as_deref(), id],
    )?;
    crate::db::touch(conn)?;
    get_student(conn, id)
}

pub fn get_student(conn: &Connection, id: i64) -> AppResult<crate::models::Student> {
    conn.query_row(
        "SELECT id, student_no, name, gender, group_name, active, created_at FROM students WHERE id=?1",
        [id],
        |r| {
            Ok(crate::models::Student {
                id: r.get(0)?,
                student_no: r.get(1)?,
                name: r.get(2)?,
                gender: r.get(3)?,
                group_name: r.get(4)?,
                active: r.get::<_, i64>(5)? != 0,
                created_at: r.get(6)?,
            })
        },
    )
    .map_err(|_| AppError::new("NOT_FOUND", "学生不存在"))
}

pub fn delete_student(conn: &Connection, id: i64, force: bool) -> AppResult<crate::models::DeleteResult> {
    let picks: i64 = conn.query_row("SELECT COUNT(*) FROM picks WHERE student_id=?1", [id], |r| r.get(0))?;
    if force {
        conn.execute("DELETE FROM picks WHERE student_id=?1", [id])?;
        conn.execute("DELETE FROM students WHERE id=?1", [id])?;
        crate::db::touch(conn)?;
        return Ok(crate::models::DeleteResult { archived: false, forced: true, picks });
    }
    if picks > 0 {
        conn.execute(
            "UPDATE students SET active=0, archived_at=datetime('now','localtime') WHERE id=?1",
            [id],
        )?;
        crate::db::touch(conn)?;
        return Ok(crate::models::DeleteResult { archived: true, forced: false, picks });
    }
    conn.execute("DELETE FROM students WHERE id=?1", [id])?;
    crate::db::touch(conn)?;
    Ok(crate::models::DeleteResult { archived: false, forced: false, picks: 0 })
}

pub fn restore_student(conn: &Connection, id: i64) -> AppResult<crate::models::Student> {
    conn.execute(
        "UPDATE students SET active=1, archived_at=NULL, updated_at=datetime('now','localtime') WHERE id=?1",
        [id],
    )?;
    let student = get_student(conn, id)?;
    if !student.active {
        return Err(AppError::new("STUDENT", "恢复失败"));
    }
    crate::db::touch(conn)?;
    Ok(student)
}

pub fn replace_roster(conn: &mut Connection, students: &[ImportStudent], opts: &ReplaceOptions) -> AppResult<ReplaceReport> {
    let tx = conn.transaction()?;
    let mut report = ReplaceReport::default();

    let existing = {
        let mut stmt = tx.prepare(
            "SELECT id, student_no, name, active, gender, group_name FROM students ORDER BY active DESC, id",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok((
                r.get::<_, i64>(0)?,
                r.get::<_, Option<String>>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, i64>(3)? != 0,
                r.get::<_, Option<String>>(4)?,
                r.get::<_, Option<String>>(5)?,
            ))
        })?;
        rows.collect::<Result<Vec<_>, _>>()?
    };

    let mut used = std::collections::HashSet::<i64>::new();
    let mut by_no = std::collections::HashMap::<String, Vec<i64>>::new();
    let mut by_name = std::collections::HashMap::<String, Vec<i64>>::new();
    for (id, no, name, _active, _gender, _group) in &existing {
        if let Some(no) = no {
            if !no.is_empty() {
                by_no.entry(no.clone()).or_default().push(*id);
            }
        }
        by_name.entry(name.clone()).or_default().push(*id);
    }

    for s in students.iter() {
        let matched: Option<i64> = if let Some(no) = s.student_no.as_deref().filter(|v| !v.is_empty()) {
            by_no.get(no).and_then(|ids| ids.iter().copied().find(|id| !used.contains(id)))
        } else {
            by_name.get(&s.name).and_then(|ids| ids.iter().copied().find(|id| !used.contains(id)))
        };

        if let Some(id) = matched {
            used.insert(id);
            let old = existing.iter().find(|(eid, _, _, _, _, _)| *eid == id).unwrap();
            let changed = old.1.as_deref() != s.student_no.as_deref()
                || old.2 != s.name
                || old.4.as_deref() != s.gender.as_deref()
                || old.5.as_deref() != s.group_name.as_deref()
                || !old.3;
            tx.execute(
                "UPDATE students SET student_no=?1, name=?2, gender=?3, group_name=?4,
                 active=1, archived_at=NULL, updated_at=datetime('now','localtime') WHERE id=?5",
                params![s.student_no, s.name, s.gender, s.group_name, id],
            )?;
            if changed {
                report.updated += 1;
            } else {
                report.unchanged += 1;
            }
        } else {
            tx.execute(
                "INSERT INTO students(student_no, name, gender, group_name) VALUES(?1, ?2, ?3, ?4)",
                params![s.student_no, s.name, s.gender, s.group_name],
            )?;
            report.added += 1;
        }
    }

    // Archive existing active students that were not in the import.
    for (id, _no, _name, active, _gender, _group) in &existing {
        if *active && !used.contains(id) {
            tx.execute(
                "UPDATE students SET active=0, archived_at=datetime('now','localtime') WHERE id=?1",
                [id],
            )?;
            report.archived += 1;
        }
    }

    if opts.clear_history {
        tx.execute("DELETE FROM picks", [])?;
        tx.execute("DELETE FROM sessions", [])?;
    }

    tx.execute(
        "INSERT INTO meta(key,value) VALUES('updated_at', datetime('now','localtime'))
         ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        [],
    )?;
    tx.commit()?;
    Ok(report)
}

