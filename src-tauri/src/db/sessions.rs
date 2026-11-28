use crate::error::{AppError, AppResult};
use crate::models::{OpenSession, Pick, Session, SessionSummary};
use rusqlite::{params, Connection, OptionalExtension};

fn session_from_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<Session> {
    Ok(Session {
        id: r.get(0)?,
        mode: r.get(1)?,
        started_at: r.get(2)?,
        ended_at: r.get(3)?,
    })
}

pub fn open_session(conn: &Connection) -> AppResult<Option<OpenSession>> {
    let session = conn
        .query_row(
            "SELECT id, mode, started_at, ended_at FROM sessions
             WHERE ended_at IS NULL ORDER BY id DESC LIMIT 1",
            [],
            session_from_row,
        )
        .optional()?;
    let Some(session) = session else { return Ok(None) };
    let mut stmt = conn.prepare("SELECT DISTINCT student_id FROM picks WHERE session_id=?1")?;
    let ids = stmt
        .query_map([session.id], |r| r.get::<_, i64>(0))?
        .collect::<Result<Vec<_>, _>>()?;
    let count = conn.query_row(
        "SELECT COUNT(*) FROM picks WHERE session_id=?1",
        [session.id],
        |r| r.get(0),
    )?;
    Ok(Some(OpenSession {
        session,
        picked_student_ids: ids,
        pick_count: count,
    }))
}

pub fn ensure_session(conn: &Connection, mode: &str) -> AppResult<Session> {
    if let Some(open) = open_session(conn)? {
        return Ok(open.session);
    }
    let mode = match mode {
        "random" | "no-repeat" => mode,
        _ => "no-repeat",
    };
    conn.execute(
        "INSERT INTO sessions(mode, started_at) VALUES(?1, datetime('now','localtime'))",
        [mode],
    )?;
    let id = conn.last_insert_rowid();
    conn.query_row(
        "SELECT id, mode, started_at, ended_at FROM sessions WHERE id=?1",
        [id],
        session_from_row,
    )
    .map_err(Into::into)
}

pub fn record_pick(conn: &Connection, session_id: i64, student_id: i64, draw_id: &str) -> AppResult<Pick> {
    if let Some(existing) = find_by_draw_id(conn, draw_id)? {
        return Ok(existing);
    }
    let ended: Option<String> = conn
        .query_row("SELECT ended_at FROM sessions WHERE id=?1", [session_id], |r| r.get(0))
        .optional()?
        .ok_or_else(|| AppError::new("SESSION", "本轮不存在"))?;
    if ended.is_some() {
        return Err(AppError::new("SESSION", "本轮已经结束"));
    }
    let active: i64 = conn
        .query_row("SELECT active FROM students WHERE id=?1", [student_id], |r| r.get(0))
        .optional()?
        .ok_or_else(|| AppError::new("STUDENT", "学生不存在"))?;
    if active == 0 {
        return Err(AppError::new("STUDENT", "该学生已不在名单中"));
    }
    let seq: i64 = conn.query_row(
        "SELECT COALESCE(MAX(seq),0)+1 FROM picks WHERE session_id=?1",
        [session_id],
        |r| r.get(0),
    )?;
    conn.execute(
        "INSERT INTO picks(session_id, student_id, draw_id, seq, picked_at)
         VALUES(?1, ?2, ?3, ?4, datetime('now','localtime'))",
        params![session_id, student_id, draw_id, seq],
    )?;
    let id = conn.last_insert_rowid();
    find_by_id(conn, id)?.ok_or_else(|| AppError::new("DB", "写入抽中记录失败"))
}

fn find_by_id(conn: &Connection, id: i64) -> AppResult<Option<Pick>> {
    let p = conn
        .query_row(
            "SELECT id, session_id, student_id, draw_id, seq, picked_at FROM picks WHERE id=?1",
            [id],
            pick_from_row,
        )
        .optional()?;
    Ok(p)
}

fn find_by_draw_id(conn: &Connection, draw_id: &str) -> AppResult<Option<Pick>> {
    let p = conn
        .query_row(
            "SELECT id, session_id, student_id, draw_id, seq, picked_at FROM picks WHERE draw_id=?1",
            [draw_id],
            pick_from_row,
        )
        .optional()?;
    Ok(p)
}

fn pick_from_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<Pick> {
    Ok(Pick {
        id: r.get(0)?,
        session_id: r.get(1)?,
        student_id: r.get(2)?,
        draw_id: r.get(3)?,
        seq: r.get(4)?,
        picked_at: r.get(5)?,
    })
}

pub fn undo_last_pick(conn: &Connection, session_id: i64) -> AppResult<Option<Pick>> {
    let last = conn
        .query_row(
            "SELECT id, session_id, student_id, draw_id, seq, picked_at FROM picks
             WHERE session_id=?1 ORDER BY seq DESC LIMIT 1",
            [session_id],
            pick_from_row,
        )
        .optional()?;
    if let Some(ref p) = last {
        conn.execute("DELETE FROM picks WHERE id=?1", [p.id])?;
    }
    Ok(last)
}

pub fn end_session(conn: &Connection, session_id: i64) -> AppResult<SessionSummary> {
    conn.execute(
        "UPDATE sessions SET ended_at=datetime('now','localtime') WHERE id=?1 AND ended_at IS NULL",
        [session_id],
    )?;
    let (started_at, ended_at): (String, String) = conn.query_row(
        "SELECT started_at, COALESCE(ended_at, datetime('now','localtime')) FROM sessions WHERE id=?1",
        [session_id],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )?;
    let total: i64 = conn.query_row("SELECT COUNT(*) FROM picks WHERE session_id=?1", [session_id], |r| r.get(0))?;
    let unique: i64 = conn.query_row(
        "SELECT COUNT(DISTINCT student_id) FROM picks WHERE session_id=?1",
        [session_id],
        |r| r.get(0),
    )?;
    Ok(SessionSummary {
        total_picks: total,
        unique_students: unique,
        started_at,
        ended_at,
    })
}

pub fn list_sessions(conn: &Connection, limit: i64) -> AppResult<Vec<crate::models::SessionRow>> {
    let mut stmt = conn.prepare(
        "SELECT s.id, s.started_at, s.ended_at,
                (SELECT COUNT(*) FROM picks p WHERE p.session_id=s.id),
                (SELECT COUNT(DISTINCT student_id) FROM picks p WHERE p.session_id=s.id)
         FROM sessions s ORDER BY s.id DESC LIMIT ?1",
    )?;
    let rows = stmt.query_map([limit], |r| {
        Ok(crate::models::SessionRow {
            id: r.get(0)?,
            started_at: r.get(1)?,
            ended_at: r.get(2)?,
            picks: r.get(3)?,
            unique_students: r.get(4)?,
        })
    })?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

pub fn student_stats(conn: &Connection) -> AppResult<Vec<crate::models::StudentPickStat>> {
    let mut stmt = conn.prepare(
        "SELECT s.id, s.student_no, s.name, COUNT(p.id), MAX(p.picked_at)
         FROM students s LEFT JOIN picks p ON p.student_id=s.id
         WHERE s.active=1
         GROUP BY s.id
         ORDER BY COUNT(p.id) ASC, s.name",
    )?;
    let rows = stmt.query_map([], |r| {
        Ok(crate::models::StudentPickStat {
            student_id: r.get(0)?,
            student_no: r.get(1)?,
            name: r.get(2)?,
            picks: r.get(3)?,
            last_picked_at: r.get(4)?,
        })
    })?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}


