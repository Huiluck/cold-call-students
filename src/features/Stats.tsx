import { useEffect, useState } from "react";
import { Download, History, BarChart3, RefreshCw, Undo2, FileSpreadsheet } from "lucide-react";
import { Modal } from "../components/Modal";
import { api } from "../lib/api";
import type { ClassDetail, ImportRecord, SessionRow, StudentPickStat } from "../lib/types";

export function Stats({
  detail,
  onToast,
  onRestored,
}: {
  detail: ClassDetail;
  onToast: (msg: string) => void;
  onRestored: (next: ClassDetail) => void;
}) {
  const [stats, setStats] = useState<StudentPickStat[]>([]);
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [imports, setImports] = useState<ImportRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [restoring, setRestoring] = useState<ImportRecord | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [s, h, i] = await Promise.all([
        api.getStats(detail.summary.id),
        api.listSessions(detail.summary.id, 30),
        api.listImports(detail.summary.id, 20),
      ]);
      setStats(s);
      setSessions(h);
      setImports(i);
    } catch (e) {
      onToast(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); /* eslint-disable-next-line */ }, [detail.summary.id]);

  const exportNow = async () => {
    setBusy(true);
    try {
      const path = await api.exportStats(detail.summary.id);
      onToast(`已导出：${path}`);
    } catch (e) {
      onToast(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const doRestore = async () => {
    if (!restoring) return;
    setBusy(true);
    try {
      const next = await api.restoreImport(detail.summary.id, restoring.id);
      setRestoring(null);
      onRestored(next);
      await load();
      onToast("已回滚到这次导入之前");
    } catch (e) {
      onToast(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const total = stats.reduce((a, s) => a + s.picks, 0);
  const activeCount = detail.students.filter((s) => s.active).length;

  return (
    <div className="page stats-page">
      <div className="page-head">
        <div>
          <h2>记录</h2>
          <p>被点次数与最近抽中 · 不记录出勤、不评价回答</p>
        </div>
        <div className="page-actions">
          <button className="btn btn-ghost" onClick={load} disabled={loading || busy}>
            <RefreshCw size={18} /> 刷新
          </button>
          <button className="btn btn-primary" onClick={exportNow} disabled={busy}>
            <Download size={19} /> 导出 Excel
          </button>
        </div>
      </div>

      <div className="stat-cards">
        <div className="stat-card">
          <span>名单人数</span><strong>{activeCount}</strong>
        </div>
        <div className="stat-card">
          <span>历史抽中</span><strong>{total}</strong>
        </div>
        <div className="stat-card">
          <span>从未被点</span><strong>{stats.filter((s) => s.picks === 0).length}</strong>
        </div>
        <div className="stat-card">
          <span>进行轮次</span><strong>{sessions.filter((s) => !s.endedAt).length}</strong>
        </div>
      </div>

      <div className="stats-grid">
        <section className="panel">
          <div className="panel-head"><BarChart3 size={18} /><h3>每人被点次数</h3><span>少的在前</span></div>
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>姓名</th><th style={{ width: 90 }}>次数</th><th style={{ width: 160 }}>最近被点</th></tr></thead>
              <tbody>
                {stats.map((s) => (
                  <tr key={s.studentId} className={s.picks === 0 ? "zero-row" : ""}>
                    <td className="name-cell">{s.name}{s.picks === 0 && <span className="tag">未点</span>}</td>
                    <td className="mono">{s.picks}</td>
                    <td className="muted">{s.lastPickedAt?.slice(0, 16) || "—"}</td>
                  </tr>
                ))}
                {stats.length === 0 && <tr><td colSpan={3} className="table-empty">还没有学生</td></tr>}
              </tbody>
            </table>
          </div>
        </section>

        <section className="panel">
          <div className="panel-head"><History size={18} /><h3>历史轮次</h3><span>最近 30 轮</span></div>
          <div className="session-list">
            {sessions.map((s) => (
              <div key={s.id} className="session-row">
                <div>
                  <strong>{s.startedAt.slice(0, 16)}</strong>
                  <span>{s.endedAt ? `结束于 ${s.endedAt.slice(11, 16)}` : "进行中"}</span>
                </div>
                <div className="session-nums">
                  <span>{s.picks} 次</span>
                  <span>{s.uniqueStudents} 人</span>
                </div>
              </div>
            ))}
            {sessions.length === 0 && <div className="table-empty">还没有点名记录</div>}
          </div>
        </section>
      </div>

      <section className="panel import-history">
        <div className="panel-head">
          <FileSpreadsheet size={18} />
          <h3>导入历史</h3>
          <span>每次覆盖导入前都会留快照，可回滚</span>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th style={{ width: 160 }}>时间</th>
                <th>来源文件</th>
                <th style={{ width: 80 }}>行数</th>
                <th style={{ width: 80 }}>新增</th>
                <th style={{ width: 80 }}>更新</th>
                <th style={{ width: 80 }}>归档</th>
                <th style={{ width: 110 }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {imports.map((r) => (
                <tr key={r.id}>
                  <td className="mono">{r.importedAt.slice(0, 16)}</td>
                  <td>{r.sourceName}</td>
                  <td className="mono">{r.rowsIn}</td>
                  <td className="mono">{r.added}</td>
                  <td className="mono">{r.updated}</td>
                  <td className="mono">{r.archived}</td>
                  <td>
                    <button
                      className="text-btn"
                      onClick={() => setRestoring(r)}
                      disabled={!r.canRestore}
                      title={r.canRestore ? "用这次导入前的快照覆盖当前班级" : "首次导入没有快照"}
                    >
                      <Undo2 size={16} /> 回滚
                    </button>
                  </td>
                </tr>
              ))}
              {imports.length === 0 && (
                <tr><td colSpan={7} className="table-empty">还没有导入记录</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <Modal
        open={restoring !== null}
        onClose={() => setRestoring(null)}
        title="回滚到这次导入之前？"
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setRestoring(null)} disabled={busy}>取消</button>
            <button className="btn btn-danger" onClick={doRestore} disabled={busy}>
              {busy ? "回滚中…" : "确认回滚"}
            </button>
          </>
        }
      >
        <p>
          将用 {restoring?.importedAt.slice(0, 16)} 导入「{restoring?.sourceName}」之前的快照覆盖当前班级数据库。
        </p>
        <p className="danger-text">
          这次导入之后新增/修改的名单和抽中记录都会被移除，历史轮次也会回到快照时的状态。
        </p>
        <p className="hint">回滚前会自动再做一份当前状态的快照，留在数据文件夹里。只撤销个别学生请到「名单」操作。</p>
      </Modal>
    </div>
  );
}
