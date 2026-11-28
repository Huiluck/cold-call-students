import { Modal } from "../components/Modal";

export const SPIN_MIN = 2;
export const SPIN_MAX = 10;
export const SPIN_DEFAULT = 5;

export function SettingsDialog({
  open,
  spinSeconds,
  onSpinSeconds,
  autoNext,
  onAutoNext,
  onClose,
}: {
  open: boolean;
  spinSeconds: number;
  onSpinSeconds: (value: number) => void;
  autoNext: boolean;
  onAutoNext: (value: boolean) => void;
  onClose: () => void;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="设置"
      footer={<button className="btn btn-primary" onClick={onClose}>完成</button>}
    >
      <div className="setting-row">
        <div>
          <strong>滚动时长</strong>
          <p>按空格开始后，滚动多少秒自动揭晓。</p>
        </div>
        <span className="spin-value">{spinSeconds} 秒</span>
      </div>

      <input
        className="range"
        type="range"
        min={SPIN_MIN}
        max={SPIN_MAX}
        step={1}
        value={spinSeconds}
        onChange={(e) => onSpinSeconds(Number(e.target.value))}
        aria-label="滚动时长（秒）"
      />
      <div className="range-marks">
        <span>{SPIN_MIN} 秒</span>
        <span>{SPIN_DEFAULT} 秒（默认）</span>
        <span>{SPIN_MAX} 秒</span>
      </div>

      <div className="setting-actions">
        <button
          className="btn btn-secondary"
          onClick={() => onSpinSeconds(SPIN_DEFAULT)}
          disabled={spinSeconds === SPIN_DEFAULT}
        >
          恢复默认
        </button>
      </div>

      <p className="hint">
        滚动期间按空格（或点舞台）可以提前停；揭晓后按回车记为「已答」。
      </p>

      <div className="setting-divider" />

      <div className="setting-row">
        <div>
          <strong>答完自动抽下一位</strong>
          <p>点「已答，下一位」或按回车后，不等停，直接开始下一轮滚动。</p>
        </div>
        <button
          className={`switch ${autoNext ? "on" : ""}`}
          role="switch"
          aria-checked={autoNext}
          aria-label="答完自动抽下一位"
          onClick={() => onAutoNext(!autoNext)}
        >
          <span />
        </button>
      </div>
    </Modal>
  );
}
