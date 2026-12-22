import { useId } from "react";

type Props = {
  /** Full usage sentence, shown in the hover card. */
  summary: string;
  /** "Auto-compression line" sentence, when compression is on. */
  triggerText?: string;
  /** Accessible name of the progress ring. */
  progressLabel: string;
  contextTokens: number;
  /** Model context window; the ring is a real progress bar only when it is known. */
  windowTokens?: number;
  /** Compression threshold, used as the ring's scale when the window is unknown. */
  triggerTokens?: number;
  warning: boolean;
};

const percentOf = (value: number, total: number): number =>
  Math.max(0, Math.min(100, (value / total) * 100));

/**
 * Current-context usage as a small ring. The numbers and the compression line
 * appear in a card on hover or keyboard focus, so the composer footer stays one
 * row high.
 */
export function ComposerContextRing({
  summary,
  triggerText,
  progressLabel,
  contextTokens,
  windowTokens,
  triggerTokens,
  warning,
}: Props): React.JSX.Element {
  const tooltipId = useId();
  const scale = windowTokens ?? triggerTokens;
  const filled = scale ? percentOf(contextTokens, scale) : 0;
  // The compression line is a tick on the ring, only meaningful against the window.
  const tick =
    windowTokens && triggerTokens && triggerTokens < windowTokens
      ? percentOf(triggerTokens, windowTokens)
      : undefined;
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
      {tick !== undefined && (
        <circle
          className="composer-context-meter__ring-trigger"
          cx="10"
          cy="10"
          pathLength={100}
          r="8"
          strokeDasharray="2 100"
          strokeDashoffset={-(tick - 1)}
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
      {windowTokens !== undefined ? (
        <span
          aria-label={progressLabel}
          aria-valuemax={windowTokens}
          aria-valuemin={0}
          aria-valuenow={Math.min(contextTokens, windowTokens)}
          className="composer-context-meter__track"
          role="progressbar"
        >
          {ring}
        </span>
      ) : (
        <span className="composer-context-meter__track">{ring}</span>
      )}
      <span className="composer-context-meter__tooltip" id={tooltipId} role="tooltip">
        <span className="composer-context-meter__summary">{summary}</span>
        {triggerText && <span className="composer-context-meter__trigger-text">{triggerText}</span>}
      </span>
    </div>
  );
}
