# Magic Notes Progress

## 2026-12-26: On-demand PDFs for Notes Holding Several Books

Saved canvas PDFs are returned as references and read when needed, canvases mount
only near the visible area, and drafts store references. Behavior is in
[Canvas Views and Media Saves](./technical-design.md#canvas-views-and-media-saves)
and the [storage contract](./technical-design.md#canvas-storage-contract). There is
no database or note-file migration. An earlier application version cannot read
drafts that contain references.

Validation on Windows:

- New regressions cover reference validation, foreign/missing files, a missing book
  that leaves its note editable, repair by re-import, old inline drafts, draft-only
  PDFs, size accounting, mounting, view restoration and offscreen handle calls.
- Seven Electron suites passed (canvas core, questions, layout, navigation,
  analysis, capture and footer).
- Comparison with commit `ada28bc5`: one note with five 300-page PDFs of about
  19 MB each, real SQLite/files, Electron IPC and canvas rendering, three
  alternating rounds with a fresh process and warm file cache. Medians:

| Measure | Before | After |
| --- | ---: | ---: |
| Open the note until the first book is painted | 4,549 ms | 366 ms |
| Longest main-thread block while opening | 3,832 ms | none over 50 ms |
| Read the note | 282 ms | 7 ms |
| Rename the note | 363 ms | 21 ms |
| Renderer memory, peak | 1,752 MB | 399 MB |
| Renderer memory, 12 s after opening | 682 MB | 353 MB |
| Scroll to the last book until painted | already loaded | 385 ms |

The fixture mounts the production reader in a bare page and calls the database in
the Electron main process. It excludes the workspace UI and the storage process
hop, and uses synthetic books, not a user's library.

Remaining: a PDF imported during editing stays inline, including in the draft,
until the entry is saved. Thumbnails still load the whole PDF for its first page.

## 2026-11-24: Draft-preserving Navigation and Workbar Editing

FR-19 and FR-20 are implemented through the production UI, Preload, trusted IPC
and existing assistant storage owner. Ordinary menu/project/conversation navigation
retains the mounted editor without a confirmation. Note switches retain separate
drafts, and local draft files restore workspace and workbar input after restart.
Draft writes do not publish entries, derive todos or invoke models. Failed writes
retain input with Retry; restored edits keep their original revision. Startup with
no published notes preserves a first-note draft, and explicit clear-local-data
drains pending writes and clears both persisted drafts and the UI cache.

The workbar now expands complete rich-text/canvas content, edits text records in
place, pages through records in groups of 20, and quotes entry/selected text into
the conversation input without sending. Answer-body selections can be captured
through Add to note. Explicit discard, deletion and capture replacement keep their
existing confirmation semantics.

Validation on Windows:

- Eight focused suites passed 255 tests (workspace, workbar, inline edit, draft
  store, ChatTimeline, file storage and IPC). A subsequent six-suite filtered run
  passed 79 tests covering final draft/cancellation/clear-data changes, the empty
  library restart and answer selection.
- Real Electron capture passed through production editors, Preload, IPC and
  SQLite/files: menu navigation without a dialog, workspace draft restoration
  after renderer reload, quick draft restoration immediately after typing and
  reloading, workbar editing, quoting without sending, reading the tail of a
  502-message entry, source navigation, and a 219px panel with native keyboard
  input. SQLite reopening preserved published entries. External model calls: 0.
- Electron navigation and canvas analysis regressions passed; analysis uses the
  existing deterministic test model, not an external provider.
- `npm run lint`, `npm run typecheck`, and `git diff --check` passed.
- The full Vitest run completed with 7,112 passed tests. Its note-related failures
  were corrected and the affected suites rerun successfully. Two unrelated Runtime
  failures remain: `opencode-selection-isolation` cannot spawn `npm.cmd` on this
  Windows environment (`EINVAL`), and `local-runtime-reuse` observed two embedded
  launches instead of one. This is not a claim of a green full repository run.

PRD, interaction rules, technical design and the Chinese/English usage guide were
updated. Remote Runtime/Agent behavior and database schema are unchanged.

## 2026-11-24: Persistent Pinned Record Icon

Pinned records now show an accent-colored pin before their date, without visible
label text. The SVG retains the localized “Pinned” tooltip and accessible name.
Workspace and real Electron capture regressions verify that the icon appears,
moves to the replacement record and disappears after unpinning. All 150 tests in
those two suites passed, along with type checking and lint.

## 2026-11-24: Consistent Record Action Buttons

Record actions now remain visible in the header, ordered pin, edit, AI analysis
and delete. AI analysis shares the icon/text button style and displays its running
label. Actions participate in normal layout rather than overlaying the date or
source. A record-width container query hides labels at 600px and below while
retaining accessible names and tooltips. See [record actions](./ui-design.md#单条记录内容区编辑).

The workspace, stylesheet and real Electron layout suites passed all 155 tests.
The Electron regression checks all four labels, persistent visibility, tooltips,
wide/narrow label display and non-overlapping date/record bounds at 640px and
280px in both themes. Type checking and lint passed. This follow-up used focused
validation; the preceding full-suite results remain recorded below.

## 2026-11-24: One Pinned Entry per Note

FR-18 is implemented through the existing workspace update action, Preload, Main
IPC and desktop storage owner. The pin button replaces the previous pinned entry,
and the stream and index show it first beneath the composer. Schema 67 stores one
entry reference per note; details are in [entry pinning](./technical-design.md#entry-pinning).

Validation on Windows:

- Database regressions cover replacement, stale revisions, missing/foreign entry
  rejection, unchanged entry bodies/order/revisions, independent notes, restart,
  unpinning, deletion and schema 66 upgrade with retained content.
- The workspace regression covers text and canvas entry buttons, ordering beneath
  the composer, replacement, restored order and retained state after a failed save.
- The real App Electron capture fixture passes UI → Preload → production IPC →
  SQLite pin/replace/unpin, composer placement and database reopen checks. Its
  evidence includes `entryPinning: true` and zero model attempts.
- `npm.cmd run typecheck` and `npm.cmd run lint` passed.
- `npm.cmd test`: 617 files passed, 3 failed, 22 skipped; 7,124 tests passed,
  3 failed, 94 skipped. The three failures were App's Settings completion-state
  test, OpenCode's late MCP connection test and supervisor's 390px model settings
  overflow test. All three passed an isolated rerun without source changes. The
  full suite was not repeated; this is not an all-green full-suite claim.

No external model requests were needed for this feature. It changes desktop note
storage and UI, with no separate deployed Agent path affected.

## 2026-11-23: Rich-Text Note Switch First Frame

Moved Quill toolbar initialization and read-only content updates into layout
effects, so note switches do not paint native toolbar selects or empty rich-text
record shells. The same reader update also prevents the previous record's text
from appearing before the new Delta is applied. See the lifecycle rule in
[technical design](./technical-design.md).

Both new pre-paint regressions failed against the previous implementation:
the editor exposed no initialized toolbar or text, and the reader exposed an
empty mount followed by stale text on update. With the fix, all 169 editor,
content and workspace tests passed. The full `npm.cmd test` run finished with
7,113 passed, 94 skipped and two failed tests. Workspace Files failed waiting for
native window focus and passed its isolated rerun. The notes layout test exposed
a pending type-switch focus frame reopening the composer after cancellation;
the previous effect timing passed the same test. Draft discard and unmount now
cancel that frame.

After the focus correction, the 169 targeted tests passed again, as did all four
Electron scenarios across notes layout, navigation and analysis/persistence.
Type checking and lint passed. The full suite was not repeated after this correction;
its earlier result is not claimed as an all-green run.

## 2026-11-10: Continuous Canvas, PDF Display Density and Media Saves

FR-15–FR-17 are implemented; behavior and ownership are in
[Canvas Views and Media Saves](./technical-design.md#canvas-views-and-media-saves).
Both editor and reader expose paged/continuous layout. Continuous mode keeps one
live editor and virtual neighboring previews. PDF backing pixels follow zoom and
screen density. Entry updates can reuse unchanged media and return only changed
records; automatic analysis captures committed content after save acknowledgement.

Validation on Windows:

- The 52-page PDF Electron fixture passed zoom pixel checks at the machine's
  1.75 device pixel ratio, second-page text insertion, layout toggling without
  content changes, bounded mounted page count at both document ends, and capture
  from a separate saved-content renderer. Existing import, checklist, annotation
  and thumbnail regressions passed in the same fixture.
- The real workspace/Preload/IPC/storage analysis fixture passed for image and
  text-only models, with a retained image asset added to exercise media reuse.
  These use deterministic local runtimes; no paid model requests were made.
- 154 tests passed across workspace, media codec/owner, core Electron, analysis
  Electron and responsive layout. A further 67-test group covered virtual-page
  late responses, wheel controls, file storage, IPC and core Electron (overlapping
  the preceding core test). Model/editor/flow and media follow-ups passed 31 tests.
- Responsive Electron validation passed in both themes at 1280/960/520/360px,
  including the continuous viewport's bounds and active editor. Screenshot review
  exposed a template transform reset that left a black strip at high density;
  it was fixed, edge-pixel assertions added, and core/layout Electron tests rerun.
  Final 1280px light and 520px dark screenshots were visually checked.
- Type checking and lint passed. A full run started before the final background
  refresh correction finished with 6,992 passed tests, 12 failed tests and 100
  skipped; 603 files passed, two failed and 21 skipped. The 12 failures were in
  workspace refresh tests; after scoping revision-based reuse to media-bearing
  details, the complete 147-test workspace file passed again. The other failed
  suite was the unchanged OpenCode selection fixture's setup (`spawnSync npm.cmd
  EINVAL` in `build/opencode-config.cjs`); its isolated rerun subsequently passed
  all seven tests without changes to that fixture. Final targeted checks passed;
  a final all-green full run is not claimed. Task screenshots, benchmark files and
  the baseline worktree were removed after verification.

Isolated storage comparison: baseline checkout `4925a10f` and the current source
were bundled separately, alternating three rounds. Each round created three
records sharing synthetic 8 MiB PDF attachment bytes and updated one annotation.
The measured region includes request preparation, structured cloning, owner save,
response cloning and caller merge, but excludes UI rendering, actual process
transport and model analysis. Baseline milliseconds: 152.2 / 151.7 / 137.7;
current: 78.0 / 79.7 / 80.8. JSON request bytes fell from 11,185,231 to 661;
response bytes from 33,556,198 to 11,185,722. This is a focused storage measurement,
not proof of the repository-wide concurrent performance budgets. The modified
entry still returns its full content; initial imports still transfer new bytes.

## 2026-11-09: Stable Editing Actions and Contextual Canvas Properties

New and saved record editors now keep cancel/save on the right of a single-row
header. Only the new-record title/type area scrolls when space is tight; saved
titles truncate. Draft analysis uses a labeled icon in columns up to 600px.
Canvas color/width controls follow the active tool and editable selection,
including restoring properties when existing strokes or text are selected.
See [UI design](./ui-design.md#单条记录内容区编辑).

Validation: 148 workspace/layout tests passed; the final Electron layout, canvas
core, analysis/persistence and navigation run passed all 5 scenarios. Layout
checks cover tool-specific property visibility, fixed save/cancel bounds and
header overflow in both themes at 1280/960/520/360px. Narrow light/dark screenshots
were inspected. The 360px follow-up initially timed out acquiring native window
focus before the new assertions; its rerun passed. Type checking and lint passed. The earlier full-suite failures
below remain outside this change; this follow-up used targeted regression runs.

## 2026-11-09: Editor Toolbar Density

Text and canvas editing now use compact 28px tool buttons and lighter separators.
Canvas tools and secondary header actions have quiet default styling, while save,
selection, keyboard focus and delete confirmation retain their emphasis. Text
editing has consistent body/placeholder insets. Canvas zoom and page controls wrap
together, and narrow layout rules follow the canvas container rather than the
application window. Existing record-column editing and pane preferences remain
unchanged. See [UI design](./ui-design.md#单条记录内容区编辑).

Validation: Electron layout, navigation and footer scenarios passed. The final
layout rerun checks canvas controls and writing height in both themes at 1280,
960 and 520px, alongside existing draft, focus and pane geometry assertions.
Canvas and text screenshots were inspected. Type checking, lint and
`git diff --check` passed. Final icon sizing was followed by another successful
Electron layout run and text screenshot review.

Full `npm test`: 596 files / 6986 tests passed, 21 files / 93 tests skipped,
2 files / 4 tests failed. Three Agent package tests timed out (large offline
inventory, failed registry commit, GitHub catalog); the settings overlay test
timed out waiting for native hit testing on the local-data clear button. Those
surfaces were not modified by this change. The full suite is not green.

## 2026-11-05: New-entry Focus Layout

Starting a new text or canvas record now fills the middle record column, matching
saved-record editing. The same editor remains mounted during expansion. Caption,
type switch, cancel and save share one header row; long content scrolls inside
the editor and narrow headers scroll horizontally. Blur does not exit creation.
Successful save and confirmed cancellation return to reading, while failed saves
retain the draft. Canvas creation retains the selected type behind a collapsed
New entry prompt. See [UI design](./ui-design.md#单条记录内容区编辑).

Validation: 192 workspace/window/shared-primitive tests, full type checking and
lint passed. Electron layout verifies equal create/edit column bounds, one-row
actions, internal scrolling, theme/narrow layouts and cancel restoration. The
production IPC/persistence scenario includes creating canvas and text records,
checking column geometry and returning to reading after save. The analysis test
window now starts visible so native focus events can exercise the text composer.
External model calls: 0; analysis uses the deterministic test runtime.
Final validation: all four Electron layout, production analysis/create and
navigation scenarios passed, along with type checking, lint and diff checks.

## 2026-11-04: Composer Types and Draft Confirmation Card

The idle composer retains its original single prompt line. Starting a new entry
reveals the New entry caption followed immediately by the shared Text/Canvas
segmented control, without right alignment. Canvas actions occupy a separate row below the
caption. Selecting the current type leaves the draft intact; switching types uses
the existing discard guard. Chinese and English captions are provided.

Draft confirmation now has four equal neutral borders, shared card radius,
light shadow and padding. Actions align right with the shared solid danger
button. Focused-editor confirmations retain side margins and scroll internally
when the column is short. See [UI design](./ui-design.md#单条记录内容区编辑).

Validation: 191 workspace/window/shared-primitive tests, full type checking and
lint passed. Real Electron layout checks passed for keyboard type selection from
the expanded composer, selected state, equal confirmation borders, radius, shadow,
safe padding and no horizontal overflow in light/dark themes at 1280px and 520px.
The existing Escape/continue/discard, scroll restoration and pane geometry checks
also passed. Final Electron layout, footer and navigation runs all passed, and
screenshots were inspected for the idle composer and light/dark confirmation
cards. `git diff --check` passed. No external model calls were made.

Visibility follow-up: the Electron layout regression passed again after restoring
idle collapse and placing the type switch directly after the caption. It checks
the hidden idle header, the 8px title-to-switch gap and collapse after leaving an
empty composer.

## 2026-11-04: Record-column Editing

Saved text and canvas records now open in a borderless editor filling only the
middle record column. Application navigation, the top bar, note list, record
index and AI pane remain in place and usable. The
existing draft, save and revision paths are retained. Cancel/Escape protect dirty
drafts; successful save and discard return to the reading position and record
focus. Only dirty-draft confirmation isolates other controls; normal editing has
no modal focus trap. Draft analysis stays in the AI pane and refresh errors remain
accessible in the editor. See [UI design](./ui-design.md#单条记录内容区编辑).

Validation: `npm run typecheck` and `npm run lint` passed. All Magic Notes suites
passed in the full run, including 146 workspace unit tests, 40 shared primitive
tests, real Electron layout/navigation/capture/footer tests and both canvas
analysis scenarios through production preload, IPC and persistence. Layout checks
cover record-column geometry, border removal, native Tab/Escape, dirty-draft
confirmation, scroll/focus restoration, light/dark themes and 520×480 windows.
The canvas scenarios verify column bounds and saving the edited revision.
External model calls: 0; analysis used the existing deterministic test model.

Before the scope correction, the full `npm test` equivalent (`vitest run`, JSON reporter) reported 6,924 passed,
1 failed and 98 skipped tests. Failed-file reports name the settings local-data
confirmation Electron scenario (button hit-testing timeout) and OpenCode selection
isolation (suite failure with its seven cases skipped). These paths were not
changed by this feature; this run does not establish whether their failures predate
the change. The affected layout Electron scenario also passed independently.

Scope correction: removed the body-level full-window Portal and modal semantics.
The local host shares the reading column's bounds. Electron checks verify the
surrounding columns keep their geometry and AI controls can still receive focus.
After the correction, 191 targeted unit tests, three Electron layout/analysis
scenarios, full type checking and lint passed. Draft-confirmation isolation no
longer conflicts with React's inert flags when continuing to edit.
The layout scenario additionally verifies hit-testing on the application sidebar,
top bar, note list and AI pane while the editor occupies only the middle column.

## 2026-10-26: Conversation Capture Menu

FR-3 now lives in the sidebar conversation actions, directly after Copy full
conversation, labelled Save full conversation to note. The separate chat-title
menu was removed. Capture uses the selected row, including an inactive conversation;
cancel restores its action trigger, with the workbar toggle as fallback.
Feature visibility, generation/loading/saving guards and draft protection remain
connected to the existing capture flow. See [UI design](./ui-design.md).

Validation: four targeted App/sidebar regressions passed, covering menu order,
inactive-conversation capture, cancel focus, availability and failed history reads.
The real `magic-notes-capture.electron.test.ts` passed through the new menu, preload,
IPC and SQLite: 502 messages, existing/new notes, source navigation, narrow-panel
keyboard use and database reopen. No external model calls were made by this scenario.
Renderer type checking and ESLint on changed files passed; `git diff --check` passed.

The concurrent working tree is not globally green: `npm test` completed with 6,804
passed, 9 failed and 89 skipped tests. Failures were in App rename/branch/streaming
and knowledge-binding scenarios, message-expansion Electron, Obsidian Electron and
WeCom document queries. Full type checking reported errors in desktop-update test
files; full lint reported a ref-access error in `use-message-edit.ts`. These checks
include other ongoing work and do not establish a clean baseline for those failures.

Follow-up: capture is disabled for queued conversations and active task activity
(including tool execution and waiting for answers/approval), as well as streaming
messages. Completed activity allows capture again. The capture handler checks the
same running states before loading history. The four focused regressions and changed
file ESLint passed again. Full type checking now reports two errors in the concurrent
`src/main/assistant/message-edit-branch.test.ts` changes (`basis` and subagent name).

## 2026-10-19: On-Canvas Region Selection

FR-13 region capture moved from a side-pane copy of the page to an overlay on the
visible canvas page. Releasing the drag produces the thumbnail directly; Enter
selects the whole page, arrows move and Shift+arrows resize, Escape or the toggle
cancels. The trigger is a borderless icon button beside Ask; the thumbnail has a
borderless × remove button. Percentage fields and the confirm step were removed.
A page change during selection rejects the region. Behavior is defined in
[UI design](./ui-design.md) and [technical design](./technical-design.md#note-questions).

Validation: `npm run typecheck`, ESLint on the changed files, and 10 suites (196
tests) passed, including `MagicNoteQuestions.test.tsx`, `MagicNotesWorkspace.test.tsx`,
canvas core tests and real Electron runs of `magic-note-questions`, `magic-notes-layout`
and `canvas-core`. The Electron test drags on the real page overlay, asserts the
cropped pixels, Escape focus return, Enter whole-page capture and the trigger's
0px border. External model calls: 0. Not committed.

Follow-up: "Clear question history" is now a borderless trash icon at the top
right of the history list, which reserves padding so it never covers the first
question. The always-visible request-limit line was removed; the over-budget error
now states the 50-image / 24 MiB limit. Unit tests and the Electron run assert
the icon class, 0px border, no overlap with question text, no visible limit line
and the limit in the error. The same 10 suites passed again (197 tests).

## 2026-10-19: Unified Task Classification

The four production handlers now persist the single `magic-notes` task origin
while retaining hidden tasks and existing usage/status settlement. Schema 65
widens the origin CHECK without rewriting task or usage rows. Statistics use
the explicit classification instead of guessing from an assistant task with no
conversation. Historical compatibility and counting rules are recorded in
[Task Classification and Usage](./technical-design.md#task-classification-and-usage).
The existing Chinese label is retained; the English statistics label is `Magic Notes`.

Validation completed with no external model calls:

- Five focused suites passed (178 tests): `magic-notes-task-usage`,
  `magic-notes-analysis-ipc`, `assistant-database`, `ActivityPanel`, `token-usage`.
- Four follow-up suites passed (38 tests): `magic-notes-task-usage`,
  `magic-note-analyzer`, `tests/magic-note-questions-storage.test.ts`,
  `tests/magic-note-questions.electron.test.ts`. This includes four entry points,
  database reopen, schema 64 migration with unchanged rows/indexes/references,
  CHECK enforcement, integrity/foreign-key checks, bilingual usage grouping,
  and real Electron IPC/storage-host classification after success and failure.
- `npm test -- src/main/assistant/assistant-storage-upgrade.test.ts`: 20 passed.
- `npm test -- src/main/ipc.test.ts -t Magic`: 8 passed, 196 unrelated tests skipped.
- `npm run typecheck` and `git diff --check` passed.
- Plain `npm run lint` encounters generated VitePress cache/build errors.
  `npm run lint -- --ignore-pattern "sites/docs/.vitepress/cache/**" --ignore-pattern "sites/docs-dist/**"`
  passed without changing lint configuration or generated files.

The full test suite and a real user database upgrade were not run. Migration
evidence uses an isolated synthetic schema 64 database; test profiles are removed
after storage closes. No Agent implementation changes are involved.

## 2026-10-19: Question Usage Foreign-Key Fix

An actual question failed with `FOREIGN KEY constraint failed` (`ERR_SQLITE_ERROR`,
SQLite extended code 787). The production usage callback writes the runtime
event's request ID into `model_usage_calls.request_id`, which references
`tasks.id`. The question handler had not created a task, and the analyzer generated
a second ID unrelated to the ID returned by IPC. Earlier fixtures used mock
storage and did not persist usage events, so they missed this failure.

Added a real `AssistantDatabase` regression before changing production code. Its
success case reproduced the same foreign-key error at `upsertModelUsageCall`.
The handler now awaits a hidden task before model execution and passes its ID
to the analyzer. Usage, result and task status use that same ID. Success completes
the task; model failure preserves reported usage and marks the task failed. If
task creation fails, the original error is retained without updating a nonexistent
task. Conversation release and runtime disposal still run in every case. No schema
change, foreign-key relaxation or persisted fake chat conversation was added.

Upgraded the question Electron fixture to use `DesktopStorageClient`, the real
assistant storage port and utility-process SQLite. Each deterministic model call
checks that its task is already running and emits a usage event. Three successful
turns and one failure after usage leave four hidden terminal tasks and four usage
rows, with 68 input tokens in total and an empty `PRAGMA foreign_key_check`.
The failed question remains in the input box for retry.

Validation: 59 tests across six files passed using `npx vitest run
tests/magic-note-questions.electron.test.ts tests/magic-note-questions-storage.test.ts
src/main/magic-notes/magic-note-analyzer.test.ts
src/main/magic-notes/magic-notes-analysis-ipc.test.ts
src/main/desktop-storage.test.ts src/renderer/src/MagicNoteQuestions.test.tsx`.
This includes the real storage-host drain/reopen suite. `npm run typecheck` and
ESLint on all six changed TypeScript files passed. Test databases and profiles are
isolated below `temp/` and removed after closing storage. External model calls: 0.
No commit or deployment was made; the remote Agent path is unchanged.

## 2026-10-19: Scoped Questions and Region Capture

FR-12 through FR-14: the AI pane now provides current-page, page-range and
whole-document questions, plus rectangular capture with preview, removal and
keyboard percentage controls. Current page comes from queued canvas navigation;
record pointer/focus selection also updates the question target. Crops contain
only the selected image region. Editing a selected record requires save/cancel
before capture so derived images carry a stored revision.

Main validates every selected entry revision and ordered page ID. Invalid ranges,
missing captures and changed document membership fail without full-text fallback.
Whole-document vision requests contain all canvas pages and rich-text inline
images. Text-only models receive scoped text with a visible omission notice;
region questions require image input. Request budgets reject oversize requests
with a recovery hint and do not change imports or saves.

Completed turns are sent as runtime history. Drafts, history and pending UI state
belong to the mounted note; switching notes clears that temporary session and
late results cannot update the new note. Tool access remains disabled.

Validation used Windows Electron with isolated profiles and deterministic model
and storage fixtures. The question probe exercises the production question UI,
canvas, explicit test preload bridge, production IPC handler and analyzer: page 2
matches its full-capture pixels, pointer cropping produces the expected image
dimensions, three turns contain the prior exchanges, and removal/Escape cancel
work. The canvas regression covers 10-page text capture, page 9, invalid offsets,
51-page PDF imports and the existing large-image/save checks. The workspace layout
regression still passes with the bottom composer. All three Electron suites passed.

The five focused unit/component suites passed 199 tests, including the final
record pointer/focus assertion. Together with the three Electron suites this is
202 passing tests across eight files. `npm run typecheck` and `git diff --check`
passed. `npm run lint` encounters pre-existing generated VitePress cache and
`sites/docs-dist` files; `npx eslint . --ignore-pattern "sites/docs/.vitepress/cache/**"
--ignore-pattern "sites/docs-dist/**"` passed without changing lint configuration.
The Chinese documentation scan had no findings in the new text; historical
English comparison wording and the existing scope exclusion were left intact.

No external provider calls, packaged-app builds or cross-platform runs were made.
Each successful question Electron run uses three deterministic runtime calls.
This is the desktop tool-free direct-model path; the remote Agent is unaffected.
Question sessions are intentionally temporary, and provider limits may be lower
than the request budgets documented in the technical design.

Focused command: `npx vitest run src/main/magic-notes/magic-note-analyzer.test.ts
src/main/magic-notes/magic-notes-analysis-ipc.test.ts
src/renderer/src/MagicNoteQuestions.test.tsx src/renderer/src/MagicNotesWorkspace.test.tsx
src/renderer/src/MagicCanvasEditor.test.tsx`. Electron suites:
`tests/magic-note-questions.electron.test.ts`, `tests/canvas-core.electron.test.ts`
and `tests/magic-notes-layout.electron.test.ts`. The final crop assertion also
checks a blue annotation pixel from page 2, distinct from page 1's red annotation.
Offset image comparison runs in the focused question fixture; the large-file core
fixture retains its original timeout and assertions. Its in-repository Vite cache
is excluded from React source transforms. Profiles and generated test files are
removed after validation, including a directory left by an interrupted test run.

## 2026-10-19: Stable Workspace Height

Reproduced in Windows Electron using the production `KeepAliveRoute`,
`ApplicationAvailability` and `PageShell` components inside the app frame,
topbar and sidebar layout. With five notes at 1600x900, switching from a long
note to a short note reduced workspace/divider height from 709px to 485px even
with the previous `minmax(0, 1fr)` detail-row rule present. The 25-note fixture
masked the failure. `PageShell` was a content-sized flex child of
`.application-page-content`; its child's 100% height did not make it grow.

The scoped rule in `magic-notes-workspace.css` gives that shell `flex: 1` and
confines scrolling to the existing panels. No viewport pixel height was added.
After the fix, both dividers, the note stream and AI pane stay at top 159px,
bottom 868px and height 709px through short/long switches, canvas initialization,
80 lines of native editor input, saved comments and three streamed AI chunks.
The question composer stays at the padded bottom (852px, within 0.063px after
scrolling). Resizing to 1280x720 produces a 529px workspace and composer bottom
672px. Both panels scroll internally; PageShell does not overflow.

Validation: the targeted Electron regression and workspace/rich-editor/canvas
component suites passed 167 tests. The final Electron run including the added
canvas check passed separately. `npm run typecheck` and ESLint on the four
affected TypeScript test files passed. CSS assertions in workspace and editor
tests now read `styles-magic-notes.css`, preserving the concurrent CSS extraction.
The regression failed before the new shell rule and passed afterward.
Test profiles and Vite artifacts are created under repository `temp/` and cleaned.

Scope: real Electron layout and production renderer components with deterministic
note/AI bridge fixtures, not a packaged-app or live-provider test. No model calls
were made. Full repository tests and cross-platform runs were not performed.

## 2026-10-19: Import and Save Quotas Removed

FR-11: removed the rich-text 200,000-code-unit insert, 500 KiB text and 10,000-op
caps; canvas 20,000-character, 5,000-op and 50-page caps; image/video/attachment
count caps of 12/4/8; single rich-text file caps of 2/16/8 MiB; aggregate image,
entry and note caps of 8/32/64 MiB; canvas image/PDF import caps of 20/32 MiB;
and the 100-character note-title cap, including capture title truncation.
Editor, shared IPC schemas, Main validation and storage now agree. Asset bytes
remain external files, with no storage-format migration. Type/signature,
canonical Base64, declared-size, reference, revision and transactional checks
remain. Practical memory/serialization/disk limits and rendering safeguards are
documented in the [canvas reference](../../../src/renderer/src/magic-canvas/README.md#editor-limits).
Model-facing request/context bounds, search/preview bounds, tag rules and table
insertion controls remain separate from user import/save content capacity.

Validation: the initial focused run passed 110 unit/integration tests; its new
Electron PDF case failed on a test selector, corrected before rerunning. The
second run passed 201 tests across canvas-core Electron, production preload/IPC
and SQLite/file persistence, rich editor, capture panel, workspace and note IPC.
The Electron case imported 51 PDF pages, added page 52 and restored all pages;
images over 20 MiB and text over 20,000 characters survived edit/restore. Storage
tests covered 120/121 pages, large flow operation arrays, 33 MiB attachments,
66 MiB across entries, larger image/PDF assets and reopen after create/update.
The additional App capture regression passed with a title over 100 characters.
The final content/storage/flow/editor/analyzer/page-selection run passed 97 tests,
including unchanged model-context page bounds.

`npm run typecheck` and changed-file ESLint passed. `npm run lint` encountered
unrelated generated VitePress cache/output errors; `npx eslint . --ignore-pattern
"sites/docs/.vitepress/cache/**" --ignore-pattern "sites/docs-dist/**"` passed.
No generated files were modified to resolve lint. Full repository tests and
performance benchmarks were not run; no performance improvement is claimed.
No model calls were made. This change concerns desktop note import/persistence;
deployed Agent code and the remote execution protocol are unchanged.

## 2026-10-08: Rich Text Table Editor Fix

Replaced the Electron-incompatible native prompt flow for table insertion with the shared form
Modal. The dialog validates 1-20 rows and 1-12 columns, supports cancellation and Escape, restores
focus to the toolbar trigger, and preserves the editor selection while it is open. Table row,
column, and delete controls now use compact localized icon buttons, remain disabled outside a table
cell, guard against nested insertion, preserve the active cell, and create separate Quill undo
steps. Non-empty table Delta content remains readable in the read-only record renderer.

Focused validation: `npx vitest run src/renderer/src/MagicNoteEditor.test.tsx
src/renderer/src/MagicNoteContent.test.tsx` passed 18 tests. `npm run typecheck` and affected-file
ESLint passed. Full suite and runtime Electron validation were not run.

The table content check now also applies to save validation. An empty-cell table remains an active
draft after focus leaves the composer, saves through the renderer, IPC and storage layers, and is
restored after reopening. A rich Delta containing only a terminal newline remains rejected, and a
failed save leaves the draft available for retry. Focused renderer and storage regression tests
cover these cases.

## 2026-10-03: Compact Notes List And Narrow Drawer

The notes list now defaults to 200px with a 160px minimum. At workspace widths
of 600px or more it can remain beside detail; below 600px the toolbar toggle
opens the mounted list as an overlay drawer. Escape, outside click, the close
button and note selection dismiss it. Existing desktop width preferences remain
intact. Scroll restoration now runs after read-only content effects populate the
record, fixing a failure exposed by the Electron layout regression.

Validation: 143 workspace and list-window tests passed, along with the real
Electron layout test covering native resizing, drawer geometry, Escape focus
return and note switching. Typecheck and lint on changed code passed. Repository
lint was blocked by concurrent App.tsx changes (max-lines error and a missing
conversationStore hook dependency warning). No provider calls were made.

## 2026-10-01: Header New Note Action

New note is now one primary page-header button that always follows the view
switch (overview, to-dos) or Back to overview (note detail). The `+` icon in the
notes list heading was removed; the heading keeps only Manage tags. From note
detail the button opens the list's title form (desktop reopens a collapsed list;
narrow returns to the list first). Workspace tests (133) and the Electron layout
test pass, with overview and detail screenshots checked at 1280px; the App note
subset (11), typecheck, and lint on changed files pass.

## 2026-09-30: Navigate After Record Mount

Quick Notes navigation now scrolls after React commits the target record, rather
than scheduling from the data request's completion. A regression that runs the
animation-frame callback immediately fails before this fix and passes afterward.
The complete App/workspace tests and Electron navigation/compaction checks pass:
450 tests across four files, plus typecheck and lint. No provider calls were made.

## 2026-09-30: Manual Note Tags

Implemented FR-7 to FR-10 as described in
[Note Tags](./technical-design.md#note-tags): schema 51 tag tables, tag
replacement on note update, AND filtering, rename/merge/delete with note
revision bumps, IPC and preload methods, the overview filter row, card chips,
note-header tag editor, the "Manage tags" dialog, and tag support in
`note_create`, `note_update` and `note_list`. No colours or hierarchy.

- New tests: database tag lifecycle (`assistant-database.test.ts`), MCP tag
  normalization and filtering (`knowledge-mcp-gateway.test.ts`), and four
  workspace tag tests (filtering, search, keyboard add/remove, manager
  rename/merge/delete).
- `npx vitest run` over the workspace, panel, `src/main/agent`,
  `src/main/magic-notes`, `src/main/assistant`, storage startup, preload, shared
  and the five Magic Notes Electron tests: 142 files passed (4 skipped), 1706
  tests passed. `App.test.tsx -t note`: 4 passed.
- The Electron layout test checks the overview filter row and card chips fit
  their containers; screenshots of the overview, tag manager and note header
  checked at 1280px.
- `npm run typecheck` and eslint on the changed files passed. Full `npm test`
  was not rerun.

## 2026-09-30: Overview Page And Header Back Button

"Back to overview" returned to the page header's top-right as a labelled button.
It now leads to a full-width all-notes card grid instead of a list beside an
empty detail pane; the split list appears only while a note is open.
`MagicNotesWorkspace.test.tsx` (129) and the Electron layout, analysis and
navigation tests passed; screenshots checked at 1280 and 720px.

## 2026-09-30: Compact Note Detail

The note detail now prioritizes content: the notes list uses two-line rows
(about 54px instead of 88px); note controls moved from text buttons in the page
header to a sticky icon toolbar; the title appears once as the stream heading;
the record index starts collapsed; AI opens only with comment activity or a pin;
the idle composer is one line; entry actions are hover icons. At 1280x800 with
the list open the stream is about 990px wide (content capped at 880px), versus
525px before, and the first entry starts about 240px from the top of the stream.

- Electron screenshots checked at 1280 (light/dark), 1000 and 720px, with and
  without the index and AI panes.
- `MagicNotesWorkspace.test.tsx` 129 tests, `App.test.tsx` 315 tests, and the
  Electron layout, analysis, navigation, footer and capture tests passed.
  The analysis and navigation fixtures now locate icon buttons by `aria-label`.
- `npm run typecheck` and eslint on the changed files passed. Full `npm test`
  was not rerun.

## 2026-09-30: Persistent Notes List

Desktop notes now retain the all-notes list beside the current note. The list
supports independent scrolling, selected state, creation, action menus, resizing
and collapse. Narrow workspaces switch between the mounted list and detail.
Switching notes restores reading positions within the mounted workspace and
protects unsaved titles and bodies. Current-note deletion uses the same draft
guard; failed deletion and deleting another note retain current drafts.

- Workspace, Electron layout, navigation and analysis regression tests passed:
  4 files, 132 tests. The analysis fixture no longer waits for Cancel after Save
  changes has already closed the editor.
- The full-suite run also passed the production App/preload/IPC/SQLite note-capture
  scenario, including reopening the database and returning to conversation sources.
- `npm run typecheck`, `npm run lint` and `git diff --check` passed.
- Full `npm test` did not finish within 600 seconds. It reported two analysis
  failures subsequently fixed and passed above, and one supervisor-layout failure.
  There is no all-green full-suite result for this change.
- Layout fix, same day: with the list occupying 289px, a 930-1100px window left
  the detail container under 800px, so AI stacked below a short stream. At about
  880px a CSS container query and the React width state disagreed, briefly
  rendering the list above the stacked detail. AI now stays beside the editor
  down to a 600px detail width; the record index uses a drawer from 800px; the
  list/detail switch uses only the measured workspace width. Electron screenshots
  were checked at 1280, 1100, 1000, 930, 880, 700 and 560px.
  `MagicNotesWorkspace.test.tsx`, the Electron layout test and the analysis
  regression passed: 3 files, 131 tests.

## 2026-09-28: Startup Body Read Reuse

Startup repair now reuses the asset references collected during revision
inspection, as described in [file reconciliation](./technical-design.md#schema-38-migration).
The persisted format and revision recovery rules are unchanged.

- Real temporary SQLite/filesystem fixture: 120 entries across 120 notes,
  half rich text and half canvas, with 4,039,560 bytes of body JSON.
  Five initializations each read 240 bodies before and 120 after the change.
  Logical bytes read fell from 8,079,120 to 4,039,560 per initialization.
- Baseline durations were 148.23, 134.42, 131.06, 140.66 and 172.90 ms;
  after durations were 136.89, 119.11, 116.41, 115.14 and 116.26 ms.
  Medians were 140.66 and 116.41 ms. These Windows runs used warm filesystem
  caches on a shared machine; they do not measure cold application startup.
- `npx vitest run src/main/magic-notes/magic-note-storage.test.ts src/main/assistant/assistant-database.test.ts src/main/assistant/assistant-storage-upgrade.test.ts src/main/assistant-storage-startup.test.ts tests/assistant-storage-worker.test.ts`
  passed 154 tests. Coverage includes failed media inspection, missing/invalid
  bodies, retained shared assets, revision mismatch recovery and migration.
- Full `npm test`: 5382 passed, 84 skipped, 3 failed. The failures were the
  App question-round request wait and Electron note capture focus/layout waits.
  All three passed in targeted reruns; the full run was not all green.
  The capture rerun exercised production App/preload/IPC/SQLite and reopening.
- `npm run typecheck` passed. Full lint still reports 10 errors in the existing
  untracked `sidebar-final-probe.ts` and `sidebar-final-run.mjs`; lint excluding
  those two files passed. No provider calls were made for these storage benchmarks.

## 2026-09-27: Shared Destructive Button Styles

The draft discard Portal now receives the global `danger-solid` styles. The
shared rule also covers note deletion, HeartbeatSettings, SupervisorWorkspace,
WorkspaceActionDialog and ToolEnvironmentSettingsSection without caller changes.
Sizing, typography and disabled feedback share the primary/secondary button
rules; theme tokens provide default and hover backgrounds. See
[shared destructive controls](../../../UI-DESIGN.md#66-危险操作).

- `npm test -- tests/magic-notes-capture.electron.test.ts src/renderer/src/WorkspacePrimitives.test.tsx`
  passed 2 files / 37 tests. The real App/preload/IPC/SQLite capture test opens the
  draft guard outside the notes page ancestor. Both themes render a 36px-high,
  10px-radius button with the same font and padding as Continue editing. Native
  Tab reaches the visible shared focus ring; continuing editing retains the draft.
- Hover uses Chromium `CSS.forcePseudoState`; disabled is set on the rendered
  button to check opacity, cursor and suppressed hover. These are CSS state
  checks, not verification of native pointer targeting or an asynchronous submit.
  Theme contrast checks include both default and hover backgrounds.
- Windows Electron screenshots were captured and visually inspected for both
  themes with keyboard focus. Set `GB_CAPTURE_SCREENSHOT_DIRECTORY` to an existing
  directory to retain `draft-danger-light.png` and `draft-danger-dark.png`.
  Model calls: 0. Other callers and other OSes were not individually rendered.
- `npm run typecheck` and `npm run lint` passed. Repository-wide
  `npm test -- --bail=1` stopped at the unrelated
  `HeartbeatCenter.test.tsx:213` assertion (expected one tablist, received two);
  this is not an all-green full-suite result.

## 2026-09-27: Analysis IPC Extraction

The three analysis handlers now live in `magic-notes-analysis-ipc.ts`, with
the existing tracked registration injected at the original positions around
note and todo CRUD. Model selection and lifecycle are documented in
[Main IPC Ownership](./technical-design.md#main-ipc-ownership) and
[Canvas Analysis and Comments](./technical-design.md#canvas-analysis-and-comments).
No runtime factory, model-selection rule or Agent protocol changed.

- Before and after extraction, with `GB_NOTES_LIVE=0`:
  `npm test -- src/main/ipc.test.ts src/main/magic-notes src/preload/magic-notes-events.test.ts tests/magic-note-canvas-text.test.ts tests/magic-notes-analysis.electron.test.ts`
  passed 8 files, 232 tests, with 1 skipped (96.49s baseline, 97.90s after).
  Electron exercised vision and text-only analysis through production UI/preload/IPC
  with a local model stub; real provider calls for these checks: 0.
- `npm run lint` passed. `npm run typecheck` stopped in the Node project with
  11 unrelated missing-`forwardLoopback` errors in `ssh-connection-pool.test.ts`,
  `ssh-host-directory-browser.test.ts` and `ssh-terminal-session.test.ts`.
  Separate `npx tsc --noEmit -p tsconfig.agent.json` and
  `npx tsc --noEmit -p tsconfig.web.json` passed.
- A 120-second-bounded `npm test -- --bail=1` stopped after 94.45s:
  20 files passed, 1 failed; 1004 tests passed, 1 failed, 25 skipped.
  `RightAssistantSidebar.resize.test.tsx:387` expected two persisted terminal
  titles but received one. This was not a complete full-suite run, and the
  unrelated failure was not changed.
- `git diff --check` passed with existing LF/CRLF warnings.

## 2026-09-26: Conversation Capture and Compact Notes Panel

- FR-1/FR-4: `notes` is an application-scoped optional singleton in the workbar.
  The compact panel supports title/body search, browsing, text appends and full
  workspace navigation. Quick notes uses the same tab; app enablement controls
  availability independently of sidebar pinning.
- FR-2/FR-3: Assistant-message and conversation-header actions open editable text
  previews. Whole-conversation capture loads complete history. App owns drafts
  and selection; close, replacement and disable actions use the draft guard.
  Success focuses the returned entry ID; failed saves retain input.
- FR-5: Schema 48 adds nullable source metadata. Main validates message ownership
  and resolves display labels at save time. Panel and workspace share source
  navigation, including missing-message and missing-conversation handling.
- FR-6: Desktop search, preload/IPC and note-level SQL results are connected.
  Creating a note with initial content commits note/entry membership in one
  transaction. Both views use existing change notifications; file reconciliation
  and workspace optimistic revisions retain their existing boundaries. See
  [the implemented contract](./technical-design.md#conversation-integration).

Validation reported by implementation subagents in this session:

| Scope | Reported result | Evidence boundary |
| --- | --- | --- |
| Backend focused checks | 362 tests passed | Subagent handoff; not a repository-wide result |
| Frontend focused checks | 8 files / 592 tests passed | Subagent handoff; not real Electron acceptance |
| Web TypeScript and lint | Passed | Subagent handoff; does not establish full-repository typecheck/lint |

The coordinating agent subsequently reported real Electron acceptance passing.
[magic-notes-capture.electron.test.ts](../../../tests/magic-notes-capture.electron.test.ts)
and its [Main driver](../../../tests/support/magic-notes-capture-main.ts) /
[renderer](../../../tests/support/magic-notes-capture-renderer.tsx) mount the real
App UI and use production preload, registered IPC and SQLite/file storage.
Unrelated services use test dependencies; the renderer bridge is not replaced.

- Saving an assistant response to an existing note retains its earlier entry;
  whole-conversation capture creates a new note with its first entry.
- All 502 historical messages are compared verbatim in the preview and saved
  content, including history initially outside the rendered timeline.
- Full-workspace navigation locates the exact saved entry; source navigation
  restores the conversation and focuses the source message. The coordinating
  agent also reports source-history expansion coverage.
- Native Electron keyboard input covers returning to the list, opening a note
  and appending text in a measured 214px panel, without horizontal overflow.
- SQLite close/reopen preserves both notes. Deleting the source conversation
  retains their saved content and source metadata. Model calls: **0**.

The combined Electron, `canvas-ipc.integration`, `MagicNotesPanel` and
`ChatTimeline` run passed **4 files / 70 tests**. Lint and web TypeScript passed.
This validates the App capture path in a test Electron window with isolated data;
it does not establish release-package or cross-platform acceptance.

Repository validation and subsequent fixture repairs:

| Check | Result at execution time | Follow-up |
| --- | --- | --- |
| `npm test` | 457 files / 5,359 cases: 5,272 passed, 4 failed, 83 skipped | No all-green full-suite rerun reported |
| Three schema-fixture failures | Activity-history and two worker fixture variants omitted `DROP COLUMN source_json` when reconstructing old schemas | Fixed; the five-file regression run below passed |
| Remaining test failure | `tests/build-release.test.ts`: missing DSH resources | Unrelated to notes; not fixed in this validation pass |
| Full-repository typecheck | Failed on parallel SSH mocks missing `forwardLoopback`, an IPC native-terminal fixture referencing undefined `terminalManager`, and mismatched arguments in `obsidian-runtime-acceptance` | Execution-time findings; later concurrent changes may alter them |

After fixture repairs, **5 files / 58 tests passed**:
`src/main/assistant/activity-history-io.test.ts`,
`tests/assistant-storage-worker.test.ts`,
`src/main/assistant/assistant-storage-upgrade.test.ts`,
`src/main/magic-notes/magic-note-storage.test.ts` and
`src/main/magic-notes/canvas-ipc.integration.test.ts`.
This focused rerun does not replace the failed full-suite/typecheck results.

Status: **implemented; real Electron acceptance passed; repository validation is
not all green**. Results above come from the session handoffs, not a rerun by this
documentation task. Later fixes require their own verification evidence; older
Electron/full-suite results below do not validate this integration.

## 2026-09-24: Resizable Todo List and Collapsible Note Groups

- Todo list/detail uses a 1px divider with a transparent 9px pointer target and
  8px content padding on each side. Dragging and keyboard resizing persist the
  list width; narrow layouts retain the saved desktop preference.
- Source-note headings independently collapse their task rows while retaining
  the count and selected detail. Buttons support native keyboard activation.
- Focused workspace, disclosure and Electron layout tests passed: 3 files,
  115 tests. Native Electron input verified dragging, keyboard expansion,
  width restoration after reload and narrow-window transitions. Typecheck and
  lint passed. A full-suite validation attempt was cancelled; no full-suite
  success is claimed for this change.

## 2026-09-20: Shared Inline Help

The canvas page-count question mark now uses `InlineHelp`, superseding the native
`title` mechanism recorded below. The overview description, comment-direction
help and new text-entry hints also use the shared component. Interaction rules
are maintained in [the UI design system](../../../UI-DESIGN.md#614-inlinehelp-同行帮助).

The final verification ran `npm test -- --reporter=default --reporter=json
--outputFile.json=<temporary-report>`: **412 files passed, 9 skipped; 4,858 tests
passed, 67 skipped, no failures**, in 1,016.17 seconds. The JSON report confirms
`success: true`. `npm run typecheck` and `npm run lint` passed. The focused help,
application, SSH, Skills and MCP run also passed **6 files / 54 tests**. SSH password
help now keeps authentication and encrypted-storage consequences visible; Skills
and MCP headers no longer retain an empty description paragraph. Pin help and
disable consequences use separate Chinese and English translation keys.

`tests/inline-help.electron.test.ts` renders production `ApplicationCenter` /
`ApplicationSettingsView`, `SettingsPanel`, retrieval and activity components with
fixture data. Native Electron input verified hover, focus, click pinning, Escape
isolation, outside dismissal and Modal ownership. Chromium AX checks confirmed
unique description IDs and accessible text before, during and after expansion.
Light/dark checks cover 1280x800 and 640x480 consumer views, plus 1000x700 and
360x320 shared-component views. Computed styles and captured screenshots confirm
that canvas-count and pin help match model settings: 28px buttons, 14px icons,
4px label gaps, zero center offset, identical button colors/margins and tooltip
typography/padding/borders in each theme. No CSS difference was reproduced, so
this pass adds comparison assertions without changing styles.

The focused run retained 28 screenshots and `evidence.json` under the temporary
`inline-help-final` artifact directory selected by `GOODBUDDY_HELP_ARTIFACTS`.
This validates real Electron rendering with fixture services, not a packaged
full App or live provider. Help actions triggered zero consumer operations and
zero model calls. The full suite also passed both production canvas-analysis
Electron cases with substituted model output; live-provider checks remain opt-in.

## 2026-09-19: Compact Page Count Setting

- The page-count select now uses the existing `.field` settings control styling.
  A title-adjacent `CircleHelp` icon uses the shared `icon-button` and native
  `title` hint; the full description is screen-reader-only and remains associated
  with both controls through `aria-describedby`. The compact row uses flex and
  keeps the label and help icon together with inline-flex, including at narrow
  widths. Control styling and the native hint mechanism remain shared. Page
  selection and persistence behavior are unchanged.
- `npx vitest run src/renderer/src/ApplicationCenter.test.tsx` passed 14 tests.
  Focused ESLint and a temporary TypeScript configuration rooted at
  `ApplicationCenter.tsx` with its imported dependencies passed. No full suite,
  full typecheck, Electron/live-model test or model request was run in this UI pass.
- The commit preparation had only inspected status, diffs and history. The index
  remained empty and HEAD remained `ecf09f4`; no staging or commit was performed.
  The later same-line adjustment passed the same 14-test UI suite before commit.
- The coordinating agent subsequently reported full typecheck and lint passing.
  The first full test command timed out at 200 seconds; the second completed but
  exposed only the RUN banner without a summary. No full-suite pass is claimed.

## 2026-09-19: Canvas Pages to Send

- Implemented the page-count preference and input selection described in
  [Canvas Analysis and Comments](./technical-design.md#canvas-analysis-and-comments).
  Application settings and configuration tools persist the same field; historical
  missing values read as 1. All three production analysis handlers use the saved
  count for text and images. Saving retains the complete canvas.
- Focused verification passed **15 files / 271 tests**:
  `npx vitest run src/main/application-settings-store.test.ts src/main/magic-notes/magic-note-analyzer.test.ts src/main/magic-notes/canvas-ipc.integration.test.ts src/renderer/src/ApplicationCenter.test.tsx src/renderer/src/MagicNotesWorkspace.test.tsx src/renderer/src/MagicCanvasEditor.test.tsx src/renderer/src/MagicCanvasThumbnail.test.tsx src/renderer/src/magic-canvas src/shared/goodbuddy-config-contracts.test.ts src/shared/magic-note-pages.test.ts src/main/goodbuddy-config-service.test.ts src/renderer/src/UpdateSettingsSection.test.tsx`.
  Coverage includes 1/8 boundaries, invalid counts, missing historical fields,
  restart persistence, settings events, config-tool writes, 50-page source
  preservation, current page-array order, selected PDF/object/flow text, missing
  flow text and selected pages with no readable text.
- `npx vitest run tests/magic-notes-analysis.electron.test.ts` passed **2 tests**,
  one per image capability. The real settings form changes the default from 1 to
  2 through production preload/IPC and the file-backed settings store. Workspace,
  Quill and Fabric then analyze saved entries, edited saves, new drafts, new saves
  and canvas-source todos through registered IPC/analyzer/SQLite. Explicit page
  breaks and automatic overflow both exclude later-page text. Browsing page three
  at 75% zoom still sends pages one and two. This exposed scaled DOMRect rounding
  at column starts; the corrected boundary retains each page's first character.
- `npx vitest run src/renderer/src/App.test.tsx -t application` passed **5 tests**
  with 279 unrelated cases filtered out. Focused ESLint and `git diff --check`
  passed. Full `npm test`, typecheck and lint were not run, per user request.
- Electron uses an isolated feature window, real application code and temporary
  data, with DOM actions/Quill edits and substituted model output. It does not
  validate a packaged full App, physical input devices or a live provider.
  Real model calls: **0**. Analysis uses desktop `createDefaultModelRuntime`;
  deployed gbagent and desktop-to-Agent execution are unaffected. Existing user
  changes were retained; no commits or user-data writes were made by this task.

## 2026-09-19: Canvas Content and History Preservation

- Page-break deletion now removes only the embed, retaining existing paragraph
  terminators and checklist/heading formats. Mid-line insertion retains Quill's
  native paragraph split rather than guessing which newline is disposable.
- Oversized input is rejected before the canvas-local History records it, then
  reverted with its inverse Delta. Accepted undo/redo and user selections survive;
  normal rich-text editors retain their original History module.
- `npx vitest run tests/canvas-core.electron.test.ts src/renderer/src/magic-canvas`
  passed 35 tests across 5 files. Electron exercised actual Quill selection and history, then production
  SQLite/file create, update and reopen retained the same checklist todo.
  This uses Quill API edits in an isolated Electron window, not physical keyboard
  input or the full App/IPC save flow.
- Focused ESLint for the four changed source/test files and `git diff --check`
  passed. The integrated full suite passed 4,826 tests with 67 skipped
  (405 files passed, 9 skipped); full typecheck and lint passed.
  The existing hidden-window layout scenario measured about 63 seconds, so its
  child deadline is now 90 seconds with bounded temporary-directory cleanup
  retries. All geometry, input and persistence assertions remain intact and passed.
  No model calls, persistence/schema changes, remote Runtime changes or commits.

## 2026-09-19: Canvas Image Import Size

- Raised the canvas image file limit to 20 MiB inclusive and updated its error
  message and derived restoration bound. The authoritative limit is in the
  [canvas integration reference](../../../src/renderer/src/magic-canvas/README.md#editor-limits).
- Real Electron exercised File input, FileReader, Fabric insertion, flush, model
  conversion and remount: 2 MiB + 1 byte and exactly 20 MiB were retained;
  20 MiB + 1 byte was rejected with the updated message. Fixtures use a valid
  one-pixel PNG padded to each byte boundary, not a large decoded pixel image.
- Production preload/registered IPC handlers with mocked Electron transport and
  real SQLite/files passed 20 MiB create, update and database reopen checks.
  Shared canvas validation and file persistence impose no smaller byte budget.
  Rich-text attachment budgets and the PDF import limit are unchanged.
- Validation: `npx vitest run tests/canvas-core.electron.test.ts src/main/magic-notes/canvas-ipc.integration.test.ts src/main/magic-notes/magic-note-storage.test.ts src/main/magic-notes/rich-content.test.ts src/renderer/src/magic-canvas`
  passed 66 tests in 8 files. `npm run typecheck` and `npm run lint` passed.
  The full suite and a combined native Electron IPC save scenario were not run.

## 2026-09-19: Resizable Record Index

- The record index defaults to 168px and supports pointer resizing from its right
  edge and keyboard resizing between 140px and 320px. Index and AI separators share
  event handlers, styles and accessibility semantics. The existing layout storage
  key now includes `indexPaneWidth`; constrained window sizes do not overwrite the
  saved desktop width. Layout behavior is defined in the
  [technical design](./technical-design.md).
- Collapsing removes both the column and its 9px separator while retaining the
  header toggle. At widths up to 800px the existing fixed 168px drawer remains,
  without an index separator. Thumbnail images retain contain sizing.
- Focused verification: 147 tests passed across `MagicNotesWorkspace.test.tsx`,
  `MagicCanvasThumbnail.test.tsx` and `WorkspacePrimitives.test.tsx`. Coverage includes
  pointer bounds/cancel, unrelated pointer IDs, keyboard limits, persistence,
  independent collapse and narrow layouts. `npm run typecheck`, `npm run lint`
  and `git diff --check` passed. No full test suite was run for this change.
- `npx vitest run tests/magic-notes-layout.electron.test.ts` passed with current
  production Workspace/CSS/i18n in Electron and fixture note IPC. Native mouse and
  keyboard input verified default/min/max widths, both pane handles, resizing with
  AI open and closed, a 329px stream increase when a 320px index is hidden, and
  actual localStorage restoration after page reload. Content sizes were 1280x800,
  820x720 and 720x640; the constrained desktop stream remained at least 300px,
  narrow drawer width was 168px, and no document horizontal overflow occurred.
  This verifies renderer geometry and browser layout preferences, not the full App
  shell or note database persistence. No model calls were made.

## 2026-09-19: Final Full-Suite Verification of Six Fixes

- Ran `npm test` with a 1,200,000 ms command timeout: **4,756 passed,
  11 failed, 67 skipped**; files: **395 passed, 1 failed, 9 skipped**.
  Started at 12:59:14 and completed in 754.02 seconds. This was a shared,
  concurrently changing worktree, not a frozen source snapshot.
- All full-run failures were in `src/main/magic-notes/canvas-ipc.integration.test.ts`.
  `TypeError: contextManager.cancelImport is not a function` occurred during
  disposal at test line 91 and reopen at line 77 (cases at 198, 238 and 265).
  Evidence: the concurrent attachment-import diff adds `ContextManager.cancelImport`
  and calls it unconditionally from the IPC disposer; the notes fixture supplied
  only `clear`. The output mapped the IPC frame to line 8942; the inspected current
  source had the actual call at line 8967.
- Added only the missing no-op `cancelImport` to the notes IPC fixture and the
  equivalent environment fixture in `tests/support/magic-notes-analysis-main.ts`.
  The latter was exposed by the first focused rerun: **397 passed, 1 failed,
  0 skipped**, with the same disposal error reported at
  `tests/magic-notes-analysis.electron.test.ts:56`. No production code was changed
  in this verification pass.
- Final five-file focused command: `npx vitest run
  src/main/magic-notes/canvas-ipc.integration.test.ts
  src/renderer/src/MagicNotesWorkspace.test.tsx src/renderer/src/App.test.tsx
  tests/magic-notes-analysis.electron.test.ts tests/magic-notes-navigation.electron.test.ts`.
  Result: **396 passed, 2 failed, 0 skipped** in 121.12 seconds; files:
  **4 passed, 1 failed**. Notes Workspace (108), IPC (11) and both Electron probes
  (2) all passed, totaling **121 notes tests**.
- The remaining failures are App project-activity cases acknowledging foreground
  and background local success from persisted messages, at
  `src/renderer/src/App.test.tsx:1430` (missing completion text) and `:1418`
  (still running instead of completed). Standalone `npx vitest run
  src/renderer/src/App.test.tsx` reproduced **275 passed, 2 failed, 0 skipped**
  in 58.44 seconds. Evidence of the unrelated attachment interaction: test line
  1394 takes `saveLocal.mock.calls.at(-1)` and lines 1408-1411 build completion
  messages from that call; the concurrent App diff adds an attachment-save queue
  calling `saveLocal` with `messages: []` at line 2741, including when send clears
  attachments at line 7620. These tests do not enter notes. App and attachment
  files were left unchanged by this verification pass.
- Focused ESLint passed for both adjusted fixtures. The previously reported full
  typecheck/lint results were not rerun. `git diff --check` passed after the
  documentation update (only LF-to-CRLF warnings). The full suite
  was not repeated after fixture fixes; this is not an all-green full-suite claim.
  Live model calls in this pass: 0. No commits. Earlier progress sections retained.

## 2026-09-19: App Leave Guard and Title Drafts

- App navigation registers the workspace's existing canvas-flush and dirty-draft
  confirmation through `onBeforeLeave`. Sidebar, launcher and conversation jumps
  share the gate. Settings closes after its own leave approval before notes asks
  for confirmation. Cache limits and continuous-record/index behavior are unchanged.
- Non-title responses preserve dirty titles; title-save responses acknowledge only
  the submitted input and retain later edits.
- Focused suites passed: `MagicNotesWorkspace.test.tsx` (99 tests) and `App.test.tsx`
  (277 tests). The expanded settings-to-notes confirmation cases also passed.
  `npm run typecheck`, `npm run lint` and `git diff --check` passed.
- `tests/magic-notes-navigation.electron.test.ts` passed with actual Windows Electron,
  Workspace, Quill and canvas components. It checks AI-time title input, pending
  canvas flow input, Continue editing and confirmed discard. API responses are
  controlled fixtures; this is not a packaged full-App/persistent-IPC probe.
  Model calls: 0. Full repository test suite was not run.

## 2026-09-19: Analysis Source Revisions

- Main/shared/DB implement the source revision and comment invalidation rules in
  [Canvas Analysis and Comments](./technical-design.md#canvas-analysis-and-comments).
  Canvas todo writeback rejects stale sources even without pre-existing comments;
  affected saved todo comments are cleared with a revision increment and stable ID.
- Shared `magicNoteCanvasAnalysisText` preserves analyzer page-number semantics.
  Regression coverage includes blank-page insertion with unchanged plain text,
  geometry changes, missing/stale capture revisions and source edits during runs.
- Focused Vitest: 5 files, 162 tests passed (database, storage, rich content,
  analyzer and production preload/IPC integration). `npm run typecheck` and focused
  ESLint passed for the initial Main/shared changes.
- Workspace now passes capture revisions, save-response revisions selected by the
  exact created/edited entry ID, and selected todo source revisions. It uses the
  shared page-numbered analysis text for automatic text-comment analysis decisions.
  Draft analysis is unchanged. Regression coverage includes an external refresh
  completing during capture without pairing the old image with a newer revision.
- UI adaptation validation: Workspace (108 tests), production IPC integration
  (11 tests), both Electron probes (2 tests), and App (277 tests) passed, 398 total.
  Workspace fixtures validate every analysis request with the production schemas.
  `npm run typecheck`, `npm run lint` and `git diff --check` passed.
- `tests/magic-notes-analysis.electron.test.ts` runs actual Workspace/Quill/Fabric
  captures through production preload, registered Electron IPC, source revision
  checks, analyzer and SQLite. Saved-entry analysis, edit/create automatic analysis
  and source-canvas todo analysis all persist `canvas-images` comments. Only model
  output and unrelated environment services are substituted; live model calls: 0.
  The earlier navigation/title Electron regression also passes. No full suite run.

## 2026-09-19: Default Composer

- Opening a note now shows a blank text/canvas composer below its title and above
  the continuous history. Removed the New record button, locale keys and creation
  visibility state. A successful create resets the editor key and content while
  retaining its type; automatic analysis does not enter editing. Existing records
  still require explicit Edit and retain normalized dirty baselines and revision keys.
- The index toggle stands directly before the title. Header height now explicitly
  supplies the narrow drawer offset without relying on the removed button.
  This supersedes the explicit-create and post-create-edit behavior recorded below.
- Focused validation: 5 files, 149 tests passed (`MagicNotesWorkspace`, both editors,
  `MagicCanvasThumbnail`, `WorkspacePrimitives`). `npm run typecheck`, `npm run lint`
  and `git diff --check` passed. No full test suite was run.
- Temp Electron validation rebuilt current Workspace/PageShell, Quill, Fabric, CSS,
  production preload and registered IPC, backed by AssistantDatabase and note files.
  Text/canvas create-save-reopen, blank composer return without confirmation, real
  editor changes requiring confirmation, thumbnail scroll preserving the top draft,
  explicit text/canvas edit-save and database close/reopen all passed. Automatic
  analysis capture-before-reset is covered by the focused regression; model calls: 0.
- Light/dark checks at actual content widths 1287, 947, 547 and 362px passed document
  overflow, continuous history, narrow drawer width, placement below the title and
  close-on-navigation assertions. Reviewed wide light and narrow dark drawer PNGs.
  Evidence: `C:/Users/jiang/AppData/Local/Temp/opencode/composer-default-Tq8Ui8/`;
  runner: `node C:/Users/jiang/AppData/Local/Temp/opencode/run-composer-default.mjs`.
- Probe boundaries: isolated feature window, not the full App shell; Quill API input
  and DOM button clicks, not native keyboard coverage. Early probe failures came
  from inactive canvas text-tool input, an unconstrained fixture parent, and measuring
  the inner navigation width instead of the drawer border box. Corrected probes
  passed without further production changes. No commits or real user-data writes.

## 2026-09-19: Independent Layout Review

- Rechecked the action-placement changes in Electron using production PageShell,
  Workspace, Fabric, Quill and CSS. The earlier bare-workspace screenshots omitted
  PageShell gutters; no extra stream padding was added to compensate for that fixture.
- Fixed narrow record headers forcing each action onto a separate full-width row,
  touching canvas inner/outer borders in create/read mode, and missing spacing below
  the Records / AI tabs. Canvas create/edit/read inner frames now share 12px insets.
- Fixed Quill percentage heights stretching an empty text composer beyond the
  visible area. The text save footer and validation now belong to the same composer
  card. Save handlers, analysis rules and draft-switch semantics are unchanged.
- Text toolbar SVGs and picker menus use theme colors; native scrollbars in the
  notes workspace follow light/dark mode.
- Final Temp probe: `canvas-layout-review.mjs final`, with captures prefixed
  `canvas-layout-final-` and measurements in `canvas-layout-final-metrics.json`.
  Checked create/edit/read for canvas and text at 1300x950, 960x800, 560x800 and
  375x720 content sizes in both themes (48 combinations), plus AI-pane captures.
  Assertions passed for document/main horizontal overflow, canvas action bounds
  and equal heights, independent side scrolling, reachable text Save, and side
  collapse/reopen. Inspected final wide, medium, narrow and deep-narrow dark images.
- Focused validation: `npx vitest run src/renderer/src/MagicNotesWorkspace.test.tsx
  src/renderer/src/MagicNoteEditor.test.tsx src/renderer/src/MagicCanvasEditor.test.tsx`
  passed 102 tests. `npm run typecheck` and `npm run lint` passed. No full suite run.
- Scope: actual Windows Electron renderer with an in-memory DesktopApi fixture,
  not a packaged full-App or persistent-IPC validation. No model calls, runtime or
  remote changes, commits, or user-data writes.

## 2026-09-19: Canvas Action Placement

- Canvas creation places Analyze and Save at the right of the type selector;
  editing places Analyze, Cancel and Save in the record header. Save remains the
  primary action. Canvas hints and footer actions were removed, including unused
  English/Chinese locale keys. Text actions and existing handlers are unchanged.
- Focused workspace/editor tests: 2 files, 93 passed. Typecheck and lint passed.
  Coverage includes all three comment modes, top placement, order, no duplicate
  footer, cancellation, saving and manual/automatic analysis. No full suite run.
- A Temp Electron/Vite probe uses production Workspace, Fabric, Quill and CSS
  with an in-memory DesktopApi fixture. Creation and editing were checked at
  1300px and 560px window widths for top placement, visible Save and no horizontal
  document overflow. Screenshots are `canvas-actions-{create,edit}-{wide,narrow}.png`
  in the Temp opencode directory. No real model calls were made.

## 2026-09-19: Review Corrections

- Fixed local creation selecting an Agent's concurrent append. The database
  returns the exact `createdEntryId` alongside detail, typed through shared API
  and preload. The workspace uses that ID for selection, analysis and subsequent
  edits. Existing Agent/MCP note projections retain their public shape.
- Text-edit save/cancel now use the shared analysis cleanup: pending timers and
  queued content are removed, late comments are ignored, and abandoned settings
  preparation cannot dispatch a draft request. The composer content is independent.
- Local and external deletion reconcile the actual selected ID when no dirty
  editor must be retained. A later append no longer changes the fallback selection.
- Thumbnail abort immediately invokes core destruction, whose synchronous phase
  cancels PDF/Fabric work. Final cleanup awaits the same promise and removes the
  temporary surface. Regression tests cover both unmount and content replacement
  while capture is pending, and verify the next queued thumbnail completes.
- Post-fix focused run: **13 files, 257 passed, 0 failed**. Coverage includes
  `MagicNotesWorkspace`, `MagicCanvasThumbnail`, editor/content/core/model tests,
  production canvas IPC integration, note storage, assistant database, MCP gateway
  and preload note events. `npm run typecheck` and `npm run lint` passed.
- The user reported a full-suite result of **4,713 passed, 0 failed before these
  review corrections**. That result does not validate the fixes above. No full
  suite or Electron probe was rerun in this correction pass. Model calls: 0.

## 2026-09-19: Record Index Header Toggle Correction

- Moved the record index toggle immediately before New record in the detail
  header, retaining its accessible name, title, controls and expanded state.
  Collapsing hides the whole index and removes its grid column and border width.
  Narrow layouts use the same toggle for a 168px overlay below the header, with
  no reserved rail. This supersedes the 40px rail described in the earlier run.
- Focused validation: `npx vitest run src/renderer/src/MagicNotesWorkspace.test.tsx
  src/renderer/src/WorkspacePrimitives.test.tsx` passed 130/130 tests.
  `npm run typecheck` and `npm run lint` passed. No full suite was run.
- Actual Electron geometry checks compiled the current Workspace and production
  CSS with fixture note data, covering window widths 1300, 960, 700 and 375px with
  AI both open and closed. Wide stream widths increased by exactly 168px on
  collapse; narrow stream widths stayed at 687.43 and 362.29px. Hidden index
  geometry was zero, closed streams began at the layout's left edge, and no
  horizontal overflow occurred. The header toggle remained hit-testable directly
  before New record. Native Tab skipped hidden records, programmatic focus on
  hidden records failed, Enter reopened the index, and narrow Escape restored
  toggle focus. AI widths were unchanged by index toggling.
- Evidence: `C:/Users/jiang/AppData/Local/Temp/opencode/record-index-results-Xvgnsw/results.json`.
  Reproduce with `node C:/Users/jiang/AppData/Local/Temp/opencode/run-record-index-geometry.mjs`.
  This checks an isolated Electron renderer, not the full App shell or storage
  path. Model calls: 0.

## 2026-09-19: Continuous Stream and Save Baseline Correction

- Restored all entries to the continuous stream, including while composing. The
  168px left index and independent right AI pane collapse separately. Index and
  AI source clicks scroll without discarding drafts or remounting the editor.
  At widths up to 800px the index uses a 40px rail with a 168px drawer; AI retains
  its bounded bottom layout. This supersedes the single-record interaction below.
- Dirty checks now compare against the editor's initialized content. Canvas waits
  for its initial flush before enabling input or reporting readiness; text reports
  Quill's initialized Delta. Save/analysis revisions remount with a fresh baseline,
  while unchanged background revisions retain it. Failed writes do not advance it.
- The actual saved formatted-text callback had the same values but a different
  Delta field order (`insert, attributes` in storage; `attributes, insert` from
  Quill), reproducing the old false dirty comparison. Saved PDF content matched
  both the readiness callback and subsequent flush in the final probe.
- Final focused validation: 15 files / 222 tests passed, covering Workspace, both
  editors, thumbnail/content, shared primitives, canvas core/model, analyzer, file
  storage, production canvas IPC and canvas text. `npm run typecheck` and
  `npm run lint` passed.
- The full suite completed with 4,730 passed, 1 failed and 67 skipped (713.99s).
  Its sole failure was the shared contrast test finding the first dark descendant
  rule instead of the root token block. The test now matches the exact root
  selector; all 36 shared primitive tests passed afterward, also included in the
  final 222-test run. The full suite was not repeated after that test fix and the
  final editor initialization regression additions.
- Actual Electron 43.2.0 validation used built renderer assets over `file://`, the
  production preload, IPC handlers, AssistantDatabase and note files. It verified
  three simultaneous entries, real thumbnail pixels, scroll-only draft retention,
  independent collapse, text/canvas create and update followed by a clean return,
  a new post-save edit requiring confirmation, and a real revision conflict keeping
  the failed draft. A two-page PDF survived database reopen and three consecutive
  saves in the same editing context, with unchanged PDF bytes, advancing revisions
  and no prompt on return. Six entries remained mounted through the layout checks.
- Layout captures covered light/dark at content widths 1287, 947, 547 and 362px,
  with no document horizontal overflow. Narrow drawer opening, 168px geometry,
  record navigation and automatic closing passed. Temporary evidence is under
  `C:/Users/jiang/AppData/Local/Temp/opencode/canvas-sqlite-N9japl/`; reproduction:
  `node C:/Users/jiang/AppData/Local/Temp/opencode/run-canvas-sqlite.mjs continuous-notes.html`.
  The earlier development-server attempt hit Vite PDF dependency optimization;
  the built-asset run passed. This validates the production feature path in an
  isolated Electron window, not the full App shell or a packaged distribution.
- `node tests/magic-canvas-wheel.electron.mjs` passed all 34 wheel and full-page
  height checks. No storage/core wheel changes or model calls were needed.

## 2026-09-19: Single-Record Workspace (Superseded)

- Note detail mounts one selected record or an explicitly opened new-entry editor.
  Saving a new entry selects it; further saves update the same ID and use revisions
  returned by saves and automatic comments. Record/AI source switches share draft
  confirmation, and clean external changes refresh without replacing dirty drafts.
- A collapsible Records / AI comments region defaults to Records. Each canvas
  record has one real first-page thumbnail with total page count; text records show
  summaries. Visible thumbnails render serially and capture only page zero at 240px.
  The main editor and side region scroll independently; narrow layouts retain the
  bounded bottom region. UI contract: [design system](../../../UI-DESIGN.md#137-魔法笔记).
- Focused validation: 9 files / 142 tests passed across workspace, canvas editor,
  content, shared primitives, canvas core/model and canvas IPC integration.
  `npm run typecheck` and `npm run lint` passed. No full `npm test` run in this task.
- Actual Electron renderer probe used production Workspace, Quill, Fabric and CSS
  with an in-memory DesktopApi fixture. It verified one main entry, real thumbnail
  pixels, one thumbnail for a two-page entry, record switching, independent scroll,
  collapse/reopen, AI switching, discard/cancel, AI and todo source selection,
  returning to todo context, and preserving canvas drafts through external updates
  and deletion. One create followed by three updates included two
  canvas updates and continuing to edit a newly created record. At 547px content
  width the document scroll width remained 547px. This is renderer validation,
  not a complete App-shell or persistent-IPC end-to-end run.
- Reproducible local probe: `C:/Users/jiang/AppData/Local/Temp/opencode/run-single-entry-probe.mjs`;
  screenshot: `single-entry-narrow.png` in the same temporary directory.
- Existing `node tests/magic-canvas-wheel.electron.mjs` passed all 34 Electron
  checks for wheel behavior and full-page editor/viewer height at 900px and 360px.
  Storage, wheel and page-height behavior were retained. Model calls: 0.

## 2026-09-19: Full-Page Canvas Height

- Removed fixed saved-viewer and composer heights. Natural layout includes the
  current paper, toolbar and padding, with outer vertical scrolling and inner
  horizontal scrolling. Different page sizes still paginate within one entry.
- `node tests/magic-canvas-wheel.electron.mjs`: 34 checks passed in Electron
  43.2.0, including editor/saved-viewer geometry at 900px and 360px, portrait to
  landscape pagination, no inner vertical or outer horizontal overflow, and
  native outer vertical scrolling. This mounts the production core with product
  CSS and representative wrappers, not the complete App shell. The original
  wheel fixture has an explicit test-only height constraint to retain both-axis
  coverage; edge tests wait for the compositor after programmatic scrolling.
- Focused canvas/editor/content/workspace tests: 7 files, 95 tests passed.
  Full typecheck and lint passed; the final probe edit also passed focused lint.
  The full test suite was not rerun for this height-only change. Model calls: 0.

## 2026-09-19: File Storage and Schema 38

- Replaced SQLite body payloads with file-backed rich-text and canvas entries.
  SQLite retains metadata, membership, indexes, revisions, todos and comments;
  hydrated API content stays compatible. File layout, write/repair semantics,
  migration and backup requirements are defined in the
  [storage contract](./technical-design.md#file-storage-and-writes).
- The startup worker converts one entry per transaction and verifies hydrated
  readback before clearing the legacy payload. The original implementation checked
  the freelist on every attempt. This was narrowed by the September 21 startup
  fix and the September 26 structure-upgrade fix: only a required legacy
  conversion enables reclamation, with its decision retained for same-startup
  retries, not later launches. Current rules are in the
  [migration contract](./technical-design.md#schema-38-migration).
  Committed
  saves/deletes/resets remain successful when manifest or GC cleanup fails;
  failures are logged and cleanup is retried on later access or reopen.
- Storage implementation handoff reports 135/135 focused tests passed across
  `magic-note-storage`, `assistant-database`, `assistant-storage-upgrade` and
  `canvas-ipc.integration`, with full `npm run typecheck` and `npm run lint`
  passing after the review fixes. Filesystem rename/rm failure injection uses
  real SQLite and files. A 1 MiB PDF retained its binary mtime across 20 updates
  while SQLite growth stayed below 2 MiB; the migration regression verified
  more than 2 MiB of physical shrink and restored SQLite plus the notes tree.
- Session validation reports the real Electron -> IPC -> SQLite/files path
  successfully created text, image and canvas/PDF entries, completed three
  consecutive updates and reopened persisted data after process restart.
  Migration also passed with an on-disk schema 37 fixture. This was a constructed
  fixture, not a user's historical database; no real user database was migrated.
  Actual model calls for this storage validation: 0.
- Backups require coordinated SQLite and `notes/` copies while writes are paused
  or the app is closed. No product one-click backup was added.
- Final full test run: 4,705 passed, 3 failed, 67 skipped (760.91 seconds).
  All three failures were in `acp-remote-runtime.test.ts`, which was being changed
  concurrently: a launch-response schema mismatch and two channel-close recovery
  assertions. That file subsequently passed all 100 tests on a targeted rerun.
  No note-storage test failed; this does not claim a second all-green full run.

## 2026-09-19: Canvas Wheel Navigation

- The shared canvas viewport explicitly handles horizontal and vertical wheel
  input in annotation, flow-text and read-only modes. Shift with vertical-only
  input scrolls horizontally. Ctrl input was initially left to the browser;
  the View Zoom update below assigns Ctrl/Command + wheel to canvas zoom.
  Default scrolling is prevented only when the viewport actually moves; page
  scrolling remains available at boundaries or without canvas overflow.
- Removed scroll-chain containment. The Electron baseline reproduced boundary
  trapping, but not a universal failure of native horizontal input. The new
  Electron regression passed 30 scenarios; focused unit tests passed 13 tests.
  Run `node tests/magic-canvas-wheel.electron.mjs` to repeat the native-input
  fixture. It does not validate a physical mouse or the complete App shell.
- Typecheck and lint passed. The full test run during this fix reported 4,682
  passed, 67 skipped and one unrelated Agent package inventory timeout.

## 2026-09-19: Canvas View Zoom

- Implemented editor/read-only zoom using the shared core. Controls and view-only
  invariants are documented in the
  [canvas reference](../../../src/renderer/src/magic-canvas/README.md#view-zoom)
  and root UI design. The persisted model and export dimensions are unchanged.
- Real PDF plus flow validation reproduced an existing cleared-background defect:
  automatic pagination reassigned an unchanged canvas width/height, erasing its
  bitmap. Layout now retains the bitmap when dimensions are unchanged.
- Focused validation passed 9 files / 140 tests: `canvas-wheel`, `canvas-flow`,
  `canvas-note`, canvas `model`, `MagicCanvasEditor`, `MagicCanvasThumbnail`,
  `MagicNoteContent`, `MagicNotesWorkspace`, and `tests/canvas-core.electron.test.ts`.
- `node tests/magic-canvas-wheel.electron.mjs`: 41 checks passed in Electron 43.2.0.
  Native input covered pen coordinates and object move/scale at 50% and 200%,
  second-page Quill click/typing, Ctrl wheel, ordinary/Shift/diagonal wheel and
  boundary propagation. Real PDF background pixels, unchanged PNG captures and
  794-by-1123 output dimensions, stable flow pagination, zero view-only changes,
  readonly controls, displayed page heights and fit-width resize all passed.
  Dark narrow layout included a real 560px window resize across the responsive
  padding breakpoint while the host width remained 360px.
- `npm run typecheck` and focused ESLint on all six changed JavaScript/test files
  passed. Final `npm run lint` encountered two `react-hooks/immutability` errors
  at lines 18/27 of concurrently added `src/renderer/src/FloatingPortal.tsx`;
  those parallel changes were left intact. `git diff --check` passed.
- No full test suite, production build, physical-device test or macOS session was
  run in this change. Meta-wheel is covered by focused tests. The Electron fixture
  uses production canvas modules/styles with real Fabric, Quill and PDF.js; it
  does not claim complete App-shell or release-package validation. No model calls
  or commits were made. Deployed Agent paths are unaffected.

## 2026-09-19: Single Navigation Button and Unframed Note Detail

- Replaced the two header tabs with one destination-labelled button and icon,
  immediately before New note. Switching retains the same button and restores
  focus to it. The list section keeps its localized accessible name; tab roles
  and references are removed. Navigation still uses the existing draft guard.
- Note detail removes the surrounding layout border/radius and stream padding.
  Composer and entry borders, page margins and the AI divider remain. Overview
  cards and the independent todo layout retain their frame and spacing.
- Focused workspace, editor, shared-primitives and i18n suites passed 122 tests.
  `npm run typecheck`, `npm run lint` and `git diff --check` passed. The full suite
  was not rerun for this change, as requested.
- Updated the existing `magic-notes-render-electron.cjs` probe in the session's
  `opencode` temporary directory and ran `magic-notes-render-run.cjs` against the
  current workspace component and real Quill in Electron. At 1280x820, 600x760,
  600x520 dark and 420x640, the switch measures 104x36px and precedes New note.
  Pointer and Space activation restore switch focus; no tab semantics remain.
- Computed detail border/radius and stream padding are all zero. Composer and
  entry borders and the AI divider remain 1px. At 1280px, closing AI expands the
  stream from 927px to the full 1216px layout width. Narrow layouts keep only the
  native scrollbar width between layout and content, with no horizontal overflow.
  AI moves below the editor and closing it increases editor height.
- The same probe passed card/scroll return, actual Quill draft cancellation and
  discard, todo split/narrow layouts, source-note return, creation and completion
  filters. Screenshots were reviewed; results are in
  `magic-notes-render-results.json`. Console errors: 0; model calls: 0. Data and
  AI output use fixtures. The esbuild probe emits an existing IIFE/import.meta
  warning for the canvas PDF module; this run does not exercise PDF import.

## 2026-09-18: Integrated Canvas and Validation

Historical snapshot before file storage: the embedded payload and schema 37
statements below describe this stage only. Current persistence and its validation
are recorded in the schema 38 entry above.

- Implementation is complete across the workspace, PeopleLib Fabric + Quill
  editor/viewer, shared v1/v2 contract, preload/IPC, SQLite and AI analysis.
  Available operations include paged flow text, pen/highlighter, selection and
  transforms, floating text, images, PDF import/native text extraction and raster
  PDF export. Saving is manual; undo/redo is local to the page or Quill mode.
  The toolbar has no PNG download action; PNG capture is an API used for analysis.
- Assets are embedded in SQLite `content_json`, not a separate resource table.
  Schema 37 is a compatibility marker without conversion of existing records.
  Flow checklist identity survives object moves and completion writes back to
  flow. MCP exposes readable canvas metadata/text and rejects plain-text
  replacement. See the [technical contract](./technical-design.md).
- Entry, draft and canvas-source todo analysis use the default model's
  `supportsImageInput`: complete page captures plus extracted text, or labelled
  text-only fallback. Purely visual entries/drafts fail clearly with a text-only
  model. Canvas `immediate` mode explicitly offers manual analysis;
  `after-save-auto` catches capture/settings errors without blocking storage.
  Text-only entry comments survive equal `plainText`; layout changes invalidate
  visual comments and trigger renewed analysis in after-save-auto mode.
- Confirmed interactive validation used the real workspace, preload, registered
  IPC and SQLite to save an image and a two-page PDF, reopen them, and complete
  three consecutive saves successfully. This covers persistence beyond the
  earlier renderer-only fixtures. The temporary probe uses
  `canvas-sqlite.tsx`, `canvas-sqlite-main.ts` and `run-canvas-sqlite.mjs` under
  the session's `opencode` temporary directory.
- The isolated canvas core probe passed with a Vite production build loaded via
  `file://` and the unchanged application CSP, including PDF import, PNG capture
  and raster PDF download. The export review also verified the 20,000-character
  flow boundary and list markers in captured pages and re-rendered exported PDF.
  These are core rendering/export results, distinct from workspace persistence.
- Regression coverage includes storage reopening, checklist writeback, comment
  retention/invalidation, revision conflicts, MCP protection, renderer integration
  and analysis input selection. The preload/IPC integration suite uses real
  SQLite but mocked Electron transport and model output; it is not evidence of
  a live model request.
- Final `npm run typecheck`, `npm run lint` and `npm run build` passed. The full
  test rerun completed with 4,665 passed, 7 failed and 67 skipped. Failures were
  in Agent packaging (missing compound-package fixture and an inventory timeout)
  and activity record/DOM reuse assertions. Those files were under concurrent
  modification; this is not a fixed-snapshot all-green result. No Magic Notes or
  App regression failed in that run. The earlier two App failures from eager
  PDF.js loading were fixed with on-demand PDF imports and passed their targeted
  rerun; core/editor/workspace focused coverage passed 87 tests.
- Live provider validation was blocked before any request: an isolated Electron
  process could not decrypt the configured default model credential
  (`runtime-model-credential-unreadable`). Settings were only read and remained
  unchanged. Actual model calls: 0. Runtime request tests verify image input and
  text fallback, but do not establish successful live provider generation.
- This canvas change does not alter the deployed Agent runtime or the
  desktop-to-Agent production path, so it requires no separate remote Linux
  validation. Concurrent runtime work has its own validation scope.

## 2026-09-18: Stable Todo Split View and Header Navigation

- Supersedes the inline task expansion described in the earlier entry below.
  Wide containers now keep the grouped task list on the left and instructions,
  source and AI in one right detail pane. Narrow containers retain the mounted
  list and offer on-demand detail with an explicit return. Source-note return
  preserves task context. Header tabs precede New note; filters follow search.
- Focused workspace, editor and shared-primitives suites passed all 93 tests.
  `npm run typecheck` and targeted ESLint passed. No full `npm test` was run.
- Reused the temporary Electron renderer probe at 1280x820, 600x760,
  600x520 dark and 420x640. The 134x36 header switch precedes New note at all
  four sizes. Search/filter share a row at 1280 and 600; filters wrap at 420.
  The wide list's width, top, scroll and adjacent row coordinates remain equal
  before and after task selection/switching. Narrow returns preserve nonzero
  list scroll and restore focus. No horizontal overflow or console errors.
- Also verified source-note round trips at all sizes, actual Quill draft
  confirmation, note-card return, AI visibility, task completion/status filters,
  AI fixture results, creation and Chromium keyboard activation.
- Visible-window capture initially failed with Electron `UnknownVizError`.
  Final probe uses Electron offscreen rendering at scale 1, pointer input and
  Chromium DevTools keyboard input. It runs production React/Quill/CSS with
  in-memory API fixtures, not the full App/Main/SQLite/model path. Model calls: 0.
  Evidence remains under the temporary `opencode` directory in
  `magic-notes-render-results.json` and `magic-todos-*-expanded.png`.

## 2026-09-18: Independent Todo Task View

- Replaced todo full-page navigation with a grouped task list and one inline
  expansion for instructions, source content and AI comments. Completion works
  directly in each row. Search/status controls stay above the scrolling list;
  source-note navigation retains expansion, filters and initiating focus.
- Kept the note-card overview and note editor/AI layout. Notes/To-dos PageTabs
  now size to their contents at desktop and narrow widths. Source failures offer
  an inline retry alongside the existing notification.
- Focused command: `npx vitest run src/renderer/src/MagicNotesWorkspace.test.tsx src/renderer/src/MagicNoteEditor.test.tsx src/renderer/src/WorkspacePrimitives.test.tsx`:
  93 tests passed. `npm run typecheck` and ESLint on the workspace, its tests and
  both changed locale modules passed. Full `npm test` was not rerun, as requested.
- Reused the isolated Electron renderer probe at requested content sizes
  1280x820, 600x760, 600x520 (dark) and 420x640. All four todo views retained
  18 tasks, inline expansion, independently scrolling lists and no horizontal
  overflow or detail/AI sidebar. Tabs measured approximately 133x35 CSS pixels.
  Note-card navigation, actual Quill draft confirmation, AI visibility, source
  navigation, direct completion, status filters and inline AI fixture output passed;
  the renderer reported no console errors.
- The probe uses production React, Quill and CSS with in-memory API fixtures and
  isolated Electron sessions; it does not validate Main/SQLite or a live model.
  Model calls: 0. Scripts, screenshots and JSON results remain in the existing
  temporary `opencode/magic-notes-render-*` probe location.

## 2026-09-18: Card Overview and Detail Navigation

- Replaced the persistent inner list with a responsive card overview and explicit
  detail navigation. Search, todo filters, overview scroll and initiating focus
  survive a round trip. Creation opens the new note; todo source navigation returns
  to the todo overview. Back navigation protects entry and title drafts.
- Kept AI visibility and resizing preferences, removed obsolete list resizing,
  and capped stacked AI height so short windows retain usable editor space.
- Focused workspace, editor and shared UI suites passed 90 tests. Typecheck and
  full lint passed. The first full test invocation exceeded its 200-second limit.
- Isolated Electron rendering exercised the actual workspace, Quill and CSS at
  1280x820, 600x760, 600x520 (dark), and 420x640. Navigation, creation, todo-source
  jumps, draft confirmation, AI visibility, scroll and focus restoration passed.
  These checks used in-memory API fixtures, not Main/SQLite integration; no real
  model calls were made. Canvas functionality is outside this layout change.

## 2026-09-17: Note List Action Menu

- Moved pin/unpin and whole-note deletion from the editor header to each note's
  action menu, following the [UI design system](../../../UI-DESIGN.md#137-魔法笔记).
  The menu uses existing update/delete IPC and shared destructive confirmation.
- Added regression coverage for menu keyboard behavior, portal placement,
  dismissal, pin ordering, revision failures, deletion and retained drafts.
- The focused Magic Notes suite passed 42 tests. The combined Magic Notes,
  conversation and shared-primitives suites passed 332 tests. Typecheck and
  targeted ESLint passed.
- Full `npm test`: 370 files and 4,440 tests passed, 2 files and 3 tests failed,
  9 files and 67 tests skipped. Two heartbeat migration fixtures relabel a current
  database as an old version and fail on the existing `pinned` column. One
  OpenCode runtime-reuse request timed out; its two tests passed on isolated rerun.
- Full lint reported 22 `document` no-undef errors in the unrelated, untracked
  `docs/features/story-graph/demo.js`. No unrelated files were changed to resolve
  these validation failures. Interactive Electron and touch verification remain
  unperformed.

## 2026-09-15: Automatic External Refresh

- Implemented the shared-database notification and Main/preload subscription
  described in [technical design](./technical-design.md).
- The open workbench reloads external changes while retaining current selection
  and unsaved drafts. Deleted notes and edited entries retain drafts with an
  explicit explanation. The cancelled manual-refresh proposal is not implemented.
- An initial completed `npm test` run passed 357 files and 4,201 tests, with
  9 files and 67 tests skipped (680.45 seconds). The first invocation had exceeded
  the command tool's 120-second limit.
- After three additional renderer race/retry tests, the final `npm test` run
  reported 355 files and 4,202 tests passed, 9 files and 67 tests skipped, and two
  unrelated timeout failures: the large offline dependency inventory test in
  `tests/agent-package.test.ts` (60 seconds), and the two-project OpenCode case in
  `src/main/agent/local-runtime-reuse.test.ts` (40-second request timeout).
- Rerunning those two files together passed 24 tests with one skipped in
  103.71 seconds, without source or timeout changes. The final renderer/preload
  focused run also passed all 38 tests. No Magic Notes regression failed.
- `npm run typecheck` and `npm run lint`: passed. The new required subscription
  method is also present in the application test API fixture.
- Validation uses production SQLite and Agent/MCP gateway code, the production
  preload with mocked Electron transport, and renderer interaction tests. An
  interactive Electron window was not exercised. No deployed Agent code or
  desktop-to-Agent protocol changed, so no separate Linux Host scenario applies.
