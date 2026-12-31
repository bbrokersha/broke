import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";

/** Tell the opened model which part the panel is working on (null: none). */
export function focusPart(node: string | null) {
  window.dispatchEvent(new CustomEvent("broke-focus", { detail: node }));
}

/**
 * One block of the technical panel: index, title, the value last read from the
 * device and an explicit read action. Pointer or keyboard focus inside it
 * highlights the matching part of the opened model.
 */
export function ConsoleModule({
  index,
  title,
  value,
  unit,
  part,
  readLabel,
  onRead,
  disabled,
  children,
}: {
  index: string;
  title: string;
  value?: ReactNode;
  unit?: string;
  part: string;
  readLabel?: string;
  onRead?: () => void;
  disabled?: boolean;
  children?: ReactNode;
}) {
  return (
    <section
      className="console-module"
      aria-label={title}
      data-empty={value === undefined || value === null ? "" : undefined}
      onPointerEnter={() => focusPart(part)}
      onPointerLeave={() => focusPart(null)}
      onFocus={() => focusPart(part)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null))
          focusPart(null);
      }}
    >
      <header className="module-head">
        <span className="module-index">{index}</span>
        <h3>{title}</h3>
        {onRead && (
          <button
            type="button"
            className="module-read"
            aria-label={readLabel}
            disabled={disabled}
            onClick={onRead}
          >
            Read
          </button>
        )}
      </header>
      <p className="module-value">
        {value ?? <span className="module-unread">— not read</span>}
        {value !== undefined && value !== null && unit && <small>{unit}</small>}
      </p>
      {children}
    </section>
  );
}

export type SegmentOption<T extends number> = {
  value: T;
  label: ReactNode;
  name: string;
  note?: ReactNode;
  /** The value currently stored on the device. */
  live?: boolean;
  /** Visual weight 0…1 drawn as a bar under the option. */
  level?: number;
  disabled?: boolean;
};

/** Radio group drawn as a segmented strip; arrow keys move the selection. */
export function Segmented<T extends number>({
  label,
  options,
  value,
  onChange,
  disabled,
  columns,
}: {
  label: string;
  options: SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
  columns?: number;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const enabled = options
    .map((o, i) => ({ o, i }))
    .filter(({ o }) => !o.disabled);
  const selected = options.findIndex((o) => o.value === value);
  const move = (event: KeyboardEvent, i: number) => {
    const step =
      event.key === "ArrowRight" || event.key === "ArrowDown"
        ? 1
        : event.key === "ArrowLeft" || event.key === "ArrowUp"
          ? -1
          : 0;
    if (!step || !enabled.length) return;
    event.preventDefault();
    const at = enabled.findIndex((e) => e.i === i);
    const next = enabled[(at + step + enabled.length) % enabled.length];
    onChange(next.o.value);
    refs.current[next.i]?.focus();
  };
  return (
    <div
      role="radiogroup"
      aria-label={label}
      aria-disabled={disabled || undefined}
      className="segmented"
      style={{ ["--columns" as string]: columns ?? options.length }}
    >
      {options.map((option, i) => {
        const checked = option.value === value;
        const focusable =
          checked || (selected < 0 && i === (enabled[0]?.i ?? 0));
        return (
          <button
            key={option.value}
            ref={(element) => {
              refs.current[i] = element;
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            aria-label={option.name}
            tabIndex={focusable ? 0 : -1}
            disabled={disabled || option.disabled}
            className={option.live ? "is-live" : undefined}
            style={
              option.level === undefined
                ? undefined
                : { ["--level" as string]: option.level }
            }
            onClick={() => onChange(option.value)}
            onKeyDown={(event) => move(event, i)}
          >
            <span className="segment-label">{option.label}</span>
            {option.note && <small>{option.note}</small>}
          </button>
        );
      })}
    </div>
  );
}

/** Pending change: from the device value to the chosen one, plus Apply. */
export function ApplyRow({
  from,
  to,
  label,
  changed,
  busy,
  onApply,
}: {
  from: ReactNode;
  to: ReactNode;
  label: string;
  /** A valid value that differs from the device. */
  changed: boolean;
  busy: boolean;
  onApply: () => void;
}) {
  return (
    <div className="apply-row" data-changed={changed ? "" : undefined}>
      <span className="apply-diff">
        {changed ? (
          <>
            {from} <span aria-hidden="true">→</span> <b>{to}</b>
          </>
        ) : (
          "No pending change"
        )}
      </span>
      <button
        type="button"
        className="apply-button"
        disabled={busy || !changed}
        onClick={onApply}
      >
        {label}
      </button>
    </div>
  );
}

/** Sends something the device never reports back, and says so. */
export function SendRow({
  label,
  busy,
  onSend,
}: {
  label: string;
  busy: boolean;
  onSend: () => void;
}) {
  return (
    <div className="apply-row">
      <span className="apply-diff">Not confirmed by the device</span>
      <button
        type="button"
        className="apply-button"
        disabled={busy}
        onClick={onSend}
      >
        {label}
      </button>
    </div>
  );
}

/** One setting chosen from a short list: segments plus Apply. */
export function Choice({
  index,
  title,
  part,
  current,
  options,
  show,
  label,
  busy,
  onApply,
  columns = Math.min(options.length, 4),
}: {
  index: number;
  title: string;
  part: string;
  current: number;
  options: number[];
  show: (v: number) => string;
  label: string;
  busy: boolean;
  onApply: (v: number) => void;
  /** Fewer for long option names. */
  columns?: number;
}) {
  const [picked, setPicked] = useState(current);
  useEffect(() => setPicked(current), [current]);
  return (
    <ConsoleModule
      index={String(index).padStart(2, "0")}
      title={title}
      part={part}
      value={show(current)}
    >
      <Segmented
        label={title}
        columns={columns}
        value={picked}
        disabled={busy}
        onChange={setPicked}
        options={options.map((v) => ({
          value: v,
          label: show(v),
          name: `${title} ${show(v)}`,
          live: v === current,
        }))}
      />
      <ApplyRow
        from={show(current)}
        to={show(picked)}
        label={label}
        changed={picked !== current}
        busy={busy}
        onApply={() => onApply(picked)}
      />
    </ConsoleModule>
  );
}
