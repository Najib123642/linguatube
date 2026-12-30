/** Small shared pieces of the One UI look: sheets, switches, segmented choices, digits, toasts. */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useI18n } from "../contexts/I18nContext";
import Icon, { type IconName } from "./Icon";

/** Persian digits in the Persian interface. */
export function useNum(): (x: string | number) => string {
  const { lang } = useI18n();
  return (x) => (lang === "fa" ? String(x).replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]) : String(x));
}

/** "{n} videos" with the number filled in. */
export const fill = (text: string, values: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (_, k) => String(values[k] ?? ""));

export function IconButton({ icon, label, onClick, size = 22, className = "ib", pressed }: {
  icon: IconName; label: string; onClick: () => void; size?: number; className?: string; pressed?: boolean;
}) {
  return (
    <button type="button" className={className} onClick={onClick} aria-label={label} title={label} aria-pressed={pressed}>
      <Icon name={icon} size={size} />
    </button>
  );
}

/** Pull a panel down with a finger to close it (only when what is under the finger is scrolled to its top). */
function usePullDown(ref: React.RefObject<HTMLDivElement | null>, open: boolean, onClose: () => void) {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const el = ref.current;
    if (!open || !el) return;
    let from: { x: number; y: number } | null = null;
    let by = 0;
    const start = (e: TouchEvent) => {
      from = null;
      by = 0;
      if (e.touches.length !== 1) return;
      for (let n = e.target as HTMLElement | null; n && n !== el; n = n.parentElement) {
        if (n.scrollTop > 0 || n.tagName === "TEXTAREA" || (n as HTMLInputElement).type === "range") return;
      }
      from = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    };
    const move = (e: TouchEvent) => {
      if (!from) return;
      const dy = e.touches[0].clientY - from.y;
      if (!by && (dy < 8 || dy < Math.abs(e.touches[0].clientX - from.x))) {
        if (dy < -8) from = null; // scrolling up through the content
        return;
      }
      by = Math.max(0, dy);
      if (e.cancelable) e.preventDefault();
      el.style.transition = "none";
      el.style.transform = `translateY(${by}px)`;
    };
    const end = () => {
      if (!from) return;
      from = null;
      el.style.transition = "transform .2s";
      if (by > 80) {
        el.style.transform = "translateY(110%)";
        setTimeout(() => close.current(), 150);
      } else el.style.transform = "";
      by = 0;
    };
    el.addEventListener("touchstart", start, { passive: true });
    el.addEventListener("touchmove", move, { passive: false });
    el.addEventListener("touchend", end);
    el.addEventListener("touchcancel", end);
    return () => {
      el.removeEventListener("touchstart", start);
      el.removeEventListener("touchmove", move);
      el.removeEventListener("touchend", end);
      el.removeEventListener("touchcancel", end);
    };
  }, [ref, open]);
}

export function Sheet({ open, title, onClose, children, className = "", top, modal = true }: {
  open: boolean; title?: ReactNode; onClose: () => void; children: ReactNode;
  className?: string; top?: number;
  /** false: no dimming, what is above stays usable (the video, while reading the text). */
  modal?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  usePullDown(ref, open, onClose);
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      before?.focus?.();
    };
    // onClose changes on every render of the parent; re-running would steal focus from inputs
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  if (!open) return null;
  return (
    <>
      {modal && <div className="scrim" onClick={onClose} role="presentation" />}
      <div className={`sheet ${className}`} style={top === undefined ? undefined : { top }} role="dialog" aria-modal={modal} tabIndex={-1} ref={ref}>
        <i className="grab" aria-hidden="true" />
        {title && <h3>{title}</h3>}
        <div className="sheet-body">{children}</div>
      </div>
    </>
  );
}

export function Item({ icon, label, note, onClick, danger, on }: {
  icon: IconName; label: ReactNode; note?: ReactNode; onClick: () => void; danger?: boolean; on?: boolean;
}) {
  return (
    <button type="button" className={`item${danger ? " danger" : ""}${on ? " on" : ""}`} onClick={onClick} aria-pressed={on}>
      <Icon name={icon} size={20} />
      <span className="item-text">
        <span>{label}</span>
        {note && <small>{note}</small>}
      </span>
    </button>
  );
}

export function Switch({ on, label, onChange }: { on: boolean; label: string; onChange: (v: boolean) => void }) {
  return (
    <button type="button" className={`switch${on ? " on" : ""}`} role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}>
      <i />
    </button>
  );
}

export function Line({ label, note, children }: { label: ReactNode; note?: ReactNode; children: ReactNode }) {
  return (
    <div className="opt">
      <span>
        {label}
        {note && <small>{note}</small>}
      </span>
      {children}
    </div>
  );
}

export function Seg<T extends string | number>({ options, value, onChange, label }: {
  options: [T, string][]; value: T; onChange: (v: T) => void; label: string;
}) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map(([v, l]) => (
        <button type="button" key={v} role="radio" aria-checked={v === value} className={v === value ? "on" : ""} onClick={() => onChange(v)}>
          {l}
        </button>
      ))}
    </div>
  );
}

/** A message that goes away by itself. */
export function useToast(): [string, (text: string) => void] {
  const [text, setText] = useState("");
  const timer = useRef(0);
  const show = useRef((t: string) => {
    window.clearTimeout(timer.current);
    setText(t);
    timer.current = window.setTimeout(() => setText(""), 2600);
  });
  return [text, show.current];
}

/** A page with a tall title that folds into the bar as you scroll. */
export function Page({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  const [small, setSmall] = useState(false);
  return (
    <section className={`scr on page${small ? " small" : ""}`}>
      <div className="mini" aria-hidden="true">
        <b>{title}</b>
      </div>
      <div className="scroll" onScroll={(e) => setSmall(e.currentTarget.scrollTop > 46)}>
        <div className="big-title">
          <h2>{title}</h2>
          {sub && <p>{sub}</p>}
        </div>
        {children}
      </div>
    </section>
  );
}
