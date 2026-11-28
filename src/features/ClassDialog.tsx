import { useEffect, useState } from "react";
import { Modal } from "../components/Modal";

export function ClassDialog({
  open,
  mode,
  initialName = "",
  onClose,
  onSubmit,
}: {
  open: boolean;
  mode: "create" | "rename";
  initialName?: string;
  onClose: () => void;
  onSubmit: (name: string) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setName(initialName);
      setError(null);
      setBusy(false);
    }
  }, [open, initialName]);

  const submit = async () => {
    if (!name.trim()) {
      setError("班级名称不能为空");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSubmit(name.trim());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  const create = mode === "create";

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={create ? "新建班级" : "重命名班级"}
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose} disabled={busy}>取消</button>
          <button className="btn btn-primary" onClick={submit} disabled={busy}>
            {busy ? "保存中…" : create ? "创建并进入" : "保存"}
          </button>
        </>
      }
    >
      <label className="field">
        <span>班级名称</span>
        <input
          autoFocus
          className="input input-lg"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") submit(); }}
          placeholder="例如：25级电商1班"
          maxLength={30}
        />
      </label>
      <p className="hint">
        {create
          ? "建议与 Excel 班级列完全一致，导入时会自动匹配。"
          : "改名只影响显示名称和文件名，名单与历史记录都会保留。"}
      </p>
      {error && <div className="form-error">{error}</div>}
    </Modal>
  );
}
