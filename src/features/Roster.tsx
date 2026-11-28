import { useEffect, useMemo, useState } from "react";
import { Plus, Search, Upload, Pencil, Trash2, Users, MoreHorizontal, RotateCcw, Archive } from "lucide-react";
import { Modal } from "../components/Modal";
import { api } from "../lib/api";
import type { ClassDetail, Student } from "../lib/types";

export function Roster({
  detail,
  onChanged,
  onImport,
  onToast,
}: {
  detail: ClassDetail;
  onChanged: () => Promise<void>;
  onImport: () => void;
  onToast: (msg: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<Student | null>(null);
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState<Student | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [busy, setBusy] = useState(false);

  const students = detail.students;
  const activeCount = students.filter((s) => s.active).length;
  const archivedCount = students.length - activeCount;
  const hasNo = students.some((s) => Boolean(s.studentNo));
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const scoped = showArchived ? students : students.filter((s) => s.active);
    if (!q) return scoped;
    return scoped.filter(
      (s) => s.name.toLowerCase().includes(q) || (s.studentNo ?? "").toLowerCase().includes(q),
    );
  }, [students, query, showArchived]);

  const remove = async (force: boolean) => {
    if (!deleting) return;
    setBusy(true);
    try {
      const res = await api.deleteStudent(detail.summary.id, deleting.id, force);
      onToast(
        res.forced
          ? `已彻底删除 ${deleting.name}`
          : res.archived
            ? `${deleting.name} 已移出名单，历史记录保留`
            : `已删除 ${deleting.name}`,
      );
      setDeleting(null);
      await onChanged();
    } catch (e) {
      onToast(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const restore = async (s: Student) => {
    setBusy(true);
    try {
      await api.restoreStudent(detail.summary.id, s.id);
      onToast(`${s.name} 已回到名单`);
      await onChanged();
    } catch (e) {
      onToast(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page roster-page">
      <div className="page-head">
        <div>
          <h2>名单</h2>
          <p>
            {activeCount} 人在册
            {archivedCount > 0 && ` · ${archivedCount} 人已归档`}
          </p>
        </div>
        <div className="page-actions">
          <div className="search-wrap">
            <Search size={18} />
            <input
              className="search"
              placeholder="搜索姓名或学号"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="搜索姓名或学号"
            />
          </div>
          {archivedCount > 0 && (
            <button
              className={`btn ${showArchived ? "btn-primary" : "btn-secondary"}`}
              onClick={() => setShowArchived((v) => !v)}
              aria-pressed={showArchived}
            >
              <Archive size={18} /> {showArchived ? "隐藏已归档" : `已归档 ${archivedCount}`}
            </button>
          )}
          <button className="btn btn-secondary" onClick={onImport}>
            <Upload size={19} /> 导入名单
          </button>
          <button className="btn btn-primary" onClick={() => setAdding(true)}>
            <Plus size={20} /> 添加学生
          </button>
        </div>
      </div>

      {activeCount === 0 && archivedCount === 0 ? (
        <div className="empty-panel">
          <div className="empty-icon"><Users size={40} /></div>
          <h3>这个班还没有名单</h3>
          <p>导入 Excel，或手动添加第一个学生。</p>
          <div className="empty-actions">
            <button className="btn btn-primary" onClick={onImport}><Upload size={19} /> 导入名单</button>
            <button className="btn btn-secondary" onClick={() => setAdding(true)}><Plus size={19} /> 手动添加</button>
          </div>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                {hasNo && <th style={{ width: 120 }}>学号</th>}
                <th>姓名</th>
                <th style={{ width: 96 }}>性别</th>
                <th style={{ width: 120 }}>小组</th>
                <th style={{ width: 200 }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((s) => (
                <tr key={s.id} className={s.active ? "" : "archived-row"}>
                  {hasNo && <td className="mono">{s.studentNo || "—"}</td>}
                  <td className="name-cell">
                    {s.name}
                    {!s.active && <span className="tag">已归档</span>}
                  </td>
                  <td>{s.gender || "—"}</td>
                  <td>{s.groupName || "—"}</td>
                  <td>
                    <div className="row-actions">
                      {s.active ? (
                        <>
                          <button className="text-btn" onClick={() => setEditing(s)} aria-label={`编辑 ${s.name}`}>
                            <Pencil size={17} /> 编辑
                          </button>
                          <button className="text-btn danger" onClick={() => setDeleting(s)} aria-label={`删除 ${s.name}`}>
                            <Trash2 size={17} /> 删除
                          </button>
                        </>
                      ) : (
                        <>
                          <button className="text-btn" onClick={() => restore(s)} disabled={busy} aria-label={`恢复 ${s.name}`}>
                            <RotateCcw size={17} /> 恢复
                          </button>
                          <button className="text-btn danger" onClick={() => setDeleting(s)} aria-label={`彻底删除 ${s.name}`}>
                            <Trash2 size={17} /> 彻底删除
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={hasNo ? 5 : 4} className="table-empty">
                    {query.trim()
                      ? "没有匹配的学生"
                      : archivedCount > 0 && !showArchived
                        ? "在册名单为空，点上方「已归档」可以查看或恢复学生"
                        : "还没有学生"}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      <StudentDialog
        open={adding || editing !== null}
        student={editing}
        existingNames={students.map((s) => s.name)}
        onClose={() => { setAdding(false); setEditing(null); }}
        onSubmit={async (input) => {
          if (editing) {
            await api.updateStudent(detail.summary.id, editing.id, input);
            onToast("已保存");
          } else {
            await api.createStudent(detail.summary.id, input);
            onToast(`已添加 ${input.name}`);
          }
          setAdding(false);
          setEditing(null);
          await onChanged();
        }}
      />

      <Modal
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title={`删除 ${deleting?.name ?? ""}`}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setDeleting(null)} disabled={busy}>取消</button>
            {deleting?.active !== false && (
              <button className="btn btn-danger" onClick={() => remove(false)} disabled={busy}>
                {busy ? "处理中…" : "移出名单"}
              </button>
            )}
            <button className="btn btn-danger-ghost" onClick={() => remove(true)} disabled={busy}>
              彻底删除（含历史）
            </button>
          </>
        }
      >
        {deleting?.active === false ? (
          <p>这名学生已经归档，不在抽人池里。彻底删除会同时删掉他的历史抽中记录，不可恢复。</p>
        ) : (
          <>
            <p>如果这名学生有抽中记录，默认会从名单移除但保留历史，之后不再参与抽人。</p>
            <p className="danger-text">「彻底删除」会同时删除这名学生的所有抽中记录，不可恢复。</p>
          </>
        )}
      </Modal>
    </div>
  );
}

function StudentDialog({
  open,
  student,
  existingNames,
  onClose,
  onSubmit,
}: {
  open: boolean;
  student: Student | null;
  existingNames: string[];
  onClose: () => void;
  onSubmit: (input: { studentNo: string | null; name: string; gender: string | null; groupName: string | null }) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [studentNo, setStudentNo] = useState("");
  const [gender, setGender] = useState("");
  const [group, setGroup] = useState("");
  const [advanced, setAdvanced] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName(student?.name ?? "");
    setStudentNo(student?.studentNo ?? "");
    setGender(student?.gender ?? "");
    setGroup(student?.groupName ?? "");
    setAdvanced(false);
    setError(null);
    setBusy(false);
  }, [open, student]);

  const duplicate = name.trim() && existingNames.some((n) => n === name.trim() && n !== student?.name);

  const submit = async () => {
    if (!name.trim()) {
      setError("姓名不能为空");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSubmit({
        name: name.trim(),
        studentNo: studentNo.trim() || null,
        gender: gender.trim() || null,
        groupName: group.trim() || null,
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={student ? "编辑学生" : "添加学生"}
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose} disabled={busy}>取消</button>
          <button className="btn btn-primary" onClick={submit} disabled={busy}>
            {busy ? "保存中…" : "保存"}
          </button>
        </>
      }
    >
      <label className="field">
        <span>姓名<em className="req">必填</em></span>
        <input
          autoFocus
          className="input input-lg"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") submit(); }}
          maxLength={40}
        />
      </label>
      {duplicate && <div className="form-warn">班内已有同名同学，确认不是重复添加？</div>}
      <div className="form-grid">
        <label className="field"><span>性别<em>可选</em></span>
          <input className="input" value={gender} onChange={(e) => setGender(e.target.value)} maxLength={8} />
        </label>
        <label className="field"><span>小组<em>可选</em></span>
          <input className="input" value={group} onChange={(e) => setGroup(e.target.value)} maxLength={20} />
        </label>
      </div>
      <button className="link-btn" onClick={() => setAdvanced((v) => !v)} type="button">
        <MoreHorizontal size={16} /> {advanced ? "收起学号" : "更多（学号，可选）"}
      </button>
      {advanced && (
        <label className="field"><span>学号<em>可选</em></span>
          <input className="input" value={studentNo} onChange={(e) => setStudentNo(e.target.value)} maxLength={30} />
        </label>
      )}
      {error && <div className="form-error">{error}</div>}
    </Modal>
  );
}
