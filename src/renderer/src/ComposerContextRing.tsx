import { useId } from "react";

type Props = {
  /** Full usage sentence, shown in the hover card. */
  summary: string;
  /** "Auto-compression line" sentence, when compression is on. */
  triggerText?: string;
  /** Accessible name of the progress ring. */
  progressLabel: string;
  contextTokens: number;
  /** Model context window, the scale when auto-compression is off. */
  windowTokens?: number;
  /** Auto-compression line; when set, the ring fills toward it (100% = compaction). */
  triggerTokens?: number;
};

/** Share of the scale at which the ring switches to the warning colour. */
const warningPercent = 90;

/**
 * Current-context usage as a small percentage ring, like other agent tools
 * show it. With auto-compression on, the ring measures the way to the
 * compression line; otherwise it measures the model window. The token numbers
 * appear in a card on hover or keyboard focus, so the footer stays one row high.
 */
export function ComposerContextRing({
  summary,
  triggerText,
  progressLabel,
  contextTokens,
  windowTokens,
  triggerTokens,
}: Props): React.JSX.Element {
  const tooltipId = useId();
  const scale = triggerTokens ?? windowTokens;
  // Past the compression line the number keeps counting; the ring stays full.
  const percent =
    scale === undefined ? undefined : Math.round((contextTokens / scale) * 100);
  const filled = percent === undefined ? 0 : Math.max(0, Math.min(100, percent));
  const warning = percent !== undefined && percent >= warningPercent;
  const ring = (
    <svg aria-hidden="true" className="composer-context-meter__ring" viewBox="0 0 20 20">
      <circle className="composer-context-meter__ring-track" cx="10" cy="10" pathLength={100} r="8" />
      {filled > 0 && (
        <circle
          className="composer-context-meter__ring-fill"
          cx="10"
          cy="10"
          pathLength={100}
          r="8"
          strokeDasharray={`${filled} 100`}
        />
      )}
    </svg>
  );
  return (
    <div
      aria-describedby={tooltipId}
      className={`composer-context-meter${warning ? " composer-context-meter--warning" : ""}`}
      tabIndex={0}
    >
      {scale !== undefined ? (
        <span
          aria-label={progressLabel}
          aria-valuemax={scale}
          aria-valuemin={0}
          aria-valuenow={Math.min(contextTokens, scale)}
          className="composer-context-meter__track"
          role="progressbar"
        >
          {ring}
        </span>
      ) : (
        <span className="composer-context-meter__track">{ring}</span>
      )}
      {percent !== undefined && (
        <span aria-hidden="true" className="composer-context-meter__percent">
          {percent}%
        </span>
      )}
      <span className="composer-context-meter__tooltip" id={tooltipId} role="tooltip">
        <span className="composer-context-meter__summary">{summary}</span>
        {triggerText && <span className="composer-context-meter__trigger-text">{triggerText}</span>}
      </span>
    </div>
  );
}
