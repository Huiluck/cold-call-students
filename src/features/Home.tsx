import { useEffect, useState } from "react";
import {
  GraduationCap, Plus, Upload, FolderOpen, Moon, Sun, Users,
  MoreHorizontal, Pencil, Trash2, Settings,
} from "lucide-react";
import type { ClassSummary } from "../lib/types";

function relative(value: string | null) {
  if (!value) return "尚未打开";
  if (value.includes("天前")) return value;
  return value.slice(0, 16);
}

export function Home({
  classes,
  loading,
  theme,
  onToggleTheme,
  onOpen,
  onCreate,
  onImport,
  onOpenData,
  onRename,
  onDelete,
  onSettings,
}: {
  classes: ClassSummary[];
  loading: boolean;
  theme: "light" | "dark";
  onToggleTheme: () => void;
  onOpen: (id: string) => void;
  onCreate: () => void;
  onImport: () => void;
  onOpenData: () => void;
  onRename: (c: ClassSummary) => void;
  onDelete: (c: ClassSummary) => void;
  onSettings: () => void;
}) {
  const [query, setQuery] = useState("");
  const [menu, setMenu] = useState<string | null>(null);
  const filtered = classes.filter((c) => c.name.toLowerCase().includes(query.trim().toLowerCase()));

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(null); };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [menu]);

  return (
    <div className="home">
      <header className="home-head">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            <span /><span /><span /><i />
          </div>
          <div>
            <h1>点名</h1>
            <p>课堂随机抽人 · 每班一个独立数据库</p>
          </div>
        </div>
        <div className="home-actions">
          <button className="icon-btn" onClick={onSettings} aria-label="设置">
            <Settings size={21} />
          </button>
          <button className="icon-btn" onClick={onToggleTheme} aria-label={theme === "light" ? "切换深色" : "切换浅色"}>
            {theme === "light" ? <Moon size={21} /> : <Sun size={21} />}
          </button>
          <button className="icon-btn" onClick={onOpenData} aria-label="打开数据文件夹">
            <FolderOpen size={21} />
          </button>
        </div>
      </header>

      <div className="home-toolbar">
        <div className="section-title">
          <GraduationCap size={20} />
          <span>我的班级</span>
          <em>{classes.length}</em>
        </div>
        <div className="home-tools">
          <input
            className="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索班级"
            aria-label="搜索班级"
          />
          <button className="btn btn-secondary" onClick={onImport}>
            <Upload size={19} /> 导入 Excel
          </button>
          <button className="btn btn-primary" onClick={onCreate}>
            <Plus size={20} /> 新建班级
          </button>
        </div>
      </div>

      {loading ? (
        <div className="empty-panel">正在读取班级…</div>
      ) : classes.length === 0 ? (
        <div className="empty-panel empty-home">
          <div className="empty-icon"><Users size={42} /></div>
          <h2>还没有班级</h2>
          <p>新建一个班级，或直接导入 Excel 名单（多个班会自动拆成多个班级）。</p>
          <div className="empty-actions">
            <button className="btn btn-primary btn-lg" onClick={onCreate}><Plus size={20} /> 新建班级</button>
            <button className="btn btn-secondary btn-lg" onClick={onImport}><Upload size={20} /> 导入 Excel</button>
          </div>
        </div>
      ) : (
        <div className="class-grid">
          {filtered.map((c) => (
            <div key={c.id} className="class-card-wrap">
              <button className="class-card" onClick={() => onOpen(c.id)}>
                <span className="class-spine" />
                <div className="class-card-top">
                  <h3>{c.name}</h3>
                  <span className="class-count">{c.activeCount} 人</span>
                </div>
                <div className="class-meta">
                  <span>{relative(c.lastOpenedAt)}</span>
                  <span className="dot" />
                  <span>{c.studentCount} 条名单</span>
                </div>
                <span className="class-open">进入点名 <span>→</span></span>
              </button>
              <button
                className="class-menu-btn"
                aria-label={`管理 ${c.name}`}
                aria-haspopup="menu"
                aria-expanded={menu === c.id}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  setMenu(menu === c.id ? null : c.id);
                }}
              >
                <MoreHorizontal size={20} />
              </button>
              {menu === c.id && (
                <div className="card-menu" role="menu" onPointerDown={(e) => e.stopPropagation()}>
                  <button role="menuitem" onClick={() => { setMenu(null); onRename(c); }}>
                    <Pencil size={16} /> 重命名
                  </button>
                  <button role="menuitem" className="danger" onClick={() => { setMenu(null); onDelete(c); }}>
                    <Trash2 size={16} /> 删除班级
                  </button>
                </div>
              )}
            </div>
          ))}
          {filtered.length === 0 && <div className="empty-panel">没有匹配的班级</div>}
        </div>
      )}

      {!loading && classes.length > 0 && query.trim() === "" && (
        <button className="class-add-btn" onClick={onCreate}>
          <Plus size={18} /> 新建班级 <em>或者直接导入 Excel</em>
        </button>
      )}

      <footer className="home-foot">
        数据只保存在本机 · {classes.reduce((a, c) => a + c.activeCount, 0)} 名学生 · 点击班级开始
      </footer>
    </div>
  );
}
