import { useEffect, useMemo, useRef, useState } from "react";
import { FileSpreadsheet, Upload, Check, AlertTriangle, ArrowLeft, ArrowRight, Sparkles } from "lucide-react";
import { Modal } from "../components/Modal";
import { api } from "../lib/api";
import type { ClassSummary, ColumnMapping, ImportPreview, ImportReport } from "../lib/types";

type Step = "pick" | "mapping" | "done";

const emptyMapping: ColumnMapping = {
  className: null,
  name: null,
  studentNo: null,
  gender: null,
  groupName: null,
};

export function ImportDialog({
  open,
  currentClass,
  onClose,
  onDone,
}: {
  open: boolean;
  currentClass: ClassSummary | null;
  onClose: () => void;
  onDone: (report: ImportReport) => void;
}) {
  const [step, setStep] = useState<Step>("pick");
  const [fileName, setFileName] = useState("");
  const [bytes, setBytes] = useState<number[] | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping>(emptyMapping);
  const [fallback, setFallback] = useState("");
  const [clearHistory, setClearHistory] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setStep("pick");
    setFileName("");
    setBytes(null);
    setPreview(null);
    setMapping(emptyMapping);
    setFallback(currentClass?.name ?? "");
    setClearHistory(false);
    setBusy(false);
    setError(null);
    setReport(null);
    setDragging(false);
    dragDepth.current = 0;
    // Only reset on the closed -> open transition; importing itself changes
    // the current class object and must not wipe the success screen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const load = async (opts: {
    sheet?: string | null;
    nextMapping?: ColumnMapping | null;
    nextFallback?: string | null;
  } = {}) => {
    if (!bytes || !fileName) return;
    setBusy(true);
    setError(null);
    try {
      const p = await api.inspectRoster(
        fileName,
        bytes,
        opts.sheet === undefined ? (preview?.sheet ?? null) : opts.sheet,
        opts.nextFallback === undefined ? (fallback.trim() || null) : (opts.nextFallback?.trim() || null),
        opts.nextMapping === undefined ? null : opts.nextMapping,
      );
      setPreview(p);
      setMapping(p.mapping);
      if (p.fallbackRequired && !fallback) setFallback(currentClass?.name ?? "");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const onFile = async (file: File) => {
    if (file.size > 20 * 1024 * 1024) {
      setError("文件超过 20 MB");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const buf = await file.arrayBuffer();
      const data = Array.from(new Uint8Array(buf));
      setFileName(file.name);
      setBytes(data);
      const p = await api.inspectRoster(file.name, data, null, currentClass?.name ?? null, null);
      setPreview(p);
      setMapping(p.mapping);
      setStep("mapping");
      if (p.fallbackRequired) setFallback(currentClass?.name ?? "");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const dragsFiles = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes("Files");

  const onDragEnter = (e: React.DragEvent) => {
    if (!dragsFiles(e) || busy) return;
    e.preventDefault();
    dragDepth.current += 1;
    setDragging(true);
  };

  const onDragOver = (e: React.DragEvent) => {
    if (!dragsFiles(e) || busy) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  };

  const onDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragging(false);
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    if (busy) return;
    const file = e.dataTransfer.files?.[0];
    if (file) onFile(file);
  };

  const changeMapping = async (patch: Partial<ColumnMapping>) => {
    const next = { ...mapping, ...patch };
    setMapping(next);
    await load({ nextMapping: next });
  };

  const confirm = async () => {
    if (!bytes || !preview) return;
    if (!mapping.name && mapping.name !== 0) {
      setError("请先指定姓名列");
      return;
    }
    if (preview.fallbackRequired && !fallback.trim()) {
      setError("请填写班级名称");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const r = await api.importWorkbook(
        fileName,
        bytes,
        preview.sheet,
        preview.headerRow,
        mapping,
        fallback.trim() || null,
        clearHistory,
      );
      setReport(r);
      setStep("done");
      onDone(r);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const columns = useMemo(
    () => (preview?.header ?? []).map((h, i) => ({ value: i, label: `${i + 1}. ${h || "（空列）"}` })),
    [preview],
  );

  const canConfirm = Boolean(
    preview &&
      preview.totalRows > 0 &&
      mapping.name !== null &&
      (!preview.fallbackRequired || fallback.trim()),
  );

  const footer = (() => {
    if (step === "pick") {
      return <button className="btn btn-ghost" onClick={onClose}>取消</button>;
    }
    if (step === "mapping") {
      return (
        <>
          <button className="btn btn-ghost" onClick={() => setStep("pick")} disabled={busy}>
            <ArrowLeft size={18} /> 换个文件
          </button>
          <button className="btn btn-primary" onClick={confirm} disabled={busy || !canConfirm}>
            {busy ? "处理中…" : "确认导入"} <ArrowRight size={18} />
          </button>
        </>
      );
    }
    return <button className="btn btn-primary" onClick={onClose}>完成</button>;
  })();

  return (
    <Modal open={open} onClose={onClose} title={step === "done" ? "导入完成" : "导入 Excel 名单"} footer={footer} wide>
      {step === "pick" && (
        <div
          className={`import-pick ${dragging ? "dragging" : ""}`}
          onDragEnter={onDragEnter}
          onDragOver={onDragOver}
          onDragLeave={onDragLeave}
          onDrop={onDrop}
        >
          <input
            ref={fileRef}
            type="file"
            accept=".xlsx,.xls,.csv,.ods"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onFile(f);
              e.currentTarget.value = "";
            }}
          />
          <button
            className={`drop-zone ${dragging ? "dragging" : ""}`}
            onClick={() => fileRef.current?.click()}
            disabled={busy}
            type="button"
          >
            <span className="drop-icon"><FileSpreadsheet size={46} /></span>
            <strong>{busy ? "正在读取…" : dragging ? "松开即可导入" : "选择名单文件"}</strong>
            <span>支持 .xlsx / .xls / .csv / .ods，最大 20 MB · 也可以直接拖进来</span>
            <span className="drop-sub">基本格式：第一列班级、第二列姓名；也可以带表头</span>
          </button>
          <div className="import-facts">
            <div><Check size={16} /> 多个班自动拆成多个班级库</div>
            <div><Check size={16} /> 覆盖前自动备份，可在「记录」页回滚</div>
            <div><Check size={16} /> 缺学号、缺性别都不影响</div>
          </div>
          {error && <div className="form-error">{error}</div>}
        </div>
      )}

      {step === "mapping" && preview && (
        <div className="import-map">
          <div className="import-filebar">
            <FileSpreadsheet size={20} />
            <strong>{fileName}</strong>
            <span>{preview.totalRows} 行</span>
            <select
              className="select"
              value={preview.sheet}
              onChange={(e) => load({ sheet: e.target.value, nextMapping: null })}
              aria-label="工作表"
            >
              {preview.sheets.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>

          {preview.classes.length > 0 && (
            <div className="class-preview">
              <div className="class-preview-head">
                <Sparkles size={18} />
                <strong>将导入 {preview.classes.length} 个班级</strong>
              </div>
              <div className="class-chips">
                {preview.classes.map((c) => (
                  <span key={c.name} className={`class-chip ${c.existing ? "existing" : "new"}`}>
                    {c.name} · {c.count} 人
                    <em>{c.existing ? "更新" : "新建"}</em>
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className="mapping-grid">
            <Field label="班级列" optional>
              <select
                className="select"
                value={mapping.className ?? ""}
                onChange={(e) => changeMapping({ className: e.target.value === "" ? null : Number(e.target.value) })}
              >
                <option value="">没有班级列</option>
                {columns.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select>
            </Field>
            <Field label="姓名列" required>
              <select
                className="select"
                value={mapping.name ?? ""}
                onChange={(e) => changeMapping({ name: e.target.value === "" ? null : Number(e.target.value) })}
              >
                <option value="">请选择</option>
                {columns.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select>
            </Field>
            {preview.fallbackRequired && (
              <Field label="班级名称" required>
                <input
                  className="input"
                  value={fallback}
                  onChange={(e) => setFallback(e.target.value)}
                  onBlur={() => load({ nextFallback: fallback })}
                  placeholder="这批判名单属于哪个班？"
                />
              </Field>
            )}
          </div>

          <details className="advanced">
            <summary>更多列（可选）：性别 / 小组 / 学号</summary>
            <div className="mapping-grid">
              <Field label="性别列" optional>
                <select
                  className="select"
                  value={mapping.gender ?? ""}
                  onChange={(e) => changeMapping({ gender: e.target.value === "" ? null : Number(e.target.value) })}
                >
                  <option value="">不导入</option>
                  {columns.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                </select>
              </Field>
              <Field label="小组列" optional>
                <select
                  className="select"
                  value={mapping.groupName ?? ""}
                  onChange={(e) => changeMapping({ groupName: e.target.value === "" ? null : Number(e.target.value) })}
                >
                  <option value="">不导入</option>
                  {columns.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                </select>
              </Field>
              <Field label="学号列" optional>
                <select
                  className="select"
                  value={mapping.studentNo ?? ""}
                  onChange={(e) => changeMapping({ studentNo: e.target.value === "" ? null : Number(e.target.value) })}
                >
                  <option value="">不导入</option>
                  {columns.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                </select>
              </Field>
            </div>
          </details>

          <div className="preview-table-wrap">
            <table className="preview-table">
              <thead>
                <tr>{preview.header.map((h, i) => <th key={i}>{h || `第 ${i + 1} 列`}</th>)}</tr>
              </thead>
              <tbody>
                {preview.rows.map((row, ri) => (
                  <tr key={ri}>
                    {preview.header.map((_, ci) => (
                      <td key={ci} className={mapping.name === ci ? "match" : ""}>{row[ci] ?? ""}</td>
                    ))}
                  </tr>
                ))}
                {preview.rows.length === 0 && <tr><td colSpan={preview.header.length}>没有预览数据</td></tr>}
              </tbody>
            </table>
          </div>

          {preview.warnings.length > 0 && (
            <div className="notice">
              <AlertTriangle size={17} />
              <div>{preview.warnings.map((w) => <p key={w}>{w}</p>)}</div>
            </div>
          )}
          {preview.errors.length > 0 && (
            <div className="notice danger">
              <AlertTriangle size={17} />
              <div>
                {preview.errors.slice(0, 4).map((e) => <p key={`${e.row}-${e.message}`}>第 {e.row} 行：{e.message}</p>)}
              </div>
            </div>
          )}

          <label className="check-line">
            <input type="checkbox" checked={clearHistory} onChange={(e) => setClearHistory(e.target.checked)} />
            <span>同时清空这些班级的历史抽中记录（默认关闭）</span>
          </label>
          {error && <div className="form-error">{error}</div>}
        </div>
      )}

      {step === "done" && report && (
        <div className="import-done">
          <div className="done-mark"><Check size={30} /></div>
          <h3>已导入 {report.classes.length} 个班级</h3>
          <div className="done-list">
            {report.classes.map((c) => (
              <div key={c.classId} className="done-row">
                <strong>{c.className}</strong>
                <span>{c.created ? "新建" : "更新"} · 新增 {c.added} · 更新 {c.updated} · 归档 {c.archived}</span>
              </div>
            ))}
          </div>
          {report.warnings.length > 0 && (
            <div className="notice"><AlertTriangle size={17} /><div>{report.warnings.map((w) => <p key={w}>{w}</p>)}</div></div>
          )}
        </div>
      )}
    </Modal>
  );
}

function Field({ label, required, optional, children }: {
  label: string;
  required?: boolean;
  optional?: boolean;
  children: React.ReactNode;
}) {
  return (
    <label className="field">
      <span>{label}{required && <em className="req">必填</em>}{optional && <em>可选</em>}</span>
      {children}
    </label>
  );
}
