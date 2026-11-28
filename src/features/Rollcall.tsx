import { useEffect, useMemo, useRef, useState } from "react";
import {
  Maximize, Minimize, RotateCcw, SkipForward, Undo2, Users, ChevronRight,
  Keyboard, Flag, Check, Sparkles,
} from "lucide-react";
import { Modal } from "../components/Modal";
import { api, isTauri } from "../lib/api";
import { buildPool, pickCandidate, progressPercent, skipCandidate } from "../lib/rollcall";
import type { ClassDetail, SessionSummary, Student } from "../lib/types";

type Phase = "idle" | "spinning" | "result";

/** The reveal animation is the last chunk of the configured spin time. */
const DECEL_MS = 1120;

function uid() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function Rollcall({
  detail,
  spinSeconds,
  autoNext,
  onReload,
  onGoRoster,
  onToast,
}: {
  detail: ClassDetail;
  spinSeconds: number;
  autoNext: boolean;
  onReload: () => Promise<void>;
  onGoRoster: () => void;
  onToast: (msg: string) => void;
}) {
  const students = useMemo(() => detail.students.filter((s) => s.active), [detail.students]);
  const activeIds = useMemo(() => new Set(students.map((s) => s.id)), [students]);
  const initialPicked = useMemo(
    () => (detail.openSession?.pickedStudentIds ?? []).filter((id) => activeIds.has(id)),
    [detail.openSession, activeIds],
  );

  const [phase, setPhase] = useState<Phase>("idle");
  const [current, setCurrent] = useState<Student | null>(null);
  const [rolling, setRolling] = useState("");
  const [served, setServed] = useState<number[]>(initialPicked);
  const [sessionId, setSessionId] = useState<number | null>(detail.openSession?.session.id ?? null);
  const [mode, setMode] = useState<"no-repeat" | "random">(
    detail.openSession?.session.mode === "random" ? "random" : "no-repeat",
  );
  const [busy, setBusy] = useState(false);
  const [railOpen, setRailOpen] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const [resultNonce, setResultNonce] = useState(0);
  const [summary, setSummary] = useState<SessionSummary | null>(null);
  const [askEnd, setAskEnd] = useState(false);
  const [askNew, setAskNew] = useState(false);
  const [recovery, setRecovery] = useState(Boolean(detail.openSession && detail.openSession.pickCount > 0));
  const [help, setHelp] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(0);

  const spinTimer = useRef<number | null>(null);
  const decelTimers = useRef<number[]>([]);
  const autoStopTimer = useRef<number | null>(null);
  const countdownTimer = useRef<number | null>(null);
  const spinningStarted = useRef(0);
  const revealing = useRef(false);
  const stopRef = useRef<() => void>(() => {});
  const candidatesRef = useRef<number[]>([]);
  const spinMsRef = useRef(5000);
  const sessionRef = useRef<number | null>(sessionId);

  useEffect(() => { sessionRef.current = sessionId; }, [sessionId]);

  const servedSet = useMemo(() => new Set(served), [served]);
  const pool = useMemo(
    () => buildPool(students.map((s) => s.id), served, mode),
    [mode, students, served],
  );

  const clearTimers = () => {
    if (spinTimer.current !== null) {
      window.clearInterval(spinTimer.current);
      spinTimer.current = null;
    }
    if (autoStopTimer.current !== null) {
      window.clearTimeout(autoStopTimer.current);
      autoStopTimer.current = null;
    }
    if (countdownTimer.current !== null) {
      window.clearInterval(countdownTimer.current);
      countdownTimer.current = null;
    }
    decelTimers.current.forEach((t) => window.clearTimeout(t));
    decelTimers.current = [];
  };

  useEffect(() => () => clearTimers(), []);

  const ensureSession = async (): Promise<number | null> => {
    if (sessionRef.current) return sessionRef.current;
    const s = await api.ensureSession(detail.summary.id, mode);
    sessionRef.current = s.id;
    setSessionId(s.id);
    return s.id;
  };

  const beginSpin = async (candidates: number[]) => {
    if (students.length === 0 || candidates.length === 0) return;
    setBusy(true);
    try {
      await ensureSession();
      clearTimers();
      revealing.current = false;
      candidatesRef.current = candidates;
      const names = students.map((s) => s.name);
      setPhase("spinning");
      setCurrent(null);
      setRolling(names[Math.floor(Math.random() * names.length)] ?? "");
      spinningStarted.current = performance.now();
      spinTimer.current = window.setInterval(() => {
        setRolling(names[Math.floor(Math.random() * names.length)] ?? "");
      }, 65);
      const spinMs = Math.max(1500, spinSeconds * 1000);
      spinMsRef.current = spinMs;
      setSecondsLeft(Math.ceil(spinMs / 1000));
      countdownTimer.current = window.setInterval(() => {
        const left = spinMsRef.current - (performance.now() - spinningStarted.current);
        setSecondsLeft(Math.max(0, Math.ceil(left / 1000)));
      }, 100);
      autoStopTimer.current = window.setTimeout(
        () => stopRef.current(),
        Math.max(400, spinMs - DECEL_MS),
      );
    } catch (e) {
      onToast(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const start = () => {
    if (busy || phase === "result" || students.length === 0) return;
    const candidates = mode === "no-repeat" ? pool : students.map((s) => s.id);
    if (candidates.length === 0) {
      setAskNew(true);
      return;
    }
    void beginSpin(candidates);
  };

  const stop = () => {
    if (phase !== "spinning" || revealing.current) return;
    if (performance.now() - spinningStarted.current < 350) return;
    clearTimers();
    setSecondsLeft(0);
    revealing.current = true;
    const winnerId = pickCandidate(candidatesRef.current);
    if (!winnerId) {
      revealing.current = false;
      setPhase("idle");
      setAskNew(true);
      return;
    }
    const winner = students.find((s) => s.id === winnerId) ?? null;
    const names = students.map((s) => s.name);
    const delays = [80, 110, 150, 200, 260, 320];
    let acc = 0;
    delays.forEach((d, index) => {
      acc += d;
      const timer = window.setTimeout(() => {
        if (index === delays.length - 1) {
          revealing.current = false;
          setCurrent(winner);
          setPhase("result");
          setRolling("");
          setResultNonce((n) => n + 1);
        } else {
          setRolling(names[Math.floor(Math.random() * names.length)]);
        }
      }, acc);
      decelTimers.current.push(timer);
    });
  };

  useEffect(() => {
    stopRef.current = stop;
  });

  const answer = async () => {
    if (!current || phase !== "result" || busy) return;
    const answered = current;
    const sid = await ensureSession();
    if (!sid) return;
    setBusy(true);
    try {
      await api.recordPick(detail.summary.id, sid, answered.id, uid());
      setServed((prev) => (prev.includes(answered.id) ? prev : [...prev, answered.id]));
      const remaining =
        mode === "no-repeat"
          ? pool.filter((id) => id !== answered.id)
          : students.map((s) => s.id);
      const allDone = mode === "no-repeat" && remaining.length === 0;
      if (autoNext && !allDone) {
        // Straight into the next draw: no idle gap, no extra key press.
        await beginSpin(remaining);
      } else {
        setCurrent(null);
        setPhase("idle");
        if (allDone) window.setTimeout(() => setAskNew(true), 450);
      }
    } catch (e) {
      onToast(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const skip = () => {
    if (!current || phase !== "result") return;
    const candidates = mode === "no-repeat" ? pool : students.map((s) => s.id);
    const nextId = skipCandidate(candidates, current.id);
    if (!nextId) {
      onToast("只剩这一位同学了");
      return;
    }
    const next = students.find((s) => s.id === nextId) ?? null;
    setCurrent(next);
    setResultNonce((n) => n + 1);
  };

  const undo = async () => {
    const sid = sessionRef.current;
    if (!sid || busy) {
      onToast("本轮还没有可撤销的记录");
      return;
    }
    setBusy(true);
    try {
      const pick = await api.undoLastPick(detail.summary.id, sid);
      if (!pick) {
        onToast("本轮还没有可撤销的记录");
        return;
      }
      const student = students.find((s) => s.id === pick.studentId);
      setServed((prev) => prev.filter((id) => id !== pick.studentId));
      setCurrent(null);
      setPhase("idle");
      onToast(`已撤销：${student?.name ?? "上一条记录"}`);
    } catch (e) {
      onToast(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const finish = async (andReload = true) => {
    const sid = sessionRef.current;
    clearTimers();
    revealing.current = false;
    setSecondsLeft(0);
    setBusy(true);
    try {
      if (sid) {
        const s = await api.endSession(detail.summary.id, sid);
        setSummary(s);
      }
      sessionRef.current = null;
      setSessionId(null);
      setServed([]);
      setCurrent(null);
      setPhase("idle");
      setAskEnd(false);
      setAskNew(false);
      setRecovery(false);
      if (andReload) await onReload();
    } catch (e) {
      onToast(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const restart = async () => {
    const sid = sessionRef.current;
    clearTimers();
    revealing.current = false;
    setSecondsLeft(0);
    setBusy(true);
    try {
      if (sid) await api.endSession(detail.summary.id, sid);
      sessionRef.current = null;
      setSessionId(null);
      setServed([]);
      setCurrent(null);
      setPhase("idle");
      setAskNew(false);
      setAskEnd(false);
      onToast("新一轮，重新开始");
    } catch (e) {
      onToast(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const toggleFullscreen = async () => {
    try {
      if (!isTauri) {
        if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
        else await document.exitFullscreen();
        setFullscreen(Boolean(document.fullscreenElement));
        return;
      }
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      const w = getCurrentWindow();
      const next = !(await w.isFullscreen());
      await w.setFullscreen(next);
      setFullscreen(next);
    } catch {
      /* ignore */
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector(".modal-backdrop")) return;
      const target = e.target as HTMLElement | null;
      if (target && target.closest("input,textarea,select,[contenteditable=true]")) return;
      const key = e.key;
      if ((key === " " || key === "PageDown") && !e.repeat) {
        e.preventDefault();
        if (phase === "idle") start();
        else if (phase === "spinning") stop();
      } else if (key === "Enter" && !e.repeat) {
        e.preventDefault();
        if (phase === "idle") start();
        else if (phase === "result") answer();
      } else if ((e.ctrlKey || e.metaKey) && key.toLowerCase() === "z") {
        e.preventDefault();
        undo();
      } else if (key === "PageUp") {
        e.preventDefault();
        undo();
      } else if (key === "ArrowLeft" || (key.toLowerCase() === "s" && !e.ctrlKey && !e.metaKey && !e.altKey)) {
        e.preventDefault();
        skip();
      } else if (key.toLowerCase() === "f" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        toggleFullscreen();
      } else if (key === "?") {
        setHelp(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const onStageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("button,a")) return;
    if (phase === "idle") start();
    else if (phase === "spinning") stop();
  };

  const progress = served.length;
  const displayName = phase === "spinning" ? rolling : phase === "result" ? current?.name ?? "" : "准备开始";

  return (
    <div className="page rollcall-page">
      <div className="roll-top">
        <div className="roll-progress">
          <div className="progress-label">
            <span>本轮</span>
            <strong>{progress} / {students.length}</strong>
          </div>
          <div className="progress-track">
            <span style={{ width: `${progressPercent(progress, students.length)}%` }} />
          </div>
        </div>
        <div className="roll-modes">
          <div className="segmented">
            <button className={mode === "no-repeat" ? "active" : ""} onClick={() => { clearTimers(); revealing.current = false; setMode("no-repeat"); setPhase("idle"); setCurrent(null); setSecondsLeft(0); }}>本轮不重复</button>
            <button className={mode === "random" ? "active" : ""} onClick={() => { clearTimers(); revealing.current = false; setMode("random"); setPhase("idle"); setCurrent(null); setSecondsLeft(0); }}>完全随机</button>
          </div>
          <button className="icon-btn" onClick={toggleFullscreen} aria-label="全屏">
            {fullscreen ? <Minimize size={21} /> : <Maximize size={21} />}
          </button>
          <button className="icon-btn" onClick={() => setHelp(true)} aria-label="快捷键帮助">
            <Keyboard size={21} />
          </button>
          <button className="icon-btn" onClick={() => setAskEnd(true)} aria-label="结束本轮" disabled={!sessionId}>
            <Flag size={21} />
          </button>
        </div>
      </div>

      {recovery && (
        <div className="recovery" role="status">
          <Sparkles size={18} />
          <span>上次本轮还没结束，已恢复 {initialPicked.length} 位同学的记录。</span>
          <button className="text-btn" onClick={() => setRecovery(false)}>继续</button>
          <button className="text-btn muted" onClick={() => finish()}>结束并存档</button>
        </div>
      )}

      <div className={`roll-main ${railOpen ? "" : "rail-closed"}`}>
        <div className="stage-col">
          <div
            className={`roll-stage phase-${phase}`}
            data-testid="roll-stage"
            data-phase={phase}
            onClick={onStageClick}
            role="button"
            tabIndex={-1}
            aria-label="开始或停止抽人"
          >
            <div className="stage-kicker">
              {phase === "result"
                ? "请回答"
                : phase === "spinning"
                  ? `正在抽取${secondsLeft > 0 ? ` · ${secondsLeft} 秒` : ""}`
                  : "随机点名"}
            </div>
            <div key={`${phase}-${resultNonce}`} className={`stage-name name-${phase}`} data-testid="roll-name">
              {displayName}
            </div>
            <div className="stage-sub">
              {phase === "idle" && (students.length ? `按空格开始，${spinSeconds} 秒后自动停` : "还没有名单，先去添加学生")}
              {phase === "spinning" && `${spinSeconds} 秒后自动停 · 按空格可提前停`}
              {phase === "result" && "回车记为已答 · ← 换一个"}
            </div>
            {phase === "result" && (
              <span className="stage-seal" aria-hidden="true">点名</span>
            )}
          </div>

          <div className="roll-controls">
            {phase === "idle" && (
              <button className="btn btn-primary btn-xl" onClick={start} disabled={busy || students.length === 0}>
                {students.length === 0 ? "先导入名单" : "开始抽人"} <span className="keycap">空格</span>
              </button>
            )}
            {phase === "spinning" && (
              <button className="btn btn-stop btn-xl" onClick={stop}>
                停 <span className="keycap">空格</span>
              </button>
            )}
            {phase === "result" && (
              <div className="result-actions">
                <button className="btn btn-primary btn-lg" onClick={answer} disabled={busy}>
                  <Check size={20} /> 已答，下一位 <span className="keycap">↵</span>
                </button>
                <button className="btn btn-secondary btn-lg" onClick={skip}>
                  <SkipForward size={19} /> 换一个 <span className="keycap">←</span>
                </button>
                <button className="btn btn-ghost" onClick={undo} disabled={busy}>
                  <Undo2 size={18} /> 撤销
                </button>
              </div>
            )}
            {students.length === 0 && (
              <button className="text-btn" onClick={onGoRoster}>去导入名单</button>
            )}
          </div>

          <div className="roll-foot">
            <span><b>空格</b> 开始 / 提前停</span>
            <span><b>↵</b> 已答</span>
            <span><b>←</b> 换一个</span>
            <span><b>Ctrl+Z</b> 撤销</span>
            <span className="muted">触屏：点舞台开始/停</span>
          </div>
        </div>

        <aside className={`roster-rail ${railOpen ? "" : "collapsed"}`}>
          <button className="rail-toggle" onClick={() => setRailOpen((v) => !v)} aria-label={railOpen ? "收起名单" : "展开名单"}>
            <ChevronRight size={18} />
          </button>
          <div className="rail-head">
            <Users size={18} />
            <strong>本轮名单</strong>
            <span>
              {mode === "no-repeat" ? `${students.length - served.length} 人未抽` : "完全随机"}
            </span>
          </div>
          <div className="rail-grid">
            {students.map((s) => (
              <div
                key={s.id}
                className={`rail-chip ${mode === "no-repeat" && servedSet.has(s.id) ? "picked" : ""} ${current?.id === s.id ? "current" : ""}`}
                title={s.name}
              >
                {s.name}
              </div>
            ))}
          </div>
        </aside>
      </div>

      <Modal
        open={askNew}
        onClose={() => setAskNew(false)}
        title="本轮已经抽完"
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setAskNew(false)}>稍后</button>
            <button className="btn btn-secondary" onClick={() => finish()} disabled={busy}>结束本轮</button>
            <button className="btn btn-primary" onClick={restart} disabled={busy}>重新开始</button>
          </>
        }
      >
        <p>全班 {students.length} 位同学都抽过了。可以重新开一轮，或结束并查看统计。</p>
      </Modal>

      <Modal
        open={askEnd}
        onClose={() => setAskEnd(false)}
        title="结束本轮？"
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setAskEnd(false)}>继续点名</button>
            <button className="btn btn-primary" onClick={() => finish()} disabled={busy}>结束本轮</button>
          </>
        }
      >
        <p>结束后本轮记录会存档，下一轮从头开始；历史记录不会丢失。</p>
      </Modal>

      <Modal
        open={summary !== null}
        onClose={() => setSummary(null)}
        title="本轮结束"
        footer={<button className="btn btn-primary" onClick={() => setSummary(null)}>完成</button>}
      >
        {summary && (
          <div className="summary-grid">
            <div><strong>{summary.totalPicks}</strong><span>抽中次数</span></div>
            <div><strong>{summary.uniqueStudents}</strong><span>去重人数</span></div>
            <div><strong>{summary.totalPicks ? Math.max(1, Math.round((new Date(summary.endedAt).getTime() - new Date(summary.startedAt).getTime()) / 60000)) : 0}</strong><span>用时（分钟）</span></div>
          </div>
        )}
      </Modal>

      <Modal
        open={help}
        onClose={() => setHelp(false)}
        title="快捷键"
        footer={<button className="btn btn-primary" onClick={() => setHelp(false)}>知道了</button>}
      >
        <div className="help-list">
          <div><b>空格</b><span>开始；{spinSeconds} 秒后自动停，按键提前停</span></div>
          <div><b>回车</b><span>已答，下一位</span></div>
          <div><b>← / S</b><span>换一个</span></div>
          <div><b>Ctrl+Z</b><span>撤销上一条</span></div>
          <div><b>PageDown</b><span>同空格（翻页笔）</span></div>
          <div><b>F</b><span>全屏</span></div>
          <div><b>?</b><span>打开本帮助</span></div>
        </div>
      </Modal>
    </div>
  );
}
