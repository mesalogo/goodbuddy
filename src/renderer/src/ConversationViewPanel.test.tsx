import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useEffect, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Conversation } from "./chat-conversation";
import { createComposerDraftStore } from "./composer-draft-store";
import { createConversationStore } from "./conversation-store";
import { orderConversationViewItems, type ConversationViewStatuses } from "./conversation-view-items";
import {
  conversationViewBoundIds,
  conversationViewLeaves,
  createConversationViewPreset,
  measureConversationViewLayout,
} from "./conversation-view-layout";
import { createConversationViewPanelStore, type ConversationViewPanelStore } from "./conversation-view-panel-store";
import {
  ConversationViewDividers,
  conversationViewDividersAt,
  dragConversationViewDividers,
} from "./ConversationViewDividers";
import { ConversationViewPanel } from "./ConversationViewPanel";
import type { ConversationViewProject } from "./ConversationViewPicker";
import { createLiveMessageStore } from "./live-message-store";

const always = (): boolean => true;
const conversations = createConversationStore(["a", "b", "c", "d"].map(id =>
  ({ id, title: `Title ${id}`, updatedAt: 0, messages: [], projectId: "p" }) as unknown as Conversation), createLiveMessageStore());
const mounted = vi.fn();
const onActivate = vi.fn();
const onStop = vi.fn();
const onOptions = vi.fn();
const onNewConversation = vi.fn();
let store: ConversationViewPanelStore;
let drafts: ReturnType<typeof createComposerDraftStore>;

const bound = (): string[] => conversationViewBoundIds(store.getState().layout);
const leafId = (index: number): string => conversationViewLeaves(store.getState().layout)[index]!.id;
const cell = (index: number): HTMLElement => document.querySelector<HTMLElement>(`[data-leaf="${leafId(index)}"]`)!;
const activeTitles = (): (string | undefined)[] =>
  [...document.querySelectorAll('[data-active="true"] strong')].map(element => element.textContent ?? undefined);

function Body({ id }: { id: string }): React.JSX.Element {
  useEffect(() => { mounted(id); }, [id]);
  return <button type="button">{`Body ${id}`}</button>;
}

function Panel({ running = [], busy = running, projects = [{ id: "p", name: "Project", local: true }] }: {
  running?: string[];
  busy?: string[];
  projects?: ConversationViewProject[];
}): React.JSX.Element {
  const [activeId, setActiveId] = useState("a");
  const statuses: ConversationViewStatuses = {
    attention: new Set(), running: new Set(running), failed: new Set(), completed: new Set(),
  };
  return (
    <div data-testid="viewport">
      <ConversationViewPanel
        activeId={activeId}
        activeProjectId="p"
        busyIds={new Set(busy)}
        conversationStore={conversations}
        drafts={drafts}
        listItems={() => orderConversationViewItems(conversations.getState(), statuses, "New")}
        onActivate={(id, focusComposer) => {
          onActivate(id, focusComposer);
          setActiveId(id);
          store.place(id);
        }}
        onNewConversation={onNewConversation}
        onStop={onStop}
        projects={projects}
        renderConversation={id => <Body id={id} />}
        shown
        statuses={statuses}
        store={store}
      />
      <div className="composer-wrap"><button className="composer__more" onClick={() => onOptions(activeId)} type="button" /></div>
    </div>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  drafts = createComposerDraftStore();
  store = createConversationViewPanelStore({ getItem: () => null, setItem: () => undefined });
  store.setSize({ width: 1200, height: 800 });
  store.open(["a", "b"], always);
});
afterEach(cleanup);

describe("ConversationViewPanel", () => {
  it("lays the composer over the active cell and previews the drafts of the others", () => {
    drafts.set("b", "first line\nsecond line");
    render(<Panel running={["b"]} />);
    expect(activeTitles()).toEqual(["Title a"]);
    const viewport = screen.getByTestId("viewport");
    expect(viewport.firstElementChild).toHaveAttribute("data-composer", "placed");
    expect(viewport.style.getPropertyValue("--conversation-view-width")).toBe("600px");
    expect(within(cell(0)).queryByRole("button", { name: "输入消息" })).toBeNull();

    fireEvent.click(within(cell(1)).getByRole("button", { name: "停止生成" }));
    expect(onStop).toHaveBeenCalledExactlyOnceWith("b");
    fireEvent.click(within(cell(1)).getByRole("button", { name: "first line" }));
    expect(onActivate).toHaveBeenLastCalledWith("b", true);
    expect(activeTitles()).toEqual(["Title b"]);
    expect(viewport.style.getPropertyValue("--conversation-view-left")).toBe("600px");
  });

  it("opens the options of another cell with one click, once the composer is there", () => {
    render(<Panel />);
    fireEvent.click(within(cell(1)).getByRole("button", { name: "添加内容和选项" }));
    expect(onActivate).toHaveBeenCalledExactlyOnceWith("b", false);
    expect(onOptions).toHaveBeenCalledExactlyOnceWith("b");
    fireEvent.click(screen.getByRole("button", { name: "Body a" }));
    expect(onOptions).toHaveBeenCalledOnce();
  });

  it("activates a cell by a click in its conversation without moving the focus to the input", () => {
    render(<Panel />);
    fireEvent.click(screen.getByRole("button", { name: "Body a" }));
    expect(onActivate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Body b" }));
    expect(onActivate).toHaveBeenCalledExactlyOnceWith("b", false);
  });

  it("does not remount a conversation when the layout changes or a cell is enlarged", () => {
    render(<Panel />);
    expect(mounted).toHaveBeenCalledTimes(2);
    act(() => store.applyPreset(3, 3));
    act(() => { store.split(leafId(0), "vertical"); });
    fireEvent.click(within(cell(0)).getByRole("button", { name: "放大" }));
    expect(cell(1)).toHaveAttribute("inert");
    expect(screen.queryAllByRole("separator")).toEqual([]);
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(store.getState().maximizedLeafId).toBeUndefined();
    expect(mounted).toHaveBeenCalledTimes(2);
  });

  it("lets the user pick a conversation for an empty cell", () => {
    render(<Panel />);
    fireEvent.click(within(cell(3)).getByRole("button", { name: "添加会话" }));
    const picker = screen.getByRole("dialog", { name: "选择会话" });
    expect(within(picker).getByRole("button", { name: /Title a/u })).toHaveTextContent("已在面板中");
    fireEvent.change(within(picker).getByRole("searchbox"), { target: { value: "title d" } });
    expect(within(picker).queryByRole("button", { name: /Title c/u })).toBeNull();
    fireEvent.click(within(picker).getByRole("button", { name: /Title d/u }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(conversationViewLeaves(store.getState().layout)[3]!.conversationId).toBe("d");
    expect(activeTitles()).toEqual(["Title d"]);
  });

  it("starts a new conversation from an empty cell", () => {
    render(<Panel />);
    fireEvent.click(within(cell(2)).getByRole("button", { name: "添加会话" }));
    fireEvent.click(screen.getByRole("button", { name: /新建对话/u }));
    expect(onNewConversation).toHaveBeenCalledExactlyOnceWith("p");
    expect(store.getState().focusedLeafId).toBe(leafId(2));
  });

  it("asks before a full panel changes, and cancelling returns to the focused cell", () => {
    store.applyPreset(1, 2);
    store.setSize({ width: 600, height: 400 });
    render(<Panel />);
    act(() => { store.place("c"); });
    const choice = screen.getByRole("dialog", { name: "面板已满" });
    expect(within(choice).getByRole("button", { name: "左右分割" })).toBeDisabled();
    expect(within(choice).getByRole("button", { name: "左右分割" })).toHaveAttribute("title", "这一格宽度不够");
    fireEvent.keyDown(choice, { key: "Escape" });
    expect(bound()).toEqual(["a", "b"]);
    expect(onActivate).toHaveBeenLastCalledWith("a", true);

    act(() => { store.place("c"); });
    fireEvent.click(screen.getByRole("button", { name: "上下分割" }));
    expect(bound()).toEqual(["a", "c", "b"]);
    act(() => { store.place("d"); });
    fireEvent.click(screen.getByRole("button", { name: "替换当前格" }));
    expect(bound()).toEqual(["a", "d", "b"]);
    expect(activeTitles()).toEqual(["Title d"]);
  });

  it("only moves the question while a conversation waits for a cell", () => {
    store.applyPreset(1, 2);
    render(<Panel />);
    act(() => { store.place("c"); });
    expect(cell(0)).toContainElement(screen.getByRole("dialog", { name: "面板已满" }));
    fireEvent.click(screen.getByRole("button", { name: "Body b" }));
    expect(cell(1)).toContainElement(screen.getByRole("dialog", { name: "面板已满" }));
    fireEvent.keyDown(document.body, { key: "ArrowLeft", altKey: true });
    expect(cell(0)).toContainElement(screen.getByRole("dialog", { name: "面板已满" }));
    expect(onActivate).not.toHaveBeenCalled();
    fireEvent.click(within(cell(1)).getByRole("button", { name: /^Title b/u }));
    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    expect(onActivate).toHaveBeenCalledExactlyOnceWith("b", true);
    expect(store.getState().removedIds).toEqual(["c"]);
  });

  it("keeps the focus in the panel when the focused button goes away, without activating a cell", () => {
    render(<Panel />);
    const minimize = within(cell(0)).getByRole("button", { name: /移出面板/u });
    minimize.focus();
    fireEvent.click(minimize);
    expect(within(cell(0)).getByRole("button", { name: "添加会话" })).toHaveFocus();
    act(() => store.detach("b"));
    act(() => store.focus(leafId(1)));
    fireEvent.click(within(cell(1)).getByRole("button", { name: /^Title b/u }));
    expect(cell(1).querySelector(".conversation-detached-notice button")).toHaveFocus();
    expect(onActivate).not.toHaveBeenCalled();
  });

  it("names every cell and tells its buttons apart", () => {
    render(<Panel />);
    expect(screen.getByRole("group", { name: /^Title a/u })).toBe(cell(0));
    expect(screen.getAllByRole("group", { name: "空格子" })).toHaveLength(2);
    expect(within(cell(1)).getByRole("button", { name: "放大" })).toHaveAccessibleDescription(/^Title b/u);
  });

  it("offers to stop a run, not messages that only wait", () => {
    render(<Panel busy={[]} running={["b"]} />);
    expect(within(cell(1)).queryByRole("button", { name: "停止生成" })).toBeNull();
  });

  it("starts new conversations in a project on this computer when the current one cannot be used", () => {
    render(<Panel projects={[{ id: "ssh", name: "Remote", local: false }, { id: "here", name: "Here", local: true }]} />);
    fireEvent.click(within(cell(2)).getByRole("button", { name: "添加会话" }));
    const picker = screen.getByRole("dialog", { name: "选择会话" });
    fireEvent.click(within(picker).getByRole("button", { name: /新建对话.*Here/u }));
    expect(onNewConversation).toHaveBeenLastCalledWith("here");
    fireEvent.click(within(cell(2)).getByRole("button", { name: "添加会话" }));
    fireEvent.change(screen.getByRole("combobox", { name: "按项目筛选" }), { target: { value: "ssh" } });
    fireEvent.click(screen.getByRole("button", { name: /新建对话.*Remote/u }));
    expect(onNewConversation).toHaveBeenLastCalledWith("ssh");
  });

  it("names the dimension that prevents a split in the menu of the cell", () => {
    store.setSize({ width: 1000, height: 600 });
    render(<Panel />);
    fireEvent.click(within(cell(0)).getByRole("button", { name: "更多操作" }));
    expect(screen.getByRole("menuitem", { name: /左右分割.*这一格宽度不够/u })).toBeDisabled();
    fireEvent.click(screen.getByRole("menuitem", { name: "上下分割" }));
    expect(conversationViewLeaves(store.getState().layout)).toHaveLength(5);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("keeps the cell of a conversation shown in a window and hides the composer", () => {
    render(<Panel />);
    act(() => store.detach("a"));
    expect(screen.queryByRole("button", { name: "Body a" })).toBeNull();
    expect(within(cell(0)).getByText("已在独立窗口中打开")).toBeVisible();
    expect(screen.getByTestId("viewport").firstElementChild).toHaveAttribute("data-composer", "none");
    fireEvent.click(screen.getByRole("button", { name: "放回视图面板" }));
    expect(screen.getByRole("button", { name: "Body a" })).toBeInTheDocument();
  });

  it("moves between cells with Alt and the arrows, and reaches the button of an empty one", () => {
    render(<Panel />);
    fireEvent.keyDown(document.body, { key: "ArrowRight", altKey: true });
    expect(onActivate).toHaveBeenLastCalledWith("b", true);
    fireEvent.keyDown(document.body, { key: "ArrowDown", altKey: true });
    expect(within(cell(3)).getByRole("button", { name: "添加会话" })).toHaveFocus();
    fireEvent.keyDown(document.body, { key: "ArrowUp", altKey: true, shiftKey: true });
    expect(store.getState().focusedLeafId).toBe(leafId(3));
  });

  it("lets the workbar cover its own cell only, and shows its tabs in the others", () => {
    store.setWorkbarTabs([
      { id: "files", appId: "workspace", title: "Files" },
      { id: "terminal", appId: "terminal", title: "Terminal", targetRef: { type: "conversation", conversationId: "a" } },
    ] as Parameters<typeof store.setWorkbarTabs>[0]);
    render(<Panel />);
    expect(within(cell(1)).queryByRole("button", { name: "Terminal" })).toBeNull();
    // The active cell takes in the tab row of the workbar itself.
    expect(cell(0)).toContainElement(store.getState().workbarSlot!);
    expect(within(cell(0)).queryByRole("button", { name: "Files" })).toBeNull();

    fireEvent.click(within(cell(1)).getByRole("button", { name: "Files" }));
    expect(store.getState().workbars).toEqual({ b: { open: true, instanceId: "files" } });
    expect(onActivate).toHaveBeenLastCalledWith("b", false);
    expect(cell(1)).toContainElement(store.getState().workbarSlot!);
    expect(cell(1).querySelector(".conversation-view-cell__body")).toHaveAttribute("inert");

    fireEvent.click(screen.getByRole("button", { name: "Body a" }));
    fireEvent.click(within(cell(1)).getByRole("button", { name: /点击在此显示/u }));
    expect(onActivate).toHaveBeenLastCalledWith("b", false);
    fireEvent.click(within(cell(1)).getByRole("button", { name: "会话" }));
    expect(store.getState().workbars.b!.open).toBe(false);
    expect(cell(1).querySelector(".conversation-view-cell__body")).not.toHaveAttribute("inert");
  });
});

describe("ConversationViewDividers", () => {
  const panel = { width: 1200, height: 800 };
  const layout = createConversationViewPreset(2, 2);
  const widths = (root: typeof layout): number[] =>
    measureConversationViewLayout(root).cells.map(({ rect }) => Math.round(rect.width * panel.width));

  it("moves every divider that meets at the pointer", () => {
    const { dividers } = measureConversationViewLayout(layout);
    expect(conversationViewDividersAt(dividers, { x: 600, y: 200 }, panel)).toHaveLength(1);
    const crossing = conversationViewDividersAt(dividers, { x: 603, y: 398 }, panel);
    expect(crossing).toHaveLength(dividers.length);
    const moved = dragConversationViewDividers(layout, crossing, { x: 480, y: 320 }, panel);
    expect(measureConversationViewLayout(moved).cells[0]!.rect).toMatchObject({
      width: expect.closeTo(0.4), height: expect.closeTo(0.4),
    });
  });

  it("lines up with a divider nearby", () => {
    const target = conversationViewDividersAt(measureConversationViewLayout(layout).dividers, { x: 600, y: 200 }, panel);
    expect(widths(dragConversationViewDividers(layout, target, { x: 604, y: 200 }, panel))[0]).toBe(600);
    expect(widths(dragConversationViewDividers(layout, target, { x: 620, y: 200 }, panel))[0]).toBe(620);
  });

  it("can be moved with the keyboard and evened out with a double click", () => {
    const onChange = vi.fn();
    const row = createConversationViewPreset(1, 2);
    render(<ConversationViewDividers layout={row} onChange={onChange} panel={panel} />);
    const divider = screen.getByRole("separator", { name: "调整宽度" });
    expect(divider).toHaveAttribute("aria-valuenow", "50");
    fireEvent.keyDown(divider, { key: "ArrowRight" });
    expect(widths(onChange.mock.lastCall![0])).toEqual([616, 584]);
    fireEvent.keyDown(divider, { key: "Home" });
    expect(widths(onChange.mock.lastCall![0])).toEqual([280, 920]);
    onChange.mockClear();
    fireEvent.keyDown(divider, { key: "ArrowRight", altKey: true });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.doubleClick(divider);
    expect(widths(onChange.mock.lastCall![0])).toEqual([600, 600]);
  });

  it("follows a drag to its last position, and Escape puts the layout back", () => {
    const onChange = vi.fn();
    const row = createConversationViewPreset(1, 2);
    const { container } = render(<ConversationViewDividers layout={row} onChange={onChange} panel={panel} />);
    vi.spyOn(container, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, panel.width, panel.height));
    const divider = screen.getByRole("separator");
    divider.setPointerCapture = vi.fn();
    const pointer = (x: number) => ({ pointerId: 1, button: 0, clientX: x, clientY: 100 });
    fireEvent.pointerDown(divider, pointer(600));
    fireEvent.pointerMove(divider, pointer(500));
    fireEvent.pointerMove(divider, pointer(400));
    fireEvent.pointerUp(divider, pointer(400));
    expect(onChange).toHaveBeenCalledOnce();
    expect(widths(onChange.mock.lastCall![0])).toEqual([400, 800]);

    fireEvent.pointerDown(divider, pointer(600));
    fireEvent.pointerMove(divider, pointer(500));
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onChange.mock.lastCall![0]).toBe(row);
    onChange.mockClear();
    fireEvent.pointerUp(divider, pointer(500));
    expect(onChange).not.toHaveBeenCalled();
  });
});
