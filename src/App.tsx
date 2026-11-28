import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ClipboardList, Dices, ListTree, Moon, Sun, FolderOpen, Upload, Settings } from "lucide-react";
import { Home } from "./features/Home";
import { ClassDialog } from "./features/ClassDialog";
import { ImportDialog } from "./features/ImportDialog";
import { Roster } from "./features/Roster";
import { Stats } from "./features/Stats";
import { Rollcall } from "./features/Rollcall";
import { SettingsDialog, SPIN_DEFAULT, SPIN_MAX, SPIN_MIN } from "./features/SettingsDialog";
import { Modal } from "./components/Modal";
import { api } from "./lib/api";
import type { ClassDetail, ClassSummary, ImportReport } from "./lib/types";

type Tab = "rollcall" | "roster" | "stats";

export default function App() {
  const [classes, setClasses] = useState<ClassSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState<ClassDetail | null>(null);
  const [tab, setTab] = useState<Tab>("rollcall");
  const [createOpen, setCreateOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<ClassSummary | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ClassSummary | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [pendingOpen, setPendingOpen] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [spinSeconds, setSpinSeconds] = useState(() => {
    const saved = Number(localStorage.getItem("callname-spin-seconds"));
    return Number.isInteger(saved) && saved >= SPIN_MIN && saved <= SPIN_MAX ? saved : SPIN_DEFAULT;
  });
  const [autoNext, setAutoNext] = useState(() => localStorage.getItem("callname-auto-next") === "1");
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null);
  const [theme, setTheme] = useState<"light" | "dark">(() => {
    const saved = localStorage.getItem("callname-theme");
    if (saved === "dark" || saved === "light") return saved;
    return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  });
  const [opening, setOpening] = useState(false);
  const booted = useRef(false);

  const showToast = (text: string) => setToast({ id: Date.now(), text });

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("callname-theme", theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem("callname-spin-seconds", String(spinSeconds));
  }, [spinSeconds]);

  useEffect(() => {
    localStorage.setItem("callname-auto-next", autoNext ? "1" : "0");
  }, [autoNext]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(t);
  }, [toast]);

  const refreshClasses = async () => {
    try {
      const list = await api.listClasses();
      setClasses(list.classes);
    } catch (e) {
      showToast(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { refreshClasses(); }, []);

  const openClass = async (id: string, nextTab: Tab = "rollcall") => {
    setOpening(true);
    try {
      const d = await api.openClass(id);
      setDetail(d);
      setTab(nextTab);
      localStorage.setItem("callname-last-class", id);
    } catch (e) {
      showToast(e instanceof Error ? e.message : String(e));
    } finally {
      setOpening(false);
    }
  };

  useEffect(() => {
    if (loading || booted.current) return;
    booted.current = true;
    const last = localStorage.getItem("callname-last-class");
    if (last && classes.some((c) => c.id === last)) {
      openClass(last);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, classes]);

  const reloadClass = async () => {
    if (!detail) return;
    try {
      const d = await api.openClass(detail.summary.id);
      setDetail(d);
    } catch (e) {
      showToast(e instanceof Error ? e.message : String(e));
    }
  };

  const createClass = async (name: string) => {
    const c = await api.createClass(name);
    setCreateOpen(false);
    await refreshClasses();
    await openClass(c.id);
    showToast(`已创建 ${c.name}`);
  };

  const renameClass = async (name: string) => {
    if (!renameTarget) return;
    const updated = await api.renameClass(renameTarget.id, name);
    setRenameTarget(null);
    await refreshClasses();
    if (detail?.summary.id === updated.id) {
      setDetail({ ...detail, summary: updated });
    }
    showToast(`已重命名为 ${updated.name}`);
  };

  const deleteClass = async () => {
    if (!deleteTarget) return;
    setDeleteBusy(true);
    try {
      await api.deleteClass(deleteTarget.id);
      if (localStorage.getItem("callname-last-class") === deleteTarget.id) {
        localStorage.removeItem("callname-last-class");
      }
      setDeleteTarget(null);
      await refreshClasses();
      showToast("班级已删除，备份仍保留在数据文件夹");
    } catch (e) {
      showToast(e instanceof Error ? e.message : String(e));
    } finally {
      setDeleteBusy(false);
    }
  };

  const onImportDone = async (report: ImportReport) => {
    await refreshClasses();
    if (detail) {
      const current = report.classes.find((c) => c.classId === detail.summary.id);
      if (current) await openClass(detail.summary.id, tab);
    } else if (report.classes.length === 1) {
      // Importing from the home screen is almost always "start using this
      // roster". Open it only after the success screen is dismissed: switching
      // branches earlier unmounts the dialog and resets it to the file picker.
      setPendingOpen(report.classes[0].classId);
    }
    showToast(`已导入 ${report.classes.length} 个班级，共 ${report.totalRows} 人`);
  };

  const closeImport = () => {
    setImportOpen(false);
    const id = pendingOpen;
    setPendingOpen(null);
    if (id) openClass(id);
  };

  const openData = async () => {
    try {
      await api.openDataFolder();
    } catch (e) {
      showToast(e instanceof Error ? e.message : String(e));
    }
  };

  if (detail) {
    return (
      <div className="app-shell">
        <header className="topbar">
          <button className="icon-btn" onClick={() => { setDetail(null); refreshClasses(); }} aria-label="返回班级">
            <ArrowLeft size={22} />
          </button>
          <div className="top-class">
            <h1>{detail.summary.name}</h1>
            <span>{detail.summary.activeCount} 人</span>
          </div>
          <nav className="tabs">
            <button className={tab === "rollcall" ? "active" : ""} onClick={() => setTab("rollcall")}>
              <Dices size={19} /> 点名
            </button>
            <button className={tab === "roster" ? "active" : ""} onClick={() => setTab("roster")}>
              <ListTree size={19} /> 名单
            </button>
            <button className={tab === "stats" ? "active" : ""} onClick={() => setTab("stats")}>
              <ClipboardList size={19} /> 记录
            </button>
          </nav>
          <div className="top-actions">
            <button className="icon-btn" onClick={() => setSettingsOpen(true)} aria-label="设置">
              <Settings size={21} />
            </button>
            <button className="icon-btn" onClick={() => setTheme(theme === "light" ? "dark" : "light")} aria-label="切换主题">
              {theme === "light" ? <Moon size={21} /> : <Sun size={21} />}
            </button>
            <button className="icon-btn" onClick={openData} aria-label="打开数据文件夹">
              <FolderOpen size={21} />
            </button>
            <button className="icon-btn" onClick={() => setImportOpen(true)} aria-label="导入名单">
              <Upload size={21} />
            </button>
          </div>
        </header>

        <main className="workspace">
          {opening && <div className="loading-cover">打开班级…</div>}
          {tab === "rollcall" && (
            <Rollcall
              key={detail.summary.id}
              detail={detail}
              spinSeconds={spinSeconds}
              autoNext={autoNext}
              onReload={reloadClass}
              onGoRoster={() => setTab("roster")}
              onToast={showToast}
            />
          )}
          {tab === "roster" && (
            <Roster detail={detail} onChanged={reloadClass} onImport={() => setImportOpen(true)} onToast={showToast} />
          )}
          {tab === "stats" && (
            <Stats detail={detail} onToast={showToast} onRestored={(next) => setDetail(next)} />
          )}
        </main>

        <SettingsDialog
          open={settingsOpen}
          spinSeconds={spinSeconds}
          onSpinSeconds={setSpinSeconds}
          autoNext={autoNext}
          onAutoNext={setAutoNext}
          onClose={() => setSettingsOpen(false)}
        />
        <ImportDialog
          open={importOpen}
          currentClass={detail.summary}
          onClose={() => setImportOpen(false)}
          onDone={onImportDone}
        />
        {toast && <div className="toast" key={toast.id}>{toast.text}</div>}
      </div>
    );
  }

  return (
    <div className="app-shell">
      <Home
        classes={classes}
        loading={loading}
        theme={theme}
        onToggleTheme={() => setTheme(theme === "light" ? "dark" : "light")}
        onOpen={(id) => openClass(id)}
        onCreate={() => setCreateOpen(true)}
        onImport={() => { setPendingOpen(null); setImportOpen(true); }}
        onOpenData={openData}
        onRename={setRenameTarget}
        onDelete={setDeleteTarget}
        onSettings={() => setSettingsOpen(true)}
      />
      <SettingsDialog
        open={settingsOpen}
        spinSeconds={spinSeconds}
        onSpinSeconds={setSpinSeconds}
        autoNext={autoNext}
        onAutoNext={setAutoNext}
        onClose={() => setSettingsOpen(false)}
      />
      <ClassDialog
        open={createOpen}
        mode="create"
        onClose={() => setCreateOpen(false)}
        onSubmit={createClass}
      />
      <ClassDialog
        open={renameTarget !== null}
        mode="rename"
        initialName={renameTarget?.name ?? ""}
        onClose={() => setRenameTarget(null)}
        onSubmit={renameClass}
      />
      <ImportDialog
        open={importOpen}
        currentClass={null}
        onClose={closeImport}
        onDone={onImportDone}
      />
      <Modal
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        title={`删除班级「${deleteTarget?.name ?? ""}」`}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setDeleteTarget(null)} disabled={deleteBusy}>取消</button>
            <button className="btn btn-danger" onClick={deleteClass} disabled={deleteBusy}>
              {deleteBusy ? "删除中…" : "删除班级"}
            </button>
          </>
        }
      >
        <p>
          将移除这个班级的名单、抽中记录与历史轮次（{deleteTarget?.activeCount ?? 0} 人）。
          删除前会自动做一份快照，留在数据文件夹的 <code>backups</code> 里，需要时可以手工找回。
        </p>
        <p className="danger-text">这个操作不能从应用内撤销。</p>
      </Modal>
      {toast && <div className="toast" key={toast.id}>{toast.text}</div>}
    </div>
  );
}
