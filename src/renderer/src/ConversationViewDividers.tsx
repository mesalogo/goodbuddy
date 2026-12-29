import { useEffect, useEffectEvent, useRef } from "react";
import { useTranslation } from "react-i18next";
import {
  conversationViewDividerRange,
  equalizeConversationViewSplit,
  measureConversationViewLayout,
  moveConversationViewDivider,
  type ConversationViewDirection,
  type ConversationViewDivider,
  type ConversationViewNode,
  type ConversationViewSize,
} from "./conversation-view-layout";

/** Reach of a crossing and of snapping, in pixels. */
const reachPx = 6;
const keyboardStepPx = 16;

type DragSession = {
  pointerId: number;
  origin: ConversationViewNode;
  targets: ConversationViewDivider[];
  bounds: DOMRect;
  frame?: number;
  point?: { x: number; y: number };
};

const percent = (value: number): string => `${value * 100}%`;

/** The dividers under a pointer: one on a line, several where lines cross. */
export function conversationViewDividersAt(
  dividers: readonly ConversationViewDivider[],
  point: { x: number; y: number },
  panel: ConversationViewSize,
): ConversationViewDivider[] {
  return dividers.filter(({ direction, position, bounds }) => {
    const horizontal = direction === "horizontal";
    const across = horizontal ? point.x - position * panel.width : point.y - position * panel.height;
    const along = horizontal ? point.y : point.x;
    const start = horizontal ? bounds.y * panel.height : bounds.x * panel.width;
    const length = horizontal ? bounds.height * panel.height : bounds.width * panel.width;
    return Math.abs(across) <= reachPx && along >= start - reachPx && along <= start + length + reachPx;
  });
}

/** Moves the targets to a point, lining up with other dividers nearby. */
export function dragConversationViewDividers(
  origin: ConversationViewNode,
  targets: readonly ConversationViewDivider[],
  point: { x: number; y: number },
  panel: ConversationViewSize,
): ConversationViewNode {
  const moving = new Set(targets.map(target => target.key));
  const others = measureConversationViewLayout(origin).dividers.filter(divider => !moving.has(divider.key));
  const positionOn = (direction: ConversationViewDirection): number => {
    const pixels = direction === "horizontal" ? panel.width : panel.height;
    const position = (direction === "horizontal" ? point.x : point.y) / pixels;
    const nearest = others
      .filter(divider => divider.direction === direction)
      .map(divider => divider.position)
      .sort((left, right) => Math.abs(left - position) - Math.abs(right - position))[0];
    return nearest !== undefined && Math.abs(nearest - position) * pixels <= reachPx ? nearest : position;
  };
  return targets.reduce((layout, target) =>
    moveConversationViewDivider(layout, target.key, positionOn(target.direction), panel), origin);
}

export function ConversationViewDividers({ layout, panel, onChange }: {
  layout: ConversationViewNode;
  panel: ConversationViewSize;
  onChange: (layout: ConversationViewNode) => void;
}): React.JSX.Element {
  const { t } = useTranslation("app");
  const { dividers } = measureConversationViewLayout(layout);
  const sessionRef = useRef<DragSession | undefined>(undefined);

  const apply = (session: DragSession): void => {
    session.frame = undefined;
    if (session.point) onChange(dragConversationViewDividers(session.origin, session.targets, session.point, session.bounds));
  };
  const end = (restore: boolean): void => {
    const session = sessionRef.current;
    if (!session) return;
    sessionRef.current = undefined;
    if (session.frame !== undefined) {
      cancelAnimationFrame(session.frame);
      if (!restore) apply(session);
    }
    if (restore) onChange(session.origin);
  };
  const onKeyDown = useEffectEvent((event: KeyboardEvent): void => {
    if (event.key !== "Escape" || !sessionRef.current) return;
    event.preventDefault();
    event.stopPropagation();
    end(true);
  });
  useEffect(() => {
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      const frame = sessionRef.current?.frame;
      if (frame !== undefined) cancelAnimationFrame(frame);
      sessionRef.current = undefined;
    };
  }, []);

  const pointIn = (event: React.PointerEvent, bounds: DOMRect): { x: number; y: number } =>
    ({ x: event.clientX - bounds.left, y: event.clientY - bounds.top });

  return <>{dividers.map(divider => {
    const horizontal = divider.direction === "horizontal";
    const range = conversationViewDividerRange(layout, divider, panel);
    const pixels = horizontal ? panel.width : panel.height;
    const moveTo = (position: number): void => onChange(moveConversationViewDivider(layout, divider.key, position, panel));
    return (
      <div
        aria-disabled={range ? undefined : true}
        aria-label={t(horizontal ? "conversationViewPanel.resizeWidth" : "conversationViewPanel.resizeHeight")}
        aria-orientation={horizontal ? "vertical" : "horizontal"}
        aria-valuemax={Math.round((range?.maximum ?? divider.position) * 100)}
        aria-valuemin={Math.round((range?.minimum ?? divider.position) * 100)}
        aria-valuenow={Math.round(divider.position * 100)}
        className={`conversation-view-divider conversation-view-divider--${divider.direction}`}
        key={divider.key}
        onDoubleClick={() => onChange(equalizeConversationViewSplit(layout, divider, panel))}
        onKeyDown={(event) => {
          if (event.altKey || event.ctrlKey || event.metaKey || !range) return;
          const step = keyboardStepPx / pixels;
          const position = event.key === (horizontal ? "ArrowLeft" : "ArrowUp") ? divider.position - step
            : event.key === (horizontal ? "ArrowRight" : "ArrowDown") ? divider.position + step
              : event.key === "Home" ? range.minimum
                : event.key === "End" ? range.maximum : undefined;
          if (position === undefined) return;
          event.preventDefault();
          moveTo(position);
        }}
        onLostPointerCapture={() => end(false)}
        onPointerCancel={() => end(true)}
        onPointerDown={(event) => {
          const bounds = event.currentTarget.parentElement?.getBoundingClientRect();
          if (event.button !== 0 || !bounds) return;
          event.preventDefault();
          event.currentTarget.focus({ preventScroll: true });
          event.currentTarget.setPointerCapture(event.pointerId);
          const crossing = conversationViewDividersAt(dividers, pointIn(event, bounds), bounds);
          sessionRef.current = {
            pointerId: event.pointerId,
            origin: layout,
            bounds,
            targets: crossing.some(item => item.key === divider.key) ? crossing : [divider],
          };
        }}
        onPointerMove={(event) => {
          const session = sessionRef.current;
          if (!session) {
            const bounds = event.currentTarget.parentElement?.getBoundingClientRect();
            const near = bounds ? conversationViewDividersAt(dividers, pointIn(event, bounds), bounds) : [];
            event.currentTarget.dataset.crossing = String(near.some(item => item.direction !== divider.direction));
            return;
          }
          if (session.pointerId !== event.pointerId) return;
          session.point = pointIn(event, session.bounds);
          session.frame ??= requestAnimationFrame(() => apply(session));
        }}
        onPointerUp={() => end(false)}
        role="separator"
        style={horizontal
          ? { left: percent(divider.position), top: percent(divider.bounds.y), height: percent(divider.bounds.height) }
          : { top: percent(divider.position), left: percent(divider.bounds.x), width: percent(divider.bounds.width) }}
        tabIndex={0}
        title={t("conversationViewPanel.resizeHint")}
      />
    );
  })}</>;
}
