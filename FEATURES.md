# GoodBuddy Feature Matrix and Roadmap

**English** | [简体中文](./FEATURES.zh-CN.md)

This document records the capabilities available in GoodBuddy and its roadmap.
Unchecked items are not included in the current release unless the item says
otherwise.

## Status

- [x] Completed
- [ ] To implement

Status describes implementation, not publication or test coverage. Validation
records are listed separately and do not introduce another feature status.

## Feature Matrix

### Desktop foundation, workspaces, and context

- [x] **Conversation working directories**: The paperclip menu selects local
  folders or folders on the project's SSH host. The model receives absolute
  paths, not directory contents; the process working directory and permissions
  do not change. The selection is per conversation for this window, and queued
  messages retain their own paths.
- [x] **Cross-platform desktop application**: Supports Windows, macOS, and
  Linux release targets on `x64` and `arm64`.
- [x] **Chinese hardware and operating-system coverage**: Standard Linux
  packages target compatible x64 and arm64 environments, including UOS, Kylin,
  Hygon, Zhaoxin, Kunpeng, and Phytium systems. This is not vendor certification.
  LoongArch has a separate experimental loong64 preview outside standard
  releases and automatic updates; it is built only on explicit request. See the
  [preview boundaries](./docs/development/loongarch-preview-build.md).
- [x] **Configurable global shortcut**: Enable, disable, or record an Electron
  accelerator under Platform Features / General. The recorder previews the
  keys as they are pressed and Save shortcut applies the combination. The default remains
  `CommandOrControl+Shift+Space`; if registration conflicts or saving fails,
  GoodBuddy keeps the previously registered shortcuts and shows an actionable
  status.
- [x] **Projects, independent conversations, and conversation branches**:
  Isolates context by project and manages conversations, attachments, and Git
  workspace changes. A stable local conversation can be copied into an
  independent branch; the branch retains a source badge but does not copy
  Tasks, queues, or artifact ownership. The project selector distinguishes
  local, managed SSH, and remote messaging-channel projects. Managed SSH
  projects are grouped by Host, with the real Agent connection state on the
  Host heading and only the remote path on each project row.
- [x] **Edit a sent message and regenerate**: Edit a user message to start a new
  branch containing only its earlier history and the revised request. The
  original conversation and composer draft are preserved. Attachments can be
  retained, removed, or added; the branch provides a link back to its source.
  Existing file changes and external actions are not undone. See the
  [feature and validation record](./docs/features/message-edit-branch/README.md).
- [x] **Cross-project conversation activity**: A shared activity entry lists
  running conversations and conversations needing attention across projects,
  including older conversations with live work. Anchored project-to-conversation
  menus provide keyboard navigation and exact conversation opening without a
  full activity dialog. The summary hides when idle, long conversation submenus
  scroll independently, and project selection continues to show activity counts.
  Successful background conversations retain a completion notice during the
  current client session until their chat is visible and loaded, not across restarts.
- [x] **Pinned conversations and complete saved history**: Pin common
  conversations and retain their position after restart. Lists and search no
  longer stop at 100 conversations, and consecutive sends no longer truncate
  saved history beyond 500 messages. Model context limits still apply;
  previously lost messages cannot be restored.
  Pinned and unpinned groups order by the latest message creation time,
  keeping positions stable during streaming text and tool updates.
- [x] **Optional desktop task notifications**: A default-on switch under
  Platform Features / General immediately controls system task reminders.
  In-app notifications remain available independently; General settings group
  shortcuts, conversations and notifications, and the working directory.
- [x] **On-demand contextual help**: Supplementary page and settings
  explanations use shared title- or field-adjacent help controls with mouse
  and keyboard access. Important operation consequences and errors remain visible.
- [x] **Compact conversation controls**: Composer options share a compact
  settings panel while Runtime, mode, sending, and queue controls remain
  available. Conversation search has an inline clear action that restores the
  scoped list and returns focus to the input. New conversation and expandable
  search share one row. Composer shortcut hints reflect successful registration
  and saved settings, without being overwritten by late startup responses.
- [x] **On-demand conversation history**: Lists load lightweight summaries
  rather than every conversation's process metadata. Opened and active
  conversations retain full details; search, copy, export, continued requests,
  and remote pending questions remain available. Unchanged image reconciliation
  does not resend saved messages, and idle acknowledged details follow the
  existing view-cache lifetime. See the
  [history loading and retention rules](./docs/features/assistant-workbar/execution-history-storage.md#会话列表读取与前端保留).
- [x] **File, screenshot, window, and clipboard context**: Added to model
  context only after explicit user selection. Paste one or more supported local
  files into the chat composer with `Ctrl+V` to add attachments, using the same
  progress and limits as the attachment button. Text and screenshot
  paste remain available. See [attachment rules](./docs/features/document-processing/prd.md#321-聊天附件入口).
- [x] **Original files for every attachment**: Attach any file type, up to
  512 MiB in total per message. GoodBuddy places the originals in the
  conversation folder of the local or SSH workspace before execution and gives
  the AI their paths, for every Runtime. Documents are parsed in the background
  to add their text; parsing can be skipped or retried, and a failed parse still
  sends the original. Processing depends on available tools; this is not native
  audio/video understanding. See
  [validation](./docs/features/document-processing/progress.md#2026-12-26-全类型原件投递与可跳过解析).
- [x] **Text recognition in image-based PPTX files**: With local OCR configured
  and an OCR-enabled parsing workflow, embedded PNG, JPEG, and WebP images are
  recognized alongside native text, retaining slide locations. OCR releases
  model memory after 60 seconds without active or queued work and reloads on
  demand; fast text/index modes still skip OCR. See the
  [parsing behavior and real-file evidence](./docs/features/document-processing/chat-attachments-technical-design.md).
- [x] **HTTP OCR and persistent attachment previews**: Configure HTTP
  PaddleOCR-VL under Settings > Document Parsing, shared by chat documents and
  knowledge imports. Saves originals and extracted images and provides
  text/image/detail previews, explicit image-to-text actions, and selecting
  document images into a named conversation draft before sending. Ordinary chat
  images use image input by default. When the effective model or Runtime does not
  support it, the message is still sent with only the original file and its path.
  This adds no Store entry; Local Inference Monitor manages local
  services only. Real validation covers Windows, direct visual input, and managed
  OpenCode on the shared Linux Host. Deployment-specific advanced OCR models and
  other Runtime combinations need separate verification. See
  [scope and evidence](./docs/features/document-processing/README.md).
- [x] **Per-file workspace diffs**: Changed files expose separate staged and
  unstaged diffs, including deleted, renamed, and untracked files. Refresh
  reloads the selected diff, browsed directory, and expanded directories; more than 50 changes
  remain accessible through incremental loading.
- [x] **Workspace file and Git management**: Create, rename, move, and delete
  files or directories, inspect properties, search and switch local or remote
  branches, create branches, explicitly Fetch, and browse commit history and
  per-file commit diffs. File and Git controls are grouped by view, branch
  search uses the shared compact form style, and subdirectories retain text
  breadcrumbs without an isolated root icon. Commit history stays docked at
  the bottom, initially expands to half the Git content area, and supports
  resizing with independently scrolling panes and one shared refresh action.
  Project switches automatically detect Git without reusing another project's
  status. File and Git errors use application notifications in the workbar;
  click Fetch again to retry a failed fetch. Moves stay inside the workspace,
  deletion requires confirmation, and branch conflicts never trigger automatic
  stash or discard. Managed SSH operations require Agent `0.11.23`.
- [x] **Rich responses**: Supports GitHub Flavored Markdown, LaTeX math,
  constrained Mermaid diagrams, and interactive in-conversation HTML previews.
  Mermaid's large-diagram viewer keeps all edges reachable when zoomed and
  exports the complete diagram as PNG, independently of zoom and pan.
  Complete HTML and HTML code blocks can be previewed in place after an Agent
  reply finishes, with icon actions to reveal the source or open a full-screen
  preview. The feature is on by default and can be disabled under Platform
  Features / General. Previews support scripts, external resources, network
  requests, and forms while remaining isolated from application APIs.
- [x] **AI response and full-conversation copy**: Completed AI responses expose
  a bottom action that copies Markdown source without reasoning, tool logs, or
  citation metadata. Full-conversation copy uses the same validated
  Preload/Main clipboard path.
- [x] **Assistant workbar, multiple terminals, and resizable layouts**: The
  toggle sits beside the theme switch. The right workbar uses a persistent “+”
  capability catalog and application tabs.
  Task Center and Workspace are permanent singleton tabs; browser tabs are
  independent instances. Task Center can show the current project or all projects,
  and retains the selected scope with the layout. Tasks without a project appear
  under all projects with an “Unbound project” label.
  Task Center can load older visible task history; later refreshes retain loaded
  pages. Browser, terminal and workbar instances no longer use the former fixed
  instance counts, while output, cleanup and ownership rules remain.
  Users can open multiple independent terminals for the current local or
  managed SSH project with bounded output, resizing, termination, and explicit
  reconnection. Closing a terminal tab ends its Shell; restarting the app
  restores only an ended tab description and never restarts the Shell. The
  main sidebar and Magic Notes editor's AI pane support pointer and keyboard
  resizing. The AI pane remembers its visibility and width, and stacks below
  the editor at narrow widths.
- [x] **Conversation view panel and detached windows**: Open several conversations
  in a 1 × 1, 1 × 2, 2 × 1, or 2 × 3 panel. Each cell has its own composer
  and retains its terminal, browser and file state when switching, closing or
  reopening cells. Detached windows support attachments, mentions, editing
  messages and opening references without changing the main window's workspace.
- [ ] **Project Agent Space** (planned): Unifies roles, knowledge, Skills/MCP,
  models, capability assignments, budgets, and timeouts in a Project, with reusable
  templates.
- [x] **Workbench and classic layouts**: Workbench is the default for new
  installations and upgrades without a saved choice. Its application rail,
  page-specific second column and full-height workbar keep conversation lists
  on the chat page only. Settings > Appearance > Interface layout preserves an
  explicit choice, including Classic. Page insets, narrow layouts, composer
  corners and branch-source links follow the shared page standard.
- [x] **Store and navigation**: The Store opens on Local, with tabs for
  built-in apps, connectors, Skills, MCP and Runtimes. Obsidian has an enable
  switch and a settings button for vault scope, connection tests and Runtime assignments. Skills and MCP
  moved out of Settings and preserve drafts when switching visited tabs within
  the same dialog. Application order is fixed, not user-reorderable. Knowledge
  is always enabled but can be unpinned; other page apps have their supported
  enable/pin controls. Local Inference Monitor is a dialog opened from Apps or
  Store, never a pinned navigation page; its historical saved pin
  remains stored but has no effect. Device Sharing is on by default and never registers the device by itself.
  Supervisor keeps explicit enablement choices, retains plans/history when
  disabled and does not create automatic plans when enabled.
  Settings changes synchronize across entry points; stale reads do not replace
  newer state. Local Inference Monitor exposes service controls and measured
  resource information, not task history; TTS remains unavailable.
  See the [UI rules](./docs/features/application-tool-navigation/ui-design.md)
  and [development evidence](./docs/features/application-tool-navigation/progress.md).
- [x] **Device registration and knowledge sharing** (implemented in source): Device Sharing is
  on by default and can be turned off in Store; a saved choice is preserved. Disabling leaves the page without deleting shared files.
  Open it from Apps or Store, save a service URL and device name, register the
  device anonymously or with a member account, and browse registered devices. The default service is
  `http://127.0.0.1:8787`. A compatible ShareServer uses dedicated device credentials retained across
  restarts and reports pending, rejected, disabled, and approved registration states. Devices registered
  with a member account can share file-backed documents from a local knowledge base (up to 10 MiB each)
  as that member's ShareServer files, update them when the local file changed, and stop sharing (the
  server file moves to the trash). URL-imported documents are not shareable. The former metadata
  publication catalog was removed. See [scope and validation](./docs/features/device-sharing/README.md).
- [x] **Import published ShareServer model configurations**: Registered devices
  fetch a compatible server's catalog and explicitly import gateway/custom
  endpoint configurations. Credentials are supplied in model settings afterward.
  Imports preserve the default model and existing entries; there is no automatic
  update, and replacing an imported configuration requires deleting it first.
- [x] **ShareServer remote device tasks**: Approved registered devices can receive
  allowlisted heartbeat tasks to refresh published model configurations, collect
  bounded diagnostics, install or update compatible Skills and Pi packages, and
  add MCP services. Devices choose the newest compatible version, skip existing
  connections and downgrades, and return bounded receipts; this path does not
  execute shell commands, scripts, or file paths.
- [x] **Member registration and server-hosted personas**: Register anonymously
  or with a member account, then configure a persona's model, instructions,
  several instruction Skills, available server knowledge, server-side external
  knowledge bases and member/group access on a compatible ShareServer.
  Edit, pause or withdraw published personas; server-hosted execution remains
  available while the publishing device is offline. Publishing does not
  automatically upload local projects, memories, files or credentials.
  Ask a published persona on its page, or type `@` in a conversation to send it
  one question; the persona answers directly without the selected Runtime and
  the answer stays in that conversation's history. A persona question cannot
  include documents or attachments. See [scope and evidence](./docs/features/device-sharing/README.md).
- [x] **ShareServer Store**: Browse a compatible catalog to install or update
  Skills and Pi, or install MCP servers.
- [ ] **General application distribution**: Store support does not extend to
  installing arbitrary desktop applications. See the
  [Store scope](./docs/features/application-tool-navigation/prd.md).
- [ ] **Additional assistant workbar and execution-space capabilities**
  (planned): Builds on the current workbar and multiple terminals with
  broader execution supervision, unified Runtime monitoring, managed processes,
   target-pinnable workspace/browser instances, bottom
  docking, and separate windows. Task Center remains the singleton Task index;
  attachments and knowledge remain in the conversation composer, while memory,
  when implemented, and historical execution context belong to the associated Task. See
  the [Feature PRD](./docs/features/assistant-workbar/prd.md).
- [x] **ShareServer Office editing** (implemented source, partial acceptance): Uses an optional ShareServer
  integration with ONLYOFFICE Docs to open multiple filename-labelled document
  tabs in the assistant workbar. DOCX, XLSX, and PPTX support editing and source
  writeback; DOC, XLS, and PPT convert to modern-format copies through Save As,
  preserving the originals. New tabs use the URL saved in Device Sharing; there
  is no separate Platform Features form. Ctrl/Cmd+S writes back and Ctrl/Cmd+Shift+S
  saves as; external source changes prevent overwriting. Word, Excel and PowerPoint
  selections can use the current conversation through the context-menu AI dialog.
  Uploads, editor Office API calls and save/writeback use the registered device's
  credentials, not an administrator login. Each open editor retains its original
  server and authentication when the configured connection changes.
  The selected ShareServer and editor process document content;
  Desktop neither bundles nor starts Document Server and does not claim offline
  editing when no service is configured. Linux Electron, server six-format and Host
  protocol checks are recorded; complex fidelity, remote Save As UI and complete
  three-platform acceptance remain outstanding. See the
  [design](./docs/features/office-document-editing/README.md).

### Agent Runtimes and model connections

- [x] **Default Runtime**: Choose a default under Local → Runtimes in the Store;
  the choice is saved immediately, and system settings no longer have an Agent
  Runtime category. Fresh or restored settings use OpenCode. Explicit
  project and conversation selections take priority. Configure credentials
  in the model connection settings. OpenCode, Continue, DeepSeek Harness, and Pi each have a settings
  page in the Store that selects the model connection they use
  (the first three also show their version and source), and the composer's
  Runtime picker
  shows each Runtime's official icon and the GoodBuddy mark.
- [x] **Conversation reasoning effort across Runtimes**: Model connections expose
  a default thinking or effort level, and conversations can override it where
  supported. GoodBuddy follows connection defaults and maps the value across
  direct models, OpenCode, Continue, Pi, and DeepSeek Harness, showing only
  choices supported by the selected model.
- [x] **System One role selection**: Configure a System One decision-model
  connection, assign it to role selection, and enable automatic role routing.
  Manual roles keep priority; uncertain, failed, or timed-out decisions fall back
  to keyword routing and then the general assistant. The expert selector shows
  the configured decision model, and each reply retains its selection result.
  Selection runs before the chosen Runtime and does not replace the execution
  model. It sends the task and candidate descriptions to the configured service
  and can incur an additional request; the timeout is ten seconds. See the
  [feature and validation scope](./docs/features/system-one-decision-model/README.md).

- [x] **Compact subagent history without lost details**: Local and managed SSH
  subagent events store changes instead of repeated full progress snapshots.
  The first upgrade automatically converts existing history and reclaims disk
  space, with visible progress and quit/retry support. Chats, execution details,
  results, and remote event deduplication are preserved; older clients cannot
  reopen the upgraded database. The schema-35 repair released in 0.13.2 also handles
  repeated tool blocks written after upgrading to 0.13.1, without deleting events.
  Terminal tasks release their write caches; duplicate remote replay does not
  rebuild a released cache. Structure-only upgrades do not reconvert history or
  reclaim ordinary free pages; the startup page distinguishes structure updates,
  legacy conversion, and actual space reclamation. See
  [storage and upgrade behavior](./docs/features/assistant-workbar/execution-history-storage.md).

- [x] **Direct model Runtime**: Supports question answering, knowledge
  synthesis, controlled tool execution, image generation, and reference-image
  editing through providers supporting the OpenAI-compatible image-editing
  endpoint. Editing sends attached images as multipart data and still requires
  validated inline image output rather than fetching provider-returned URLs.
  Follow-up image requests reuse the latest successful image and conversation
  text, including after reopening a saved conversation; explicit attachments
  take priority. Missing editing support does not block text-based generation:
  the affected reply shows a quiet footer explaining that reference images were
  not used. See [image generation](./docs/features/image-generation/README.md).
- [x] **Image tools in the current conversation**:
  Enable conversation access for an image model to let tool-capable chat models
  generate images and edit uploads or earlier artifacts, without a
  separate conversation or manually switching to an image model. Direct text
  models, local OpenCode, Continue, DeepSeek Harness, and managed remote OpenCode
  use the shared service; Runtime assignment is derived from model settings.
  Requests may incur provider charges and editing requires provider support.
  See the [implementation and validation records](./docs/features/conversation-media-generation/progress.md).
- [x] **Cross-project Runtime process reuse**: Compatible local OpenCode and
  DeepSeek Harness configurations share heavyweight processes; managed OpenCode
  sessions share a process on the same Host. Project adapters and session
  workspaces, models, tools, questions, and cancellation stay independently
  routed. Remote pending questions and task status recover after reconnect or
  Desktop restart without resending accepted prompts. Requires Desktop `0.13.5`
  and Agent `0.13.0` together for the new remote behavior. See the
  [design and measured validation](./docs/agent-runtime/design/process-reuse.md).
- [x] **Direct model programming agent**: Local direct text models can run the
  platform Shell and delegate one level of programming
  Subagent work while inheriting the parent request's model, workspace,
  and capability scope. OpenCode, Continue and DeepSeek Harness
  do not receive duplicate copies of these tools. The Windows local command
  path and a real-model edit, test, fix, and review loop have passed; native
  macOS and Linux command validation remains. Commands can select
  absolute, relative, or symbolic-link directories outside the workspace;
  the workspace stays the default and relative-path base.
- **Direct models in SSH projects (source implemented)**: Project and conversation selectors
  now include direct models. The Desktop runs the model loop while Agent executes file reads,
  searches, patches and commands in the remote workspace, including inherited subagent work.
  This requires the matching updated Agent; Linux x64 source validation and a three-request
  real-model read/history check passed. Desktop exit cancels this path rather than continuing
  an autonomous ACP prompt. Remote `save_image` uploads into the remote project folder
  (inside the project root, existing files kept by default) and needs no further Agent
  update. See [validation](./docs/agent-runtime/providers/direct-model/progress.md#2026-10-25-远端直连模型).
- [x] **OpenCode and Continue**: Use isolated child processes, an environment
  variable allowlist, unified configuration, cancellation, startup and control-request
  deadlines, bounded streaming output, and activity records. Shared process
  cleanup preserves complete Windows process-tree termination and terminates
  POSIX process groups when a child uses an independent process group. Chat
  status checks use a one-shot Runtime probe that is immediately cleaned up
  rather than entering the model-and-project execution cache. For managed
  local OpenCode, this passive check validates the selected path and model
  credential without starting a throwaway server; the explicit settings test,
  native inventory still performs full startup and health checks, then shares
  that execution Runtime with the first real request instead of cold-starting
  another server. Execution Runtime adapters remain reusable per project, while local
  OpenCode configuration dependencies and content-addressed Skill snapshots are
  shared globally across projects. Session data, tool output, and request-scoped
  MCP state remain isolated. GoodBuddy-managed local OpenCode keeps
  requests in the same conversation ordered, while different conversations in
  the same project and different projects can run in parallel. Request-scoped
  dynamic MCP tools remain isolated through default wildcard disablement and
  explicit current-request enablement. Managed local and remote OpenCode skip
  unused automatic Git snapshots to avoid synchronous diff stalls; file tools,
  subagents, and workspace Git diffs remain available. Continue continuously
  drains unused utility-host stdout so console output cannot fill its pipe.
  These changes apply to newly started Runtimes, not external OpenCode Servers.
  OpenCode and Continue runs do not stop
  at a fixed tool-call or activity count, and every observed tool and Subagent
  activity remains in the local conversation instead of being discarded while
  the native task continues.
  Interactive questions are answered only by foreground conversations; scheduled tasks, remote channels,
  delegated work, and other background runs fail immediately with guidance to
  rerun in the foreground
  instead of waiting indefinitely. Local OpenCode startup uses the selected
  absolute path directly without checking the file or running `--version`
  first; invalid paths fail at actual launch. On managed Linux ARM Hosts,
  Runtime activation reuses the registry and manifest verified during setup
  instead of rehashing or rechecking the complete OpenCode binary.
- [x] **Optional local Runtimes**: Switch from Local to the Store tab to
  install the bundled Pi or DeepSeek Harness (including DS Web) offline.
  Manage them under Local → Runtimes. Fresh installations start with
  neither installed; upgrades from `0.19.0` keep both installed by default.
  Uninstalling hides the Runtime from pickers and falls back to an available
  choice without removing conversations. Exported packages must match the bundled
  version and digest on import. Older Pi offline packages must be exported again.
- [x] **Pi (local projects)**: Once installed, Pi `1.7.0` appears in the
  composer's Runtime picker for local projects only. It runs in a
  controlled Electron UtilityProcess with GoodBuddy model connections (real
  credentials stay in Main), Skills, and official MCP, never reads the user's
  own `~/.pi` configuration, and, with automatic compression on, compacts at
  GoodBuddy's compression threshold. Without a configured context window it
  sizes Pi's window from that threshold plus the output budget, so replies in
  long conversations keep full output room, and a reply cut off at the output
  limit is reported as failed rather than completed;
  compaction dividers name the Runtime. The composer can open Pi in a workbar terminal as an independent local
  session. Pi has no native structured questions, todo list, or subagents, and
  background tasks across replies, background commands, and remote execution
  are unsupported. On upgrade, every built-in MCP and the Skills and custom MCP
  assigned to both OpenCode and Continue gain Pi once. Validation evidence and
  unverified scope are in the [Pi Runtime documents](./docs/agent-runtime/providers/pi/README.md).
- [x] **Managed SSH OpenCode and Continue**: Controlled by the
  Enable remote capability switch in the Hosts application settings
  and disabled by default, even though Hosts is pinned in the default navigation.
  Disabling it does not affect local
  projects, ordinary desktop capabilities, or desktop releases. When enabled,
  users can manage SSH Hosts with pinned Host Keys, browse bounded remote
  directories, and create remote projects. Requests start the signed Runtime
  directly without bubblewrap and use the selected SSH account's permissions.
  Enabled tools do not require a product work mode or general approval policy.
  The Agent owns accepted Prompts,
  provider/tool rounds, Runtime processes, a stable model ledger, and a bounded
  semantic transcript over a private Unix socket and runtime/acp capability 7 (Agent `0.15.16` and earlier provide 6). Work continues on
  the Host after Desktop exit, network loss, or local-process termination.
  The current Agent may remain resident; a superseded Agent drains active work
  before exiting. Idle Runtime processes are reclaimed after tasks finish,
  while shared processes retain other active tasks, including pending questions.
  Subsequent turns recreate the Runtime and restore conversation history.
  Reconnection attaches only to the original controller, binding, and
  operation, then atomically merges provenance into the original conversation
  without resending the Prompt. Model profiles and API keys enter Agent memory
  only for the accepted operation and are not written to the Renderer, SSH
  arguments, remote environment, or disk. Remote components are not embedded
  in the desktop package; switching projects updates only local selection and
  does not connect or download. Settings reads a small signed catalog and
  reports the local version, latest compatible online version, and update
  state for Linux x64, Linux arm64, and macOS arm64. Intel Macs are not supported.
  Downloads occur only after a user action, and
  packages can also be imported or exported offline. Each compound `.gbagent`
  package contains the Agent, fixed Node, and compatible OpenCode and Continue Runtimes
  maintained by the desktop source. Online sources follow the GitHub/Beijing
  OSS choice in About and Updates. The cumulative signed catalog binds minimum
  Desktop version, Agent protocol, platform, architecture, size, SHA-256, and fixed URL.
  All three targets share one catalog. Users must upgrade Desktop before the
  first mixed-platform catalog is published because older Linux-only readers
  reject catalogs containing Darwin entries.
  The public-key registry accepts equivalent JSON whitespace and line endings
  while still strictly validating schema, Ed25519 keys, environment, and
  revocation; catalog, package, manifest, payload signatures, and streaming
  SHA-256 remain unchanged. A missing architecture package disables managed
  SSH only for that architecture. Projects store only Host, remote path,
  Runtime selection. Current Host identity is read when a
  Workspace/Runtime is first used, then reused by other projects in the same
  process. Managed SSH conversations expose supported OpenCode and Continue choices;
  Continue requires the updated compound package and matching Desktop.
  Multiple projects and conversations can run concurrently on one Host;
  Agent-owned prompts are not stopped at a fixed model-call count or
  prompt-wide output-token total, and Runtime output uses transport
  backpressure instead of cancellation when GoodBuddy buffers fill;
  recovery separately reports network, Agent, Runtime, committed-event cursor,
  completion, or failure/retry and blocks the affected project's sending and queue
  only while recovery is active. Failure releases that gate but retains its
  error and manual retry; local interrupted metadata does not assert that the
  remote task stopped. New requests can acquire a fresh connection after a
  daemon restart without replaying old work. Desktop
  discards closed or stale cached channels before reattaching the original
  accepted operation, including when its start response was lost. If the Agent
  explicitly rejects reattachment, Desktop retires the stale request so a new
  message can proceed without replaying the old task. Transient
  transport errors do not cancel accepted work; bounded retries, explicit
  cancellation and terminal identity rejection retain their existing behavior.
  Desktop `0.17.4` and Agent `0.15.13` synchronize task progress through existing
  task RPCs without reopening or resuming the old ACP execution channel.
  Persisted terminal results remain readable after the in-memory binding is
  gone; live reattachment retains cancellation and the next new message opens
  an execution channel. Both components need this fix; reading persisted
  results does not recreate a lost Runtime process. Current-source Linux/OpenCode evidence and its
  controlled-failure limits are recorded in
  [unified execution progress](./docs/features/unified-execution/progress.md).
  A real Linux x64 Host has covered short and long detach, forced local harness exit,
  concurrency, SSH relay loss, cancellation, definite and uncertain provider
  failure, Agent `SIGKILL`/restart, and recovery from a reopened Desktop SQLite
  database. Successful tool START/END events appear exactly once, with no
  Prompt, provider, or tool replay observed. The current Agent source lock is
  `0.15.18`, unchanged for Desktop `0.27.0-rc.0`; formal
  publication status follows the separate Agent and Desktop
  release channels. Previous macOS validation covered native package installation,
  detached lifecycle, Attach, real Ask/Execute, and cancellation of tools in
  separate process groups on a real Host; this does not imply publication.
  Agent `0.11.23` adds remote workspace management and optional model limits;
  its bundled Runtime no longer imposes a fixed ten-minute Prompt deadline.
  Unlimited request duration retains a separate connection timeout. Agent
  `0.11.23` requires Desktop `0.12.11` or later.
  Agent `0.11.24` requires Desktop `0.13.0` and fixes native question routing
  and sending another message after cancelling a pending question.
- [x] **Remote model failure details and bounded connection retries**:
  The gateway preserves the failure phase and allowlisted transport code,
  not request bodies or credentials. Agent `0.15.16` also retries `ECONNRESET`
  before response headers, up to twice under the original cancellation and
  deadline. The provider may process or bill repeated attempts. Agent `0.15.16`
  requires Desktop `0.18.3` and does not retry after headers. Agent `0.15.18`
  also retries a response body reset before the first byte reaches the Runtime.
  See
  [development evidence](./docs/features/unified-execution/progress.md).
- [x] **Manual SSH Host environment provisioning source path**: After Host Key,
  authentication, and system probes succeed, GoodBuddy saves the Host and
  read-only probes the shared Agent/Runtime. Saving a Host or opening a project
  never installs automatically. A Host card has one primary action based on
  version facts, Install Remote Environment, Update Remote Environment, or
  Reinstall, plus a secondary SegmentedControl for Auto, Host Download, or
  GoodBuddy Transfer. The selection defaults to Auto and is not persisted; a
  Version Matched badge does not mean the environment is healthy. Auto probes
  only before operation preparation and chooses one acquisition route.
  Explicit choices remain in effect, and prepare, commit, or adoption failures
  do not silently fall back across acquisition routes. Both routes deliver the
  same signed compound `.gbagent` into fixed staging and share control-plane
  prepare, commit, Agent activation/health, Runtime activation, finalize, and
  explicit cleanup. The GoodBuddy route can download and validate a missing
  candidate during the same operation, cache it with a lease, and stream one
  archive plus its verified bootstrap Node over bounded SFTP without loading
  the roughly 294 MiB package into a Main-process `Buffer`; the Host performs
  one complete payload verification while extracting. An unfinished operation
  stores only the operation ID needed to clean staging. A later update makes a
  best-effort cleanup and starts prepare again, without persisting a remote
  metadata copy or allowing cleanup failure to block a new update or roll back
  a healthy environment. Existing projects resolve current Host identity on
  demand and run a fixed `attach-or-bootstrap`; registered health,
  capabilities, and prompt startup do not scan the full payload. See the
  [design](./docs/features/remote-host/environment-provisioning-technical-design.md).
- **SSH Host environment provisioning validation records**: The
  earlier source passed isolated Linux x64 package installation, Ask/Execute,
  native subagent external writes, reconnection, and stop/bootstrap.
  The complete Host-card acquisition matrix across GitHub, Beijing mirror,
  Linux x64/arm64, cancellation, and offline GoodBuddy transfer remains.
  Candidate CI/native packaging and system sleep/wake are not yet verified;
  this partial development evidence does not imply publication.
- [x] **DeepSeek Harness (preview)**: Uses the pinned GoodBuddy Host (`0.4.0-rc.2`,
  Cordis `4.3.0`, still an upstream RC) and an OpenAI Chat Completions,
  OpenAI Responses, Anthropic Messages or Gemini model connection. It prefers an administrator-provided
  connection, otherwise follows the compatible default model or first
  compatible connection without requiring a duplicate selection. Settings
  displays the actual administrator or fallback model source. Registered
  built-in and enabled plugin tools run with the current user's
  permissions. Image input follows the selected model connection's declared
  capability: text models reject images before Host or model invocation, while
  image-capable models receive bounded inline JPEG/PNG content through a
  temporary Attachment Store. On Windows, Host startup and ACP sessions share
  one canonical workspace path, so equivalent path spellings reuse the same
  working Runtime instead of failing session creation.
- [x] **DSH npm plugin marketplace**: Disabled by default and searches public
  npm `dsh-plugin` packages only after explicit user enablement. It uses the
  bundled npm to install exact versions with ordinary lifecycle scripts and
  supports enable/disable, JSON configuration, removal, automatic disablement
  after startup failure, and offline management of installed plugins.
  Disabling the marketplace hides only the catalog and management interface;
  it does not change the enabled state of installed plugins, and third-party
  code runs with the current user's permissions during initialization.
- [x] **Selective data transfer**: In Settings → Platform features → Data security,
  export projects, active conversations and messages, or platform settings and
  shortcuts to a `.gbbdata` file. Preview the counts and select what to import.
  Conversations are added as copies; importing settings changes local preferences.
  This is not a full backup of notes, knowledge bases or attachments.
  See [scope and limitations](./docs/features/data-security/README.md).
- [x] **Unified execution source path**: Ask/Execute, the Safety category, and
  `toolApproval` are removed. Requests use the selected Runtime, enabled
  capabilities, and local or SSH account permissions. Clear local data remains
  under Platform features → Data security and requires confirmation. Schema 60
  and Runtime settings 22 removed legacy fields; remote execution now requires
  runtime/acp 7 and local Harness uses control protocol 2. Native inventories
  do not provide uniform per-tool switches. Targeted Electron and real Linux
  Host checks are recorded in [progress](./docs/features/unified-execution/progress.md);
  full-suite and coordinated release-package validation remain pending.
- **Local native Runtime clients (preview)**: The composer opens Continue,
  OpenCode, or Pi in a workbar terminal, or the official DS Web client in the system
  browser, using the current local project and model. These are independent
  sessions, without imported GoodBuddy conversation history. On installation or first use,
  GoodBuddy verifies and extracts the bundled DS Web archive into user data.
  Later launches and upgrades reuse those files until the archive changes.
  On Windows x64, initial preparation took about 30–40 seconds and the files
  occupied about 494 MiB. Closing a DS page
  does not stop its service; use GoodBuddy's stop action. Remote shortcuts are
  not connected. Continue/OpenCode/Pi use assigned Main-bound tools without a
  product work mode. Managed standard Node delivery and full cross-platform
  package acceptance remain incomplete;
  existing Windows real-model evidence does not establish full capability parity.
  See the [implementation and remaining work](./docs/features/assistant-workbar/progress.md#2026-09-27-local-native-client-validation).
- **Runtime telemetry opt-out**: Local DS Web and remote Runtime/model-bridge
  launches share the telemetry opt-out environment without blocking model, MCP,
  or user-requested networking. Continue skips disabled automatic-update checks.
  Remote changes require a newly started Runtime from the matching Agent;
  current-source Linux x64 Agent/model validation is recorded in the
  [0.15.0 preparation record](./docs/development/release-preparation-0.15.0.md).
- [x] **Efficient direct-model workspace tools**: Direct models use bundled
  ripgrep with native arguments for file discovery and content search, read large
  UTF-8 files by line, and apply multi-file patches. Searches use current-account
  permissions and preserve native output and exit codes. No system ripgrep
  installation is required. Actionable argument errors let the model correct
  its request and continue.
- [x] **Long context and complete tool output**: Message history, long replies
  and parsed document text no longer use the previous fixed truncation limits.
  Direct models receive file, search, command and Subagent results without
  `output_read` calls. The model context window and transport limits still apply.
- [x] **Native Runtime interaction routing**: OpenCode and Continue questions
  support choices, yes/no, free-text answers, and skipping through the existing
  question card. Local and managed SSH OpenCode also route questions from
  owned child sessions. Managed SSH requires Desktop `0.13.0`, Agent `0.11.24`,
  and a newly started managed Runtime;
  this does not extend question support to arbitrary ACP services.
  Successful answers and skips retain the original questions and answers
  at their original position across rounds and local conversation reloads; answers discarded by older
  versions cannot be recovered.
  Concurrent questions wait in order, duplicate events preserve drafts, and
  failed submissions remain retryable. Cancelling a pending managed SSH
  question allows another message in the same conversation.
  Native tool permission confirmations are handled automatically, without
  another approval. See the [interaction boundaries](./docs/agent-runtime/contracts/interactions.md).
- [x] **Native execution checklists**: OpenCode and Continue update a
  read-only checklist above the conversation, with progress saved in history.
  Details expand in an anchored, scrollable floating panel without shifting chat
  content; outside clicks close it and Escape restores focus to its trigger.
  Explicit clears and remote replay retain request ownership; cancellation
  does not mark unfinished items complete. Remote delivery requires the matching
  Agent package. See the
  [checklist contract](./docs/agent-runtime/design/checklist.md).
- [x] **Experts and Subagents**: Supports explicit experts, team analysis, and
  up to three experts running in parallel. Experts inherit the parent
  execution space and capability scope and can use enabled local direct-model
  tools. They are not remote OpenCode child sessions. Chat shows each
  expandable full expert response first and the main Agent's synthesis below,
  and persists both with the conversation.
- [x] **OpenCode child progress and final results**: Child cards show ordered
  text, reasoning, and tool progress separately from the final result. Remote
  live progress requires Agent `0.11.20`; older packages still expose final
  results without reconstructing missing progress.
- [x] **OpenCode event-stream cleanup**: Chat requests and native context
  compaction close their own subscriptions before ending event iteration,
  including completion, failure, cancellation, and early consumer exit,
  without cancelling parallel conversations.
- [x] **Accurate message-footer status**: Distinguishes request preparation,
  retry waiting, retry dispatch, tool activity, pending answers, and terminal
  states. Local OpenCode reports native retry attempts and scheduled times;
  direct models report their own backoff phase. Footer dots are static, and
  unsupported Runtime retry details are not invented. Conversation-list
  indicators and send/stop behavior remain unchanged.
  Cancellation and failure retain existing replies and use a single status;
  cancellation is neutral, and Edit again appears only when input can be restored.
  Model-visible history preserves interrupted partial replies or placeholders
  so cancelled questions are not merged into later requests. Reused local
  OpenCode sessions receive a one-time interruption notice.
- [x] **Layered Runtime and model selection**: Resolve Runtime and model per
  field through conversation, project, and global defaults. The two-column
  composer picker shows sources and supports overrides or restoring project
  defaults; project and channel settings share the same rules. Main resolves
  each request again, including queued dispatch. Deleted or incompatible
  connections fall back, while missing credentials remain explicit errors.
  Schema 49 migrates stored choices. Purpose-specific models remain planned;
  see the [selection design](./docs/agent-runtime/contracts/selection.md).
- [x] **Role-bound model connections**: Each role can inherit the default model
  or select an independent text-model connection. Invalid connections safely
  fall back to the default; the synthesis role always inherits the default.
- [x] **Model connection tests**: Stop an ongoing test from Settings.
- [x] **Multiple model protocols**: Supports Gemini GenerateContent, Anthropic
  Messages, OpenAI Responses, OpenAI Chat Completions, OpenAI Images and
  unauthenticated local models. New users receive a local Ollama-compatible default and no
  preconfigured third-party cloud provider. During upgrades, GoodBuddy
  replaces a historical default only when it has never received credentials
  and still exactly matches the old built-in value; explicitly saved
  connections and encrypted credentials remain unchanged. Existing
  deployments that supply credentials only through compatible environment
  variables retain their historical connection parameters, while generic
  model environment variables still take precedence. Save and Test Model sends
  a bounded real text or image-generation request and validates the generated
  result instead of testing HTTP reachability alone, so it may incur a small
  provider usage charge.
- [x] **Custom model request fields**: Each LLM connection accepts bounded
  JSON objects for additional request headers and top-level body fields.
  Direct requests and Continue support both; local OpenCode and DeepSeek
  Harness use only their natively supported headers, while the managed SSH
  OpenCode model gateway supports both. Runtime, protocol, and authentication
  fields take precedence, and these ordinary connection settings must not be
  used to store API keys or other secrets. See
  [model request customization](./docs/features/model-connections/README.md).
- [x] **Context usage and compaction**: Local and SSH direct text-model conversations
  also support manual compaction below the automatic threshold or with automatic
  compaction disabled. The selected summary model may incur charges; recent turns
  and full stored history remain available, and saved summaries are reused.
  Image connections and read-only messaging-channel conversations are excluded.
  Direct models update usage
  from each successful provider call. Images and tool rounds use the same
  accounting, with estimation only when the provider omits usage. The composer
  shows Current context, including an estimate for messages added since the
  last model call. Pi and DeepSeek Harness count cache reads and writes; failed
  or aborted Pi calls do not replace the current reading. Hover or focus the
  ring for details. It shows progress toward the shared compression threshold
  by default, or the known model window when compression is off. GoodBuddy
  summarizes earlier messages for direct models and local Continue; local
  OpenCode, Pi and DeepSeek Harness compact natively.
  The compaction threshold is recalculated from current settings and the
  selected model window rather than storing old configuration per
  conversation. Before/after compaction markers use one estimation method,
  while activity history retains provider usage for each call. Conversations
  and multi-round tool Agents can compact repeatedly after a completed call
  crosses the threshold, reserving budget first for fixed prompts, tool
  definitions, and summaries. One response separately preserves compaction
  markers for Agent tool context and conversation history, and summaries remain
  reusable after app restart or when older messages leave the local history
  window. Local OpenCode omits internal compaction summaries from streamed
  replies. The divider stays where compaction began, including when the desktop
  restores a remote reply from events. Manual compaction and older replies
  without a recorded position show the divider at the end.
- [x] **Persistent credential protection**: Main encrypts API keys with secure
  system storage and never exposes them to the Renderer. A managed SSH accepted
  Prompt places the current profile and key in Agent memory only, never in SSH
  arguments, the remote environment, or disk; other paths keep credentials
  inside Main. Credentials remain attached to their model connection when the
  service URL changes or authentication is temporarily disabled, and are
  removed only when the user explicitly clears them or deletes the connection.
- [x] **Bounded failure diagnostics**: Desktop stores a fixed allowlist of
  startup, Runtime, and remote-connection failure stages in the user-data
  directory, rotating at four 256 KiB files. Each GoodBuddy Agent rotates
  daemon, connection, recovery, and Runtime lifecycle diagnostics at three
  64 KiB files in its private installation state and exposes them through the
  fixed `diagnostics --installation-id` command. Both sides store only
  allowlisted stages, stable error codes/types, and fixed short messages, never
  Prompts, credentials, file contents, paths, environments, SSH arguments, or
  raw provider responses. Diagnostic-write failure does not alter normal
  operation.
- [x] **OpenCode Runtime customization**: GoodBuddy-managed OpenCode can
  discover native Agents, Tools, Commands, LSPs, Formatters, MCP, Skills,
  Prompts, and Resources. Tools show read, file-edit, command, network, Agent
  orchestration, and other types, source, and descriptions while
  hiding OpenCode's internal `invalid` tool and temporary GoodBuddy MCP tools.
  Users can save a default Agent, override it per request, run Commands through
  the native SDK, view context usage, and invoke native Compact with a total
  timeout. Questions from concurrent external Server conversations are mapped
  by public request ID so answers cannot cross conversations. External
  OpenCode Servers report connection state only and do not claim native
  catalog access. Arbitrary plugin installation, Session Share, automatic
  Worktree, and OpenCode native-session persistence remain unavailable.
- [x] **Continue Runtime customization**: Exposes native Rules, prompt
  templates, and MCP from static configuration plus editable GoodBuddy Rules
  and Prompt presets. Chat can select a preset per request and insert an
  editable Prompt. The current Continue Host has no trustworthy static native
  Tool discovery API and runs with an isolated `CONTINUE_GLOBAL_DIR`, so the UI
  explicitly marks static Tool discovery unsupported and does not present
  workspace or user Skills that the Host will not load as native capabilities.
  GoodBuddy-assigned Skills still execute through per-request staging. The
  temporary Continue Host does not reuse native session compaction; manual
  compaction uses the GoodBuddy summary model and verifies persisted summary
  coverage. Agent questions become unified question cards. Resources, Hooks,
  background Jobs, and Continue native-session management remain deferred.
- [x] **Native Runtime catalog semantics**: Native capabilities are displayed
  across 11 tabs: Agents, Tools, Commands, Skills, MCP, Rules, Prompts,
  Resources, LSP, Formatters, and Context. Catalog state is independent from
  Runtime connectivity and distinguishes complete, partial, unavailable,
  connection-only, and unsupported. DeepSeek Harness enumerates bounded
  built-in/plugin Tools and Skills through the Host Registry, reports real
  actual registered capabilities, and excludes per-request GoodBuddy Skills and
  Web/MCP proxies.
- [ ] **Runtime supervision section** (planned): A fixed section in the
  application-level assistant workbar for Task-level delegation, background
  execution, Workflows/Hooks, long-running work, and native-session
  supervision across OpenCode, Continue, and DeepSeek Harness. Users select
  only Conversation or Task; Job/Run remains internal rather than becoming a
  tree or independent object.
- [ ] **Advanced Subagent supervision** (planned): Task-level aggregation in
  the workbar's fixed Runtime section, configurable nesting, parallelism,
  budgets, and lifecycle controls. Basic expert-mode inheritance and
  single-level direct-model programming delegation are already available.

### Skills, MCP, and knowledge

- [x] **On-demand Skills**: Assignable to direct models, OpenCode, Continue, Pi,
  and DeepSeek Harness with bounded resources and controlled Runtime boundaries.
- [x] **Local tool-execution environment source path**: Under Settings /
  Tool Environment, users can select GoodBuddy-managed Node.js,
  on-demand managed Python, or a genuinely validated custom interpreter for
  local Skills and stdio MCP. The page provides an independent Native/OSS
  source choice, diagnostics, installation progress, cancellation, and
  removal. Set variables and exclude inherited values for newly started local
  Runtimes and stdio MCP processes. They receive an immutable PATH snapshot
  without changing ordinary terminals, the system environment or remote Hosts.
  Managed Node and native-source Python have passed real
  installation validation on Windows x64. Managed Python archive validation
  follows the target filesystem: Linux preserves valid case-distinct paths,
  while every target still rejects exact duplicates and unsafe entries.
- **Local tool-execution environment validation records**: All six
  platform/architecture OSS mirror objects have passed public byte, size, and
  SHA-256 verification. Managed Python remains an on-demand download and does
  not add license files to the Desktop package. Each standard package job uses
  a native target-architecture Runner and performs a real managed-Python
  install, SSL, pip, and venv probe before packaging. The immutable `v0.12.0`
  attempt passed Windows and macOS but exposed Linux TAR case handling before
  publication. The immutable `v0.12.1` attempt was cancelled before native
  packaging while synchronizing the Agent release. Published `v0.12.2`
  subsequently passed all six native package jobs and their managed-Python
  install probes. Real Skill/MCP execution, custom interpreter execution, and
  coordination with affected running processes remain
  acceptance work. Six-platform release acceptance must not be claimed before
  the applicable checks pass.
- [x] **On-demand built-in MCP**: Knowledge, Magic Notes, GoodBuddy
  configuration, and built-in browser MCP can be enabled independently and assigned to direct
  models, GoodBuddy-managed OpenCode, Continue, and Pi. DeepSeek Harness remains
  unsupported for these servers; Story Graph supports it through the Main proxy.
  Built-in MCP uses short-lived local authority
  for the current request, and user configuration cannot bypass resource
  read/write boundaries.
- **Obsidian integration (implemented in source, acceptance in progress)**:
  Disabled by default, with all locally registered vaults as the default scope
  and an optional folder that can be tested before saving or enabling.
  Bundled MCPVault 0.16.0 provides all upstream abilities through 19 shared tools.
  Automated production-component checks, Electron managed-Node tests, Windows
  settings and chat UI checks, and restricted-network Windows x64 unpacked-app
  checks passed. Physical-offline, installer, and other-platform acceptance
  remain pending. DeepSeek
  Harness and remote execution remain unavailable. See the
  [feature docs and validation record](./docs/features/obsidian/README.md);
  this is not a release claim.
- [x] **Tool run locations**: MCP and connector cards in the Store
  label each source This computer, Remote-ready, or Project host, with an
  explanation beside every MCP section heading. This computer uses the desktop's
  apps, browser, desktop, or files and is not provided in remote projects;
  Remote-ready only reaches GoodBuddy data or cloud services; Project host runs
  on the project's host. Custom MCP is classified by connection type: stdio is
  This computer, HTTP/SSE is Remote-ready, and a localhost or 127.0.0.1 address
  is This computer. In remote projects the direct model no longer starts local
  stdio MCP servers or Computer Use, mounts the built-in browser, or receives
  Obsidian. See the [remote Host progress record](./docs/features/remote-host/progress.md).
- [x] **MCP Tools**: Explicitly enabled custom MCP can be assigned to direct
  models, GoodBuddy-managed OpenCode, Continue Agent, Pi, and DeepSeek
  Harness. Agent child processes receive only
  per-request local-loopback authority; MCP addresses, commands, and
  credentials remain in Main. Dynamic tools pass through discovery and the
  existing activity and permission boundaries; healthy direct-model
  and Harness calls reuse the discovered request catalog instead of
  rediscovering it before every call.
- [x] **MCP Prompts and Resource metadata**: MCP testing discovers bounded
  Prompt, parameter, and Resource metadata only when the Server declares the
  corresponding capability and does not read Resource content. Supported
  Prompts can be inserted into the chat draft for further editing. OpenCode can
  report an experimental Resource catalog; the current Continue version
  explicitly does not support Resources.
- [x] **Local knowledge bases**: Supports file, directory, and web imports,
  SQLite FTS5 retrieval, and source tracing. Knowledge selection persists per
  conversation and starts empty for new conversations. Advanced creation and
  retrieval parameters are collapsed by default. Documents distinguish ready,
  processing, and failed states, with source opening, retry, and confirmation
  before source removal.
  Sources and indexed documents share one searchable list: single-document
  sources do not duplicate rows, while directories retain grouped documents and
  failed sources retain recovery actions. Task history and secondary operations
  remain reachable from the consolidated controls.
- [x] **Reference local knowledge files with @**: Search by filename in the conversation's enabled local libraries and distinguish duplicate names by library and source path. Selected documents appear inline at the mention position with their source icons; type before or after them, delete whole references, and undo or redo edits. The model reads the selected document IDs through `knowledge_read`, with pagination for long text. Uses the existing knowledge-tool Runtime support and scope; see [validation](./docs/features/knowledge-base/progress.md).
  Local, Feishu and WeCom references share inline editing and collapsed source
  details beneath sent user messages. Copying includes only the displayed body;
  internal reading instructions remain in model requests and saved history,
  not in the displayed or copied body.
- [x] **External knowledge-base connections**: Manage Dify, FastGPT,
  and RAGFlow instances from the Knowledge page, then discover remote
  knowledge bases or enter their IDs and verify bindings with provider-specific
  retrieval settings and citations. Conversations support on-demand and
  required pre-answer retrieval. External systems provide retrieval only:
  GoodBuddy does not use
  their App, Chat, Workflow, or Agent APIs, and does not bulk-sync, locally
  index, or modify remote content. Bounded cited snippets are retained locally
  with their conversations. See the
  [external knowledge-base PRD](./docs/features/knowledge-base/external-knowledge-prd.md).
- **External knowledge-base validation records**: All three providers have passed
  real service, local HTTP MCP, and production-IPC short-answer checks; Dify
  additionally passed the complete App composer-to-answer-and-citation path.
  FastGPT/RAGFlow desktop-specific parameters, complex multi-library answers,
  and remote pre-answer retrieval remain unverified. See the
  [validation evidence and remaining work](./docs/features/knowledge-base/progress.md).
- [x] **Knowledge graph**: Supports rule-based, model-based, and hybrid
  extraction plus entity, relationship, alias, and evidence maintenance.
  Model extraction adds no fixed 8192-token output cap: OpenAI follows provider
  limits, and Anthropic uses the model connection's output setting.
- [x] **Embedding configuration and retrieval**: Configures compatible
  Embeddings endpoints and uses them for semantic retrieval.
- [x] **Embedding diagnostics and indexing jobs**: Provides real embedding
  diagnostics, per-document rebuild progress, cancellation, failure state, and
  result recovery after restart. Each successful document becomes immediately
  searchable.
- [x] **Hybrid retrieval workbench**: Diagnoses full-text, Chinese phrase,
  vector, and graph channels with configurable Top K, thresholds, weights,
  local or learned reranking, and context budgets.
- [x] **Chunking, maintenance, and evaluation**: Supports fixed, structured,
  and parent-child chunking, chunk maintenance, cancellable rebuilds, and
  bilingual retrieval evaluation.
- [x] **Controlled knowledge ontology**: Each knowledge base can define
  entities, relationships, aliases, and endpoint constraints while retaining
  evidence offsets, confidence, and extraction source, with explicit guidance
  to rebuild the graph.
- [x] **Required retrieval and cited context**: Conversations can retrieve on
  demand or before every response, show zero-result, degraded, failed, and
  cancelled states, and expose cited context or safely open its source.
- [x] **Magic Notes**: A local-first notes and todo workbench with scope
  management, editing, filtering, and controlled AI comments. Notes open from a
  responsive card overview. Detail displays a continuous stream with independently
  collapsible left index and right AI pane. The index defaults to 168px and supports
  pointer and keyboard resizing from 140px to 320px, with saved width preferences;
  narrow layouts retain the fixed-width drawer without a resize handle.
  Real first-page thumbnails scroll to
  records without replacing editors. Successful saves establish the editor's
   normalized baseline; only unsaved changes require confirmation on leaving. Opening
   a note shows a compact new-entry prompt above the history. Creating or editing
   text/canvas entries fills only the middle content column, leaving navigation
   and adjacent panes usable. New-entry caption, type selection, cancel and save
   share one header row; long content scrolls inside the editor. In narrow headers,
   only the new-entry title/type area scrolls; Cancel and Save remain visible.
   Saved titles truncate and canvas properties follow the active tool/selection.
   Save or confirmed discard restores the reading position;
   failed saves retain drafts. Creation resets the composer for the next record
   while retaining its selected type. Explicit editing updates the same saved
   record; automatic comments do not reopen the editor. Draft-confirmation cards
   follow the [note UI design](./docs/features/magic-notes/ui-design.md#单条记录内容区编辑).
   The separate To-dos view offers search, status filters,
  grouped tasks and direct completion, with instructions, source entries and AI
  comments in a right detail pane beside a stable task list. Narrow views offer
  on-demand detail with an explicit return to the list. Wide views support a
  draggable list/detail divider with a saved width; source-note groups collapse
  independently without clearing the selected task's details. A content-sized switch sits
  beside New note in the header; status filters follow search. Source-note
  navigation returns to the same task context, without
  showing the previous item's source after a selection change. Failed reads
  use application notifications with inline retry, and missing sources have an explicit fallback. The left
  navigation can show the incomplete-todo count, and create, save, and comment
  results use application-wide notifications. Agent/MCP note writes automatically
  refresh the open workbench while preserving selection and unsaved drafts.
- **Conversation capture and quick notes** (implemented; real Electron acceptance passed):
  Preview and edit an assistant response or complete conversation text before
  appending to an existing note or creating one with its first entry. The compact
  Notes workbar tab supports title/body search, quick text appends and full-workspace
  navigation. Saved sources link back to conversations and messages; drafts survive
  conversation switches. Real App/preload/IPC/SQLite acceptance passed, including
  complete 502-message history and native keyboard use in a 214px panel, with zero
  model calls. The [feature validation record](./docs/features/magic-notes/progress.md)
  separates focused passes, fixture repairs and earlier execution-time failures;
  the [0.15.0 candidate validation](./docs/development/release-preparation-0.15.0.md)
  passed the full suite, typecheck and lint.
- [x] **Paged and continuous canvas notes**: The integrated PeopleLib Fabric + Quill editor
  combines flowing body text with pen/highlighter, object selection/transforms,
  floating text, images, arbitrary file attachments and paper templates. Editors and read-only viewers support
  25%-300% view zoom, 100% reset and responsive Fit width, without changing saved
  content or export dimensions. Opening or reopening starts in Fit width mode;
  manual zoom keeps a fixed scale for the current view.
  Reading and editing can switch to continuous layout with one active editor
  and nearby page previews. Layout changes preserve document content and last
  for the mounted view. PDF display follows zoom and screen density without
  changing logical annotation coordinates or export dimensions.
  Paste text, images or files in canvas mode;
  attachment cards can be moved and double-clicked to download. Adding a file
  keeps the canvas editor instead of switching to flowing text.
  Import PDFs as page backgrounds
  with native text extraction, then export a PDF that keeps imported pages and
  their text layer, with searchable flow and floating text. Stylus pens draw
  pressure-sensitive strokes. Line, arrow, rectangle, and ellipse tools draw
  shapes (Shift snaps lines to 45° and makes rectangles and ellipses square or
  circular, and closed shapes take an optional
  translucent fill); holding the pen tool still for 450 ms before lifting turns the
  stroke into a line, rectangle, ellipse, or 3–6 corner polygon, and undo
  restores the original ink; the highlighter is not recognized. Manual saves store entry
  bodies and binary assets in local note files; SQLite retains metadata, indexes,
  revisions, todos and comments. Backups must coordinate SQLite and the notes
  directory; there is no one-click backup action. Undo/redo
  is per annotation page or Quill mode, not global document history; there is no
  infinite canvas or PNG download button. Drafts, saved entries and canvas-source
  todos use the default model's image-input capability for page images plus text,
  or an explicitly labelled text-only fallback. Canvas pages to send selects the
  first 1-8 pages in current order (default 1) for both text and images; saving and
  exporting still support 50 pages. Purely visual entries/drafts
  require an image-capable model. Immediate-comment mode offers manual canvas
  analysis; after-save automatic analysis failures do not block or undo saving.
  Updates reuse unchanged media and can return only changed entries; existing
  full-content callers remain supported. Save acknowledgement releases the
  editor before analysis captures the committed content independently of the
  next draft. Storage measurements and platform limits are recorded in
  [Magic Notes progress](./docs/features/magic-notes/progress.md).
  Text-only comments survive unchanged extracted text; visual comments are
  invalidated by layout changes and reanalyzed in after-save-auto mode. MCP
  rejects plain-text replacement of canvas entries. Implementation is complete;
  final validation status is tracked in the [feature progress record](./docs/features/magic-notes/progress.md).
  Historical body migration moved stored bodies into files; schema 48 now adds
  conversation-source metadata. Older clients cannot reopen
  that database; rollback requires a pre-upgrade backup.
- [ ] **MCP Server Control Plane** (planned): Unified MCP lifecycle, health
  checks, reconnection, schema cache, isolation, capability scope, and audit.
- [ ] **Knowledge/web excerpts and AI editing** (planned): Extend capture beyond
  the implemented conversation-text path to knowledge and web excerpts, with
  confirmation-based summarization, rewriting, and organization.

### Work management, long-term collaboration, and workflows

- [x] **Tasks, activity, and workspace files**: Centrally manages task state and audit
  activity. The Results page is removed; Workspace lists actual project files with
  modification and available creation times, sortable columns, and file import into
  the selected local or remote directory. Remote upload requires the updated Agent.
  Conversation images and attachments remain in messages; existing artifact data is
  preserved without automatic project copies. Run history is stored in Main SQLite without the previous 500-item,
  4,000-character, or 2 MB Renderer limits; the page renders it in batches,
  without a persistent legacy-cache truncation warning; previously lost
  history is not restored. Token usage is grouped by Runtime and
  model and normalizes the different OpenAI-compatible and Anthropic Messages
  cache-reporting semantics when showing cache hit rate. OpenCode usage adds cache
  reads and writes back to its uncached input count before calculating the rate,
  including when querying existing records. Project and conversation
  usage groups show collapsed totals by default and expand to Runtime/model child
  rows; model grouping remains flat. A separate System tasks tab groups
  background usage by source, with manual refresh and updates when usage is
  recorded. Supervisor reviews, image regeneration, graph extraction, and remote
  embeddings feed usage records; missing historical/provider data is not reconstructed.
  Activity is grouped
  by conversation and collapsed by default so long histories do not fill the
  page.
- [x] **Compact conversation tool records**: Expand individual tool records
  to read or copy results, errors, and input parameters. Conversation and
  child-task progress use concise rows without repeated Runtime summaries.
  OpenCode, Continue, DeepSeek Harness, and direct models show available file
  paths, commands, or search summaries and retain them through completion and
  conversation reloads.
- [x] **Task and custom-task experience**: Each product-level Task belongs to
  one Conversation, while one Conversation can contain multiple Tasks. The
  left conversation list exposes Task children through a leading expand
  button; children share status dots, the parent does not repeat task badges,
  and the UI stops at Task rather than exposing Job/Run levels. A new custom
  Task can use the current or a new Conversation and
  preserves Runtime, enabled-tool, and resource boundaries. Repeated triggers reuse the
  same Task; text returns to the Conversation, while independent files and
  images remain artifacts. Ordinary messages and due Scheduled Tasks share a
  persistent Conversation queue that runs one item at a time. Users can keep
  sending while a response is active; queued items continue in order and can
  be removed or inserted immediately by interrupting the current item. Task
  Center remains the complete index rather than creating a separate Automation
  Center. Current schedules support one-time, daily, and weekly triggers;
  advanced time zones, Cron, event triggers, and retry governance remain
  incremental PRD work. Scheduled messages use the conversation's current
  history, Runtime, and saved knowledge retrieval settings; task
  details show execution status, and an active occurrence blocks duplicate
  Run Now actions. In the destination list, New conversation follows the current
  one, ahead of project history. New schedules default to 120 minutes per run
  (0 disables this limit; maximum 9999). Queue time is excluded and existing
  schedules do not acquire the limit. See the
  [Task Center PRD](./docs/features/task-and-job/task-center-prd.md) and
  [Scheduled Task PRD](./docs/features/task-and-job/scheduled-task-prd.md).
  Status counts and filters identify running tasks and those needing attention;
  structured questions remain actionable in their conversations.
- [x] **Memory and Smart Heartbeat**: Plans trigger shared incremental reviews
  instead of separate heartbeat reports. Choose memory/graph updates only or
  evidence-backed suggestions for open items, disagreements, revisions, and
  candidate conventions. Accepted open items create paused tasks; confirmed
  conventions become long-term background. Suggestion failures can be retried
  independently without undoing reviews.
- [x] **Smart heartbeat settings and scope**: Supervisor / Smart heartbeat
  manages daily or weekly Global or selected-Project plans and suggestions.
  Task Center and Settings do not duplicate this form. Pending suggestions are
  not repeated; dismissed suggestions can return with changed evidence.
  Project/global processing progress share one source-version timeline; real-time conversation
  intervention remains planned. See the
  [implemented rules](./docs/features/conversation-supervision/logic-design.md).
- [x] **Stories, experiences, and time-spiral navigation**: Reviews organize
  events into project features, threads, and optional cross-project stories.
  Users can rename, merge, reassign, remove, and undo adjustments. Experiences
  retain formation/application evidence and human-edit markers; heartbeat
  suggestions can identify stalled stories or potentially useful experiences.
  Flat and lazy-loaded WebGL spiral views share selection and sources, with
  a flat-view fallback and graphics cleanup. Organization and suggestions may
  incur model costs and require source verification. See the
  [implementation evidence](./docs/features/conversation-supervision/progress.md).
- [x] **Supervisor reviews, story graphs, and activity**: Review a selected scope
  and period, read dated supervision results and history in Work review, inspect saved result graphs and sources, confirm or revise entities,
  and continue a discussion with source-linked review context. Sidebar feedback follows or pins a
  Conversation or Task and opens its matching result. It shows target names with
  compact pin/refresh buttons and preserves long-title readability and keyboard
  focus in narrow sidebars. Activity combines heartbeat
  and downstream review stages, including failures and links to older results.
  Automatic stages process only new, changed, or unprocessed source portions;
  no-change checks skip model calls. Manual review is also incremental by default;
  explicit reanalysis rereads the period without changing shared progress.
  Automatic reviews do not resume user-paused runs. Reviews save batches with
  their facts and sources. Runs can pause and resume from
  saved progress, without fixed-duration automatic pauses; settings expose
  concurrency, per-request timeouts, batch sizes, and response capacity.
  Activity emphasizes connected stages and saved-batch coverage, with secondary
  statistics in expandable details. Work review uses a vertical full-width
  flow with a separate run status and correctly placed empty state.
  Calls remain read-only without tools and may incur model charges. See the
  [implementation and evidence](./docs/features/conversation-supervision/progress.md).
  Manual starts, automatic triggers, and resume share one active review;
  cancellation from Activity preserves saved batches and holds admission until
  cleanup finishes. Cancelled reviews cannot resume. Story-graph events, entities,
  and relations have separate counted tabs synchronized with canvas selection.
  Continue discussion opens directly from feedback or graph sources, with an
  editable question and explicit target-conversation navigation. The UI no
  longer exposes knowledge-entity writeback controls or redundant context
  explanations. Smart heartbeat shows actionable suggestions rather than report
  metrics and trends.
- [ ] **Further supervision capabilities** (planned): Full event-by-event replay,
  Experiment targets, chronological manual-edit audits, event
  triggers, and broader execution observation remain incomplete. Current automatic
  review respects input budgets and the rolling window; deleting reports does not
  reset processing progress or rebuild graphs. See the
  [Conversation Supervision PRD](./docs/features/conversation-supervision/prd.md).
- [ ] **Batch runs and comparison lab** (planned): Compares model, Prompt,
  role, and workflow configurations in batches and summarizes quality,
  duration, tokens, cost, failure rate, and artifact differences.
- **Story Graph read tools (Desktop 0.15.9 / Agent 0.15.3)**: Agents can search saved work,
  read current claims or timelines, and page through source evidence. Supervisor
  enablement and Runtime assignment control discovery and calls, including old
  sessions. Model, local Harness, and local/remote OpenCode and Continue share
  the desktop reader. Queries make no model calls and do not infer replacement
  from newer reviews. Shared source-version facts, stories, and experiences are
  available across permitted scopes; `as_of` remains deferred. Keyword matching
  and tool guidance support model-selected lookups without automatic full-graph
  context injection; experiences remain advice, not instructions. See the
  [design and validation](./docs/features/conversation-supervision/story-graph-mcp-design.md).
  Desktop `0.17.5` defaults source reads to the current complete message and can
  page through surrounding messages in the same conversation. Historical
  excerpts require explicit selection and never replace unavailable current
  content. Permissions and graph settings still apply; see
  [source context](./docs/features/conversation-supervision/story-graph-source-context.md).
- [ ] **Temporal memory and fact-conflict detection** (planned): Adds validity
  periods, current/expired/conflicting fact detection, fact checking, and
  evidence tracing to memory and the knowledge graph.
- [ ] **Visual controlled workflows** (planned): Versioned DAGs, conditional
  branches, business confirmations, cancellation, and recovery, with execution still
  passing through Main Runtime boundaries.
- [ ] **Unified Run Graph and replay** (planned): Connects Tasks, Subagents,
  models, knowledge, tool activity, usage, and artifacts for failure
  diagnosis, retry, and redacted export.

### Browser, communication, voice, and application maintenance

- [x] **Realtime voice and Voice Assistant**: Talk in a conversation or start
  the standalone assistant. Both require a compatible voice service. With
  MiniCPM-o 4.5, you can interrupt spoken replies and set the silence that ends
  a turn (200–5,000 ms, default 1,000 ms) for subsequent sessions.
- [x] **GoodBuddy Control**: The MiniCPM-o 4.5 assistant can find, open, message
  and stop other conversations. Ordinary conversations can opt in through MCP;
  delegated tasks do not inherit these tools.
- [x] **MiniCPM-o 5.5 native voice**: The standalone assistant can only find
  and read conversations. Results go to the voice service. Ordinary 5.5 voice
  sessions have no tools. Only completed assistant replies are saved to the
  original conversation, after playback if speech is enabled. User speech
  is not saved as a transcript. See [voice modes](./docs/features/full-duplex-voice/modes.md).

- [x] **Shared built-in browser for runtimes**: The right workbar retains its
  ordinary address bar, native page rendering and direct interaction. Playwright
  operates that same bundled Chromium page. AI runs automatically; users click
  and type directly, with no control-mode switch or additional file toolbar.
  No separately installed browser is required. A separate
  master switch decides whether assigned runtimes receive the capability in
  requests, with no per-use prompt after enablement. Turning Agent access off
  does not disable manual browser workbar actions. The Browser workbar and
  Agent share the same Conversation-owned session and serialized operation
  path, with Back, Refresh/Stop Loading, address entry, Go, Interaction, and
  Close actions. Stop Loading does not close the session, and user navigation
  changes the page the Agent sees next.
  Multiple tabs in one conversation share login state while keeping separate
  pages and navigation. Each model request retains its starting tab binding;
  unused request reservations do not create browser resources. Models can
  explicitly manage tabs and perform keyboard, drag, upload, download and dialog
  operations. Hidden views retain their pages; only explicit screenshots send
  images to the model.
  Windows evidence and untested platforms are recorded in the
  [implementation notes](./docs/features/computer-control/managed-browser-progress.md).
  Tabs can be closed while an AI request uses them without cancelling the
  whole request. A later explicit navigation creates a separate replacement
  tab; blank pages cannot reload, and switching or closing panels clears stale
  action errors.
- [x] **Client-computer control tools**: Managed separately from the built-in
  browser with scope, cancellation, timeout, output, and activity boundaries.
  The built-in Computer Use MCP runs the bundled Cua Driver `0.92.1` (Windows,
  macOS, and Linux on x64 and arm64), is off by default, and is enabled under
  Store → Local → MCP → Computer control. It can be assigned to direct
  models, OpenCode, Continue, and Pi, but not to DeepSeek Harness or remote
  projects. Policy blocks `install_extension`, `get_accessibility_tree`,
  `replay_trajectory`, and `install_ffmpeg`, and MCP image results are limited
  to 5 MB per image and 20 MB per result. Real-driver checks have passed on
  Windows 11 x64 only; the GoodBuddy window flow, installers, macOS permissions
  and signing, Linux X11/Wayland, and Windows arm64 remain unverified. See the
  [progress record](./docs/features/computer-control/progress.md).
- [x] **Remote messaging-channel projects**: WeChat ClawBot, WeCom (Preview),
  Feishu (Preview), DingTalk, and Telegram each have a system-managed project, independent remote
  conversations, working directory, processing backend, and
  task/activity ownership. Remote rows omit the repeated channel badge and
  title prefix inside a channel project. Search is shown for multiple remote
  conversations or an active search. Each channel controls complete-response
  length and segmentation according to platform capabilities rather than
  relying on a shared service truncation. Telegram's live Bot + model chain
  remains [pending acceptance](./docs/features/telegram-channel/progress.md).
- [x] **WeChat ClawBot QR login and media**: A separate Sidecar handles local
  QR scanning, verification codes, encrypted credentials, and text messaging.
  Personal WeChat chats support images and files, with at most four
  attachments and 12 MB total after decryption per message.
- [x] **Safe WeChat responses**: Can return images generated by the current
  task, or generate a Markdown attachment from the current final text after an
  explicit user request. It never automatically reads or sends existing
  workspace files.
- [x] **WeCom (Preview) and DingTalk connections**: Main-only encrypted settings,
  read-only environment-variable overrides, connection tests, dynamic
  enable/disable, sender scope, and status diagnostics.
- [x] **DingTalk QR setup (Preview)**: The Connection page supports QR bot
  registration and automatically saves credentials/enables Stream after
  authorization. Sender IDs still need explicit setup; manual credentials remain
  available. Live QR creation/wait/cancel and an injected-success Electron flow
  passed, but actual phone authorization and live messaging remain unverified.
- [x] **Managed local-model download source**: The Model Connections header shows
  the current source and a secondary button, right-aligned on the same row as the
  model-type tabs below Save. Its dialog selects ModelScope (default) or Hugging Face
  globally for future managed local-model downloads; changes save only on Confirm,
  Cancel leaves the saved source unchanged, and errors allow retry. Embedding, speech,
  and OCR source links open this dialog directly. A source without a complete verified file is
  explicitly unavailable and never silently falls back or combines files.
- [x] **Remote speech transcription**: Configure an OpenAI-compatible ASR service, encrypted API key, language and recording test. Optional result streaming is off by default; after recording and upload, text appears progressively and the final result is inserted into the original conversation draft. This is not live dictation or text-to-speech.
  Local recognition remains the default. Audio goes to the configured service;
  final text does not send a message automatically. Real Qwen3 ASR validation
  used file-backed Chromium audio, not a physical microphone or all platforms.
- [x] **Optional local speech-model management**: Model weights are not bundled.
  Provides verified downloads, progress and cancellation, source links, ZIP or
  local-directory import, switching, and removal.
- [x] **Local recording and offline transcription**: Captures microphone audio
  and transcribes with the selected local model, with stop, cancel, state
  feedback, and resource cleanup.
- [x] **Version checks and mirror source**: About and Updates selects GitHub
  (default) or the mirror. Manual checks, startup checks, and the download page
  use the same choice. Source now supports package downloads, size/SHA-256
  verification, cancellation and retry. Installed Windows NSIS builds offer a
  user-initiated Restart and update action that exits normally without a task
  or draft preflight, then starts the installer after successful cleanup.
  Installation progress stays visible, including updates requested by older
  clients with silent arguments, and the new version starts after installation.
  A single existing installation retains its scope; first-time installation
  keeps its normal finish page.
  Automatic downloading and installation for other formats remain pending;
  full-payload, all-users elevation and ARM64 upgrade validation is tracked in
  [desktop update progress](./docs/features/desktop-updates/progress.md).
- [x] **Application notifications**: Top-right error notifications dismiss after
  about five seconds; success and information notifications last about three
  seconds. Manual dismissal remains available without clearing input drafts.
  Field validation and contextual recovery messages remain local to their controls.
- [x] **Window recovery controls**: Rendering errors show a localized Reload
  action and renderer crashes offer a native recovery confirmation. Reload may
  lose unsaved input. See [window recovery](./docs/development/window-recovery.md).
- **Update cache cleanup (source integrated)**: Failed, cancelled and corrupt
  downloads are removed. Startup reclaims installed-version packages and partial
  files; intact newer candidates can be reused after verification. Settings offer
  manual cleanup, with visible lock failures and bounded retries, while unknown
  files and running executables are preserved. See
  [desktop update progress](./docs/features/desktop-updates/progress.md).
- [x] **In-app feedback**: About and Updates can submit problems, suggestions,
  or experience feedback with an optional email and one screenshot.
  Diagnostics are not uploaded by default; users can explicitly attach a
  bounded recent Desktop diagnostic summary. Failed submission preserves the
  draft, diagnostic choice, and request ID. Remote Runtime failure records retain
  available allowlisted protocol categories, method names and integer error codes,
  including wrapped causes, without raw response bodies. This does not identify
  an old incident's cause when its earlier record lacks those fields.
  Conversations, Prompts,
  credentials, file contents, paths, raw provider responses, and remote Agent
  logs are never attached.
- [x] **Private-network compatibility**: Permits in-app HTTP plus invalid,
  self-signed, or expired HTTPS certificates. Fixed platform services such as
  feedback and WeChat credential or media endpoints retain strict certificate
  validation.

### Open source, builds, and releases

- Desktop `0.27.0-rc.0` is a test release based on stable `0.19.0`.
  Desktop and DeepSeek Harness share `node-pty` `1.2.0-beta.15` for Linux
  prebuilds and macOS helper setup. Native packaging and public release
  verification are still required. This release adds realtime voice
  conversations, a separate Voice Assistant, original-file delivery for every
  attachment, original-message search in Story Graph, browser-tab recovery,
  on-demand canvas PDF loading, and multiple instruction Skills and external
  knowledge bases in server-hosted personas. It adds clearer streaming limits
  and HTTP 413 compaction guidance, and keeps Office close confirmation
  reachable in narrow panels. It also carries forward the Pi/DeepSeek Harness
  package management, shared compression, compact composer, Windows update,
  Host navigation, remote stale-request, and direct-model tool-catalog fixes.
  The current candidate also adds ShareServer tasks for approved devices,
  conversation view-panel layouts with isolated per-cell workspaces, cross-
  Runtime reasoning effort, complete direct-model tool results, configurable
  local tool environment variables, selective data transfer, MiniCPM-o 5.5
  native voice and configurable turn-end silence for MiniCPM-o 4.5.
  The RC does not replace GitHub Latest or the website's stable download index.
  Voice requires a configured voice gateway, and voice weights are not bundled;
  the persona additions require a compatible ShareServer. The database schema
  moves from 67 to 68 and Runtime settings from 22 to 23. Back up user data
  before upgrading if you may need to roll back. Desktop uses OpenCode
  `1.19.6`; Agent `0.15.18` is not being republished. LoongArch is not
  part of this candidate. Full installer, upgrade, physical-microphone,
  cross-platform voice, and real external knowledge-base validation remain
  partially unverified.
- Desktop `0.18.3` and Agent `0.15.16` are published. See [release preparation](./docs/development/release-preparation-0.18.3.md).
  The Windows installer trims duplicated runtime libraries and development
  files and ships the Simplified Chinese and US English Electron locales.
  Segmented controls follow the system motion preference, and the custom task
  dialog puts help beside a single compact title. The [Pi evaluation](./docs/agent-runtime/providers/pi/README.md)
  records SDK probe results and proposed integration work.
- Desktop `0.19.0` uses the same product code as `0.19.0-rc.2`. Local OpenCode
  keeps compaction summaries out of replies, and the divider marks where
  compaction began. Pi no longer limits replies to 128 tokens in long
  conversations because of an assumed context window, and reports replies
  cut off at the output limit as failed. Agent `0.15.18` is already public
  on GitHub and OSS as a non-Latest release and is unchanged. `0.19.0` carries
  forward the `0.18.5` scope, which was never released as a stable version
  (only `0.18.5-rc.0` was published, as a prerelease). Schema 67; remote
  execution requires runtime/acp 7, so the Agent needs `0.15.17` or later, and
  Agent `0.15.18` needs Desktop `0.19.0-rc.0` or later.
  Desktop DeepSeek Harness moves to `0.3.0-rc.2`
  (Cordis `4.2.0`, still an upstream RC) and accepts OpenAI Chat Completions,
  OpenAI Responses and Anthropic Messages connections. OpenCode `1.19.3`,
  Continue `1.5.47`, Agent Node `24.19.0` and protocol `2.0` are
  unchanged. Six standard Desktop targets, no LoongArch. Mirror downloads,
  managed Python and Agent packages come from the `goodbuddy-releases` OSS
  Bucket. `0.19.0` was published as GitHub Latest and verified against the
  website's `releases/latest.json` index.
  New since `0.18.5-rc.0`: bundled Pi `1.7.0` for local projects; Runtime
  settings in the Application Center; the built-in Computer Use MCP (Cua Driver
  `0.73.7`, off by default); canvas shape tools with held-pen shape recognition;
  run-location labels for MCP and connectors; remembered collapsed projects and
  dot-only status in the sidebar; OpenCode and Pi compaction at GoodBuddy's
  threshold; and remote-project fixes that keep desktop-only tools out and save
  direct-model images into the remote project. Carried forward from `0.18.5`:
  @ ShareServer personas in the composer; an All
  projects sidebar that groups every project's conversations and reopens the
  last project; Ctrl/Cmd+K, Ctrl/Cmd+B, Ctrl/Cmd+, and recordable in-app
  shortcuts; Magic Notes drafts kept automatically, workbar note editing, one
  pinned entry per note, checklist toggles in read mode, streamed question
  answers, canvas pen pressure and searchable PDF export; the current context
  meter with dividers for manual, OpenCode, and Pi native compaction; streamed
  model tests with a timing log and direct token limits; and device sharing
  of read-only model configurations and persona knowledge files.
- Desktop `0.18.2` carries forward the unpublished `0.18.0` scope. It defaults to
  the workbench, reorganizes Application Center and
  exposes older task history. It removes several fixed configuration/list
  counts, preserves valid conversation fields and healthy saves, retains
  unresolved knowledge-processing failures, and caches Office editor assets.
  Supervisor retention can reach 36,500 days without changing existing values.
  Schema advances from 65 to 66; back up user data, adjacent notes and settings,
  and restore the pre-upgrade backup to downgrade. Agent `0.15.15` carries shared
  Continue configuration-count and image-source validation changes; Runtime
  pins and protocol versions do not change. Native Continue still displays at
  most 200 prompts in its static inventory; this is not a claim of unlimited
  lists, transport, context or hardware capacity.
  Current-source Linux x64 validation used two real text-provider requests and
  one fixture image save, not real image generation or installed UI acceptance.
  Neither Desktop `v0.18.0` nor `v0.18.1` reached installer publication.
  The file-list test now loads one Electron page and mounts a fresh panel
  for each layout. All 16 scenarios passed in two Windows runs without
  changing product code, existing assertions or timeouts.
  Agent `0.15.15` is public on GitHub and OSS with all three targets and is
  non-Latest; its minimum Desktop version remains `0.18.0`.
  Desktop `0.18.2` became GitHub Latest on November 18 with 20 assets after
  the same-tag packaging retry; the publish job for GitHub and OSS succeeded.
  GitHub-only source push, six Desktop targets, no Agent rebuild and no LoongArch;
  uncommitted Pi exploration is excluded. See
  [recovery preparation](./docs/development/release-preparation-0.18.2.md).
- Desktop `0.17.5` adds continuous canvas views, sharper PDF display, remote
  transcription, explicit ShareServer model imports and preview DingTalk QR
  setup. It improves note editing/media saves, authenticates Office through the
  registered device, and fixes remote follow-up after Desktop Runtime eviction.
  It also adds member registration, server-hosted personas and complete graph
  source context. Agent `0.15.14` preserves remote model errors and retries only
  confirmed pre-connection failures; it requires Desktop `0.17.5`.
  Schema 65 and Runtime pins are unchanged. Existing development
  evidence does not replace exact-candidate CI or close the phone authorization,
  physical microphone and installed-package gaps. Six Desktop targets only,
  no LoongArch; Agent has three separate native targets and remains non-Latest.
  Both production workflows succeeded on their first attempt and the releases
  became public on 2026-11-13, Desktop Latest and Agent non-Latest. The user
  explicitly selected GitHub-only publication; origin was not synchronized.
  Public metadata, indexes, macOS signatures and website links were verified,
  without installer downloads or installed-app acceptance. See
  [release preparation](./docs/development/release-preparation-0.17.5.md).
- Desktop `0.17.4` and Agent `0.15.13` repair remote task progress synchronization
  without reopening the old execution channel or replaying the task. Hosts need
  the new Agent; its catalog requires Desktop `0.17.4`. Desktop also updates
  Harness and DS Web to `0.2.2-rc.1` with Cordis `4.1.0`, bundles the missing
  startup dependency and adapts tool/session initialization. Managed SSH still
  does not support DSH. Schema 65, OpenCode `1.19.3`, Continue `1.5.47` and
  protocol versions remain unchanged. Final candidate CI and both production
  tag workflows succeeded; GitHub published Desktop and Agent on 2026-11-08,
  with Agent non-Latest. This does not extend installed-package acceptance.
  No LoongArch. See
  [release preparation](./docs/development/release-preparation-0.17.4.md).
- Desktop `0.17.3` adds local knowledge document references and inline reference
  editing, with collapsed source details beneath sent messages. Normal Runtime
  completion is no longer converted to failure by unfinished tool metadata;
  partial tool output remains available and unfinished tools are interrupted.
  Failed remote recovery releases the send/queue gate, and a daemon restart
  no longer leaves new requests using a terminal cached connection.
  Agent `0.15.12`, schema 65 and Runtime pins remain unchanged. Development
  evidence includes Electron document reading and Linux Host recovery checks,
  not installed-app acceptance of both new fixes. Main CI and tag workflow
  succeeded; GitHub published stable `v0.17.3` on 2026-11-08. These publication
  facts do not extend installed-package acceptance. No LoongArch or new Agent release.
  See [release preparation](./docs/development/release-preparation-0.17.3.md).
- Desktop `0.17.2` repairs reattachment after a cached remote channel closes or
  becomes stale and avoids unintended cancellation of accepted tasks. Exported
  Desktop diagnostics retain bounded protocol failure details. Agent daemon,
  protocol and Runtime locks are unchanged; Agent `0.15.12` is not republished.
  Linux x64 development evidence includes controlled real-OpenCode recovery
  and four real-provider requests; it is not installed-UI or physical network-outage
  acceptance. Main CI passed and the immutable tag workflow succeeded on
  attempt 3; GitHub published stable `v0.17.2` on 2026-11-06. These publication
  facts do not extend installed-package acceptance. No LoongArch build. See
  [release preparation](./docs/development/release-preparation-0.17.2.md).
- Desktop `0.17.1` brings content-column creation/editing for text and canvas
  notes, one-row new-entry controls and refined draft confirmations. Application
  error notifications now dismiss after five seconds without clearing drafts;
  success/information notifications retain three seconds. The canvas attachment
  commit adds regression coverage for an existing capability, not a new feature.
  Agent `0.15.12`, schema 65 and Runtime pins are unchanged. Main CI and the
  six-target tag workflow succeeded; GitHub published stable `v0.17.1` on
  2026-11-05. This publication fact does not extend installed-package acceptance.
  No LoongArch or new Agent release. See
  [release preparation](./docs/development/release-preparation-0.17.1.md).
- Desktop `0.17.0` fixes visible Windows NSIS update progress, including
  updates initiated by older clients, and launches the new version after
  installation. Agent `0.15.12`, schema 65 and Runtime pins are unchanged.
  Source evidence covers isolated small-payload x64 installers, not full-payload,
  all-users elevation or ARM64 upgrade acceptance. The immutable tag workflow
  succeeded on attempt 3 after an Apple ticket-service network failure and an
  expired build artifact. GitHub published stable Latest `v0.17.0` on 2026-11-05;
  this does not extend installed-package acceptance coverage. No LoongArch build
  or new Agent release. See [release preparation](./docs/development/release-preparation-0.17.0.md).
- Desktop `0.16.13` adds System One role selection, canvas file attachments and
  paste handling, and raw attachments for local/SSH direct models. It preserves
  automatic role results, keeps transfer bytes out of prompts, improves note
  content alignment and retains success/info notifications for three seconds.
  Message-source navigation no longer completes against an unmounted target;
  canvas editors and viewers open in Fit width mode.
  Agent `0.15.12` includes more useful Runtime launch failures. Schema 65 and
  Runtime pins are unchanged. Main CI and both tag workflows succeeded.
  GitHub published Desktop `0.16.13` on 2026-11-04 and Agent `0.15.12` on
  2026-11-03 (UTC); this does not extend installed-package acceptance coverage.
  No LoongArch build. See
  [release preparation](./docs/development/release-preparation-0.16.13.md).
- Desktop `0.16.12` adds Playwright-driven managed browser actions, local message
  editing and branching, Office selection AI, Windows NSIS update download and
  restart handoff, workspace file icons, Windows file links, message dates and
  action feedback. It also fixes normal Runtime completion after tool failures,
  retries remote preparation without replaying unsubmitted work, and improves
  WeCom/device-sharing boundaries. Agent `0.15.11` carries the remote
  initialization and terminal-state changes. Automatic installation remains
  Windows NSIS-only. GitHub published Desktop `0.16.12` on 2026-10-31 and Agent
  `0.15.11` on 2026-10-30; this publication fact does not extend installed-package
  acceptance coverage. See [release preparation](./docs/development/release-preparation-0.16.12.md).
- Desktop `0.16.11` / Agent `0.15.10` add remote direct-model workspace tools
  and bundled ripgrep, fix ACP reconnection and recovery completion, and preserve
  direct-tool output during retirement. Desktop drives direct-model execution;
  this is not autonomous ACP continuation after Desktop exits.
- Remote transcript checkpoints share batches with the durable commit-before-ACK
  barrier retained; unchanged message projections avoid redundant updates.
  Remote Continue reuses its validated account-owned cache while cleaning prompt
  files. Probe write reductions are scoped measurements, not overall device
  performance claims. WeCom reads the authorized human ID from real whoami output
  and reports CLI failures; Preview status is unchanged.
- Office editing and device registration use compatible ShareServer services.
  Chat adds older-message dates and minimap day markers; task strips follow
  frosted appearance. Workbench demos and OpenCode v2/Droid marketplace plans
  are not shipped product capabilities. Schema stays 65 and Runtime pins are
  unchanged; exact candidate CI, native packages and public verification remain
  pending. See [release preparation](./docs/development/release-preparation-0.16.11.md).
- Desktop `0.16.10` adds interactive HTML previews and sender-ID hints for
  unknown WeCom, DingTalk, and Feishu direct senders. Adding a sender edits a
  draft that must be saved; unknown senders cannot execute requests and groups
  receive no hint. HTML previews retain application API isolation and browser
  CORS, but can run scripts and access external services.
- OCR models and remote services share model connections, with independent
  section saving. Platform workspace edits regain a save action; page tabs,
  chat header alignment, sidebar focus, and Windows ARM64 all-users default
  installation paths are corrected. Existing installation paths are retained.
- Story graph tools return grouped history and structured context with source
  IDs; automatic reviews remain incomplete evidence, not authoritative rules.
  The spiral fits active event time. Agent `0.15.9` updates remote tool
  descriptions; schema stays 65 and Runtime pins are unchanged. Exact-candidate
  CI, native packaging, public checks, and current-source shared Linux Host
  acceptance remain pending. See [release preparation](./docs/development/release-preparation-0.16.10.md).
- Desktop `0.16.9` / Agent `0.15.8` update OpenCode to `1.19.3`;
  Desktop DeepSeek Harness is `0.2.1-rc.2`, while Continue remains `1.5.47`.
  Continue and Windows controlled DSH cancellation clean up owned command
  descendants; local/remote OpenCode preserve cancelled subtask states and
  collected progress. Supervisor story bands are segmented and the initial
  camera, review-scoped story list and canvas height are corrected.
  Schema remains 65. Factory Droid documentation/probes are not a newly
  integrated product Runtime. Current-source Windows/Linux cancellation
  evidence is recorded in the [validation report](./docs/agent-runtime/validation/cancellation-fixes-2026-10-23.md);
  full candidate CI, native packaging and public verification remain pending.
- Desktop `0.16.8` publishes saved Supervisor batches even when the current
  candidate list no longer contains their original entities. Existing identities
  resolve from storage; deleted or revoked entities become new facts for saved
  batches. New unsaved results retain candidate validation. Schema remains 65
  and Agent `0.15.7` is unchanged; exact-candidate CI and native release validation
  are still pending.
- Desktop `0.16.7` carries forward unpublished `0.16.5`/`0.16.6` content and moves message channels into the card-based Apps center.
  Feishu and WeCom integrations are **Preview**, including platform tools and
  document references; permissions, Runtime and platform availability apply.
  Real platform business acceptance remains incomplete; see
  [validation boundaries](./docs/features/external-apps/progress.md).
  Magic Notes adds scoped questions and canvas-region capture and removes fixed
  import/save quotas. Chat file/image previews remain bounded by memory and
  decoding support; remote binary previews require the accompanying Agent update.
  Local tool settings offer automatic, built-in and custom selection; existing
  managed selections migrate to automatic mode while custom paths are preserved.
  Database schema advances from 63 to 65. Back up data, adjacent notes and settings
  before upgrading. Candidate CI, native packaging, Agent production-path Host
  validation and publication verification remain release gates; no LoongArch
  build is included.
- Desktop `0.16.4` moves remote-host management into the Apps center, adds a chat-history minimap
  with an Appearance switch, and improves navigation, waiting-state feedback, graph zoom, and
  attachment boundaries. Hosts shows locally available Agent packages before refreshing remote
  information, and schema remains unchanged. Linux AppImages use canonical
  architecture names and are checked for their embedded SquashFS payload.
- Desktop `0.16.2` adds an all-time Supervisor review range and waits for messages and tasks to
  settle before including them in a review. It also improves Magic Notes action labels, contains
  terminal IME composition layout, and upgrades the database to schema 63.
- Desktop `0.16.1` smooths the message-to-composer transition: messages extend to the composer
  outline before fading, and light/dark theme backgrounds and focus boundaries no longer create
  an abrupt solid band above the input. Schema remains unchanged.
- Desktop `0.16.0` moves expert and team-role selection into the composer and persists the
  selection per conversation. Historical messages retain the role used for their request,
  including after a role is renamed or removed; schema remains unchanged.
- Desktop `0.15.14` restores continuation for legacy Supervisor reviews that failed because a
  source changed or was removed. Sources that keep changing are re-frozen only within a bounded
  number of attempts and then omitted so the review can finish while retaining surviving progress.
  Settings categories also show matching icons to make the settings page easier to scan. Schema
  remains 62.
- Desktop `0.15.13` / Agent `0.15.6` move desktop business SQLite ownership into
  one typed storage utility process and keep Remote Runtime changes coordinated.
  Assistant, Knowledge, attachments, runtime bindings and ledgers retain their
  paths and transaction semantics. Direct models continue after tool failures,
  while bounded paged output, Magic Notes tags, Supervisor aliases, settings
  preload and workspace metadata are corrected. Schema remains 62.
  Focused storage and Supervisor orchestration passed, but the required C01–C07
  concurrent acceptance matrix, cross-platform storage-process installation and
  low-end comparisons remain explicit follow-up gates; no universal performance
  claim is made. See the
  [preparation record](./docs/development/release-preparation-0.15.13.md).
- Desktop `0.15.12` / Agent `0.15.5` add Telegram private-channel configuration
  (complete real-bot-plus-model acceptance remains pending) and custom local-date
  review ranges. Supervisor uses lazy graph/source reads, indexed Worker queries,
  cached digests and windowed selectors; final publication can still block Main.
  Unpublished reviews omit deleted conversations and recompute affected batches,
  retaining published history. Transient model failures allow one extra attempt
  with possible additional cost. Remote startup/cancellation, channel delivery,
  long-message disclosure state and missing historical timing are corrected.
  Schema 62 adds channel support and lookup indexes; back up the complete data
  directory and restore it to downgrade. Development audits recorded 15 external
  text requests across two separate stages; this release preparation adds none.
  Exact-source CI and native packaging remain required. See the
  [preparation record](./docs/development/release-preparation-0.15.12.md).
- Desktop `0.15.11` / Agent `0.15.4` remove Ask/Execute and general tool
  approvals, including the former read-only boundary of old Ask conversations.
  Schema 60 and Runtime settings 22 remove retired metadata; back up the complete
  data directory before upgrading, and restore that backup to downgrade.
  Remote execution requires coordinated runtime/acp 6 packages. Workspace imports,
  file timestamps/sorting, conversation-image discovery and remote expert image
  saves accompany removal of the Results page without deleting stored artifacts.
  State-based timing does not reconstruct old durations; cache rates use complete
  OpenCode input totals. Review history, responsive layouts and story-colored
  actual event intervals retain unassigned events and neutral gaps. Summary reads
  and review initialization reduce bounded I/O without universal performance claims.
  Development evidence includes 25 real text requests for unified execution and
  expert image saves, not new release-preparation requests or image generation.
  Exact-candidate CI, signed packages, public verification and cross-version
  active-operation recovery are separate from those checks. See the
  [preparation record](./docs/development/release-preparation-0.15.11.md).
- Desktop `0.15.10` unifies project/conversation navigation with ten recent
  conversations, adds independent Supervisor model selection and a default-on
  per-conversation Story Graph switch. Indexed activity paging and complete
  summaries, document Workers, lazy startup, narrower render subscriptions,
  windowed lists, terminal batching and old Runtime cache cleanup reduce repeated
  work without promising universal speedups. Schema 58 requires a pre-upgrade
  database and notes backup. Frequent local writes use NORMAL and can lose a
  recent suffix on power/system failure; remote acknowledgments, channel delivery
  and task lifecycle writes retain FULL. Agent stays at 0.15.3. Four real Host
  model requests and a 1,000-line Unicode SSH terminal check passed; exact-source
  CI and six native packages remain release gates, and reported remote resume
  failures are not claimed fixed. See the
  [preparation record](./docs/development/release-preparation-0.15.10.md).
- Desktop `0.15.9` adds shared review progress, stories, experiences, and spiral
  graph navigation, with schema 56 backup/rollback requirements and possible
  model costs. Conversation/message windowing, Markdown caching, read-only
  Workers, incremental activity writes, and checkpoint event batches reduce
  repeated work without promising universal speedups. In-page find excludes
  unmounted rows, rapid scrolling can show placeholders, and unavailable Workers
  can fall back to synchronous reads. Execute configuration changes no longer
  require duplicate native confirmation. Electron is 44.5.1. Four current-source
  real Host model requests passed; exact-candidate CI and packaging remain required.
  See the [preparation record](./docs/development/release-preparation-0.15.9.md).
- Desktop `0.15.8` and Agent `0.15.2` add Execute-only saving of conversation
  images to absolute local or Host paths, with explicit overwrite and no WebP
  conversion. MCP settings list image tools without promising availability in
  every mode. Notes gain new-entry cancellation, edit-focus restoration and full
  available content width. Missing browser and frosted-appearance preferences
  default to enabled; saved choices remain unchanged. Schema stays at 52.
  Real Linux x64 Host tool-layer evidence and remaining exact-candidate CI and
  package checks are separated in the
  [preparation record](./docs/development/release-preparation-0.15.8.md).
- Desktop `0.15.7` reuses completed streaming Markdown blocks and conversation
  derived values without changing the default streaming cadence. Activity records
  load on entry, refresh every 15 seconds while visible, and offer manual refresh.
  Local custom MCP discovery failures are isolated per service. Managed model
  source selection moves to a confirmation dialog in Model Connections, and Device
  Sharing becomes an opt-in test feature. Schema remains 52. Exact-candidate CI
  and packaging are still required; component benchmarks are not full-App results.
  See the [preparation record](./docs/development/release-preparation-0.15.7.md).
- Desktop `0.15.6` adds optional, persisted frosted-glass header/checklist surfaces
  (off by default, without OS desktop transparency), reduces repeated chat renders,
  and supports direct previews for draft/queued images. Settings are grouped with
  right-aligned switches, and note headers/editor spacing are tighter.
  Local OpenCode retries explicit transient MCP transport failures once after
  cleanup and retires uncertain names; it does not replay prompts or tool calls.
  Redacted MCP diagnostics support feedback. Schema 52 adds execution-statistics
  indexes; back up the database and notes before upgrading.
  See the [preparation record](./docs/development/release-preparation-0.15.6.md).
- Desktop `0.15.5` updates Smart heartbeat and incremental review, preserves
  cancelled-turn history, floats checklist details, and exits note editing after
  saving. It also adds manual note tags with AND filtering and rename/merge/delete,
  a persistent two-pane note layout with a full-width overview, sticky workspace
  file controls, cached OpenCode terminal dependencies, and shorter MCP names.
  Schema 51 adds tag storage alongside the migration of pending legacy memory
  proposals into unconfirmed conventions; back up the database and adjacent notes before upgrading.
  See the [preparation record](./docs/development/release-preparation-0.15.5.md).
- Desktop `0.15.4` introduces layered Runtime/model choices and separate
  system-task usage, and reduces duplicate Runtime instructions and history.
  Schema 49 migrates project/conversation choices; rollback requires the complete
  pre-upgrade database and adjacent notes backup. Agent `0.15.1` requires Desktop
  `0.15.4` and fixes remote Continue history wrapping without changing locked
  Runtime versions. See the [0.15.4 preparation record](./docs/development/release-preparation-0.15.4.md).
- Desktop `0.15.3` restores local direct-model manual compaction, retains tool
  authorization for the request lifetime, clarifies cancellation and sidebar/note
  controls, avoids redundant startup/storage work, and trims duplicated package
  dependencies and development files. It does not claim a proven overall rendering
  speedup. Office live editing remains a design, not a delivered capability.
  See the [0.15.3 preparation record](./docs/development/release-preparation-0.15.3.md).
- Desktop `0.15.1` carries forward the unpublished `0.15.0` Obsidian integration, conversation capture into Magic
  Notes, and preview local native clients, plus knowledge, Supervisor, and UI
  fixes. Schema 48 adds conversation-source metadata; older clients require a
  complete pre-upgrade backup for rollback. Agent `0.15.0` requires Desktop
  `0.15.2`, retains Node `24.19.0`, and updates remote telemetry opt-out and
  disabled Continue update-check behavior without adding remote client shortcuts.
- Desktop `0.15.1` completed all six native release targets and GitHub/OSS publication.
  Desktop `0.15.2` adds read-only Story Graph tools and a fully editable
  Supervisor follow-up message, simplifies note capture, and improves exit diagnostics.
  Remote Story Graph requires the paired Agent `0.15.0`; planned Host and cloud
  management applications remain unimplemented. Current candidate evidence is in the
  [0.15.2 preparation record](./docs/development/release-preparation-0.15.2.md).
- Desktop `0.13.15` carries forward the unpublished `0.13.14` changes to paged Supervisor reviews and resume behavior,
  native ripgrep searches, to-do layouts, and explicit remote follow-up after an
  uncertain result. Database schema 47 requires a complete pre-upgrade backup
  for rollback to older clients.
- Desktop `0.13.16` separates structure upgrades from legacy history reclamation,
  removes fixed-duration review pauses, and clarifies Supervisor layouts.
  It adds no schema change over `0.13.15` and requires no Agent update.
- Agent `0.13.3` reclaims idle Runtimes and retires displaced Agents after existing
  work drains. Its packages require Desktop `0.13.12`;
  update Desktop first, then the Host environment. Node remains `24.19.0`.
- Agent `0.13.4` waits for model delivery acknowledgements before completion,
  preserves completed results when idle Runtime cleanup fails, and removes verified
  inactive Agent payloads and owned orphan processes after environment updates.
  History and active or uncertain installations are retained. Its independent
  packages require Desktop `0.13.14` or later. Since `0.13.14` did not publish,
  upgrade to Desktop `0.13.15` first, then update the Host.
- Release preparation requires the full test suite, notes verification,
  typecheck, and lint. Candidate main-branch CI, its production build, native
  packaging, and publication verification remain separate acceptance steps.
  No local production build, packaging, or LoongArch preview is requested.
  Current validation status is recorded in the
  [release preparation record](./docs/development/release-preparation-0.15.0.md).
- Desktop `0.13.12` and Agent `0.13.3` have completed their native release jobs;
  this does not replace development-time real-Host scenario coverage.
- Validation records remain separate from implementation status. Current-source
  storage validation covers real local and Linux x64 Host tool workloads,
  concurrent projects/conversations, cancellation, and lossless database migration.
  Runtime process reuse has real Windows full-App and Linux x64 Host evidence;
  PPTX OCR and idle-memory release have real Windows file evidence. Image tools
  have real provider generation/editing and Host transport evidence. Full
  UI-driven natural-language invocation and local/remote switching are not
  covered by those records. The candidate still requires main CI and
  native release packaging. See the [Runtime evidence](./docs/features/assistant-workbar/progress.md)
  and [image-tool evidence](./docs/features/conversation-media-generation/progress.md).
- Before release preparation, `9836a4c` passed 4,858 local tests with 67 skipped,
  full typecheck and lint; real-provider canvas analysis remains unverified.
  Its three native Agent CI builds passed. Desktop CI run `35485936807`
  passed 4,875 tests but failed eight Electron tests before UI assertions because
  the Linux sandbox helper was not configured. The candidate configures the
  helper and runs tests under Xvfb without disabling sandboxing. Candidate-local
  validation, main-branch CI and native tag packaging are tracked separately;
  no local production build or package is part of release preparation.
- [x] **0BSD open-source license**: Original code can be freely used, copied,
  modified, distributed, and commercialized. Third-party components and
  resources retain their own licenses.
- [x] **Reproducible dependency installation and source builds**: Uses locked
  dependencies, Node.js 24, and unified test, type-check, lint, and production
  build commands.
- [x] **Six-target native release matrix**: Native runners build Windows,
  macOS, and Linux `x64` and `arm64` targets with release manifests and SHA-256
  hashes. Windows provides NSIS and portable ZIP, macOS DMG only, and Linux
  AppImage, DEB, and RPM, for 12 installers and 20 published assets.
- [x] **Desktop Runtime package verification**: Offline OpenCode dependencies
  are copied without electron-builder's root node_modules exclusion; DSH
  session projection is bundled into the unpacked Host. Final package checks
  compare the offline dependency tree and reject external DeepSeek imports.
  Windows x64 CI additionally imports the packaged OpenCode plugin and checks
  the real DSH UtilityProcess handshake before publishing.
- [x] **DMG-only update manifests**: Current Desktop and website readers accept
  DMG-only and historical DMG/ZIP manifests. Older macOS GitHub readers and all
  older mirror readers require a manual upgrade from the download page.

### Open interfaces, team collaboration, and remote execution

- [x] **Remote Continue delivery**: Current source supports a
  managed CN 1.5.47 package, Agent HTTP-to-ACP adaptation, model routing, project
  selection, and native checklists. Linux x64 development packages passed real
  model, cancellation and reconnection checks. Default packages include OC/CN;
  Windows desktop-to-Linux checks cover installation, checklist updates, long lists,
  cancellation and restart recovery. Execute session MCP delivery passed real
  text-model Host checks with a substituted image service, not real image generation.
  Published Agent `0.13.4` requires Desktop `0.13.14` or later; publication and native
  platform acceptance remain separate from Linux development evidence. See the
  [validation record](./docs/agent-runtime/validation/remote-checklist.md).

- [x] **Remote task delegation**: Enabled only after the user explicitly
  configures an endpoint and token, uses HTTP(S) according to the global
  private-network compatibility setting, and writes results to a persistent
  outbox.
- [ ] **Headless Runtime API** (planned): A local-first Task, event, state, and
  artifact API with scoped, expiring, rate-limited, and revocable tokens.
- [ ] **GoodBuddy Team Hub** (planned): An optional service for organizations,
  RBAC, project sharing, remote Agents, policy distribution, and tenant audit.
- **Historical SSH Host and remote execution-space validation records**: Host CRUD,
  Host Key, encrypted credentials, Project UI, Workspace, OpenCode ACP v5,
  Agent-owned Prompt/gateway/transcript, read-only Ask, full-account Execute,
  cancellation, exact detached-Agent reconnection, and release-only
  dual-architecture resource verification were wired. The then-current Linux x64 source
  passed a real-model and tool matrix covering detach, process exit, relay
  loss, concurrency, cancellation, provider failures, Agent restart, and
  Desktop SQLite recovery. A test-signed Agent `0.11.17`
  package on Linux x64 additionally passed two concurrent Ask reads, an
  Execute write/read, and six real managed-gateway model requests with the
  configured custom headers and body fields. No provider request was replayed,
  and scanning the isolated Agent state found no API key or custom request
  value. The public signing-key registry is provisioned. Direct control-plane
  source does not wait for a new installer-bearing package, but the current
  formally signed Linux x64/arm64 artifact matrix still requires public
  verification, along with GitHub/Beijing mirror, dual-architecture, and
  offline GoodBuddy transfer release acceptance. Until these gates pass, this
  path must not be described as published or as having passed formal release
  acceptance.
- [ ] **Host and cloud environment management** (partly done): On 2026-10-13 host
  management moved into App Center as the Hosts application, with the host list
  and Agent packages; see [progress](./docs/features/remote-host/progress.md).
  The list/detail workspace is still planned. A sibling cloud application
  reuses host connections and remote execution. The first-version adapter plan
  covers AWS, Azure, Alibaba Cloud, Tencent Cloud, VMware vCenter / vSphere,
  and ZStack, delivered in batches with real instance discovery, import, and
  execution acceptance. Instance creation, start/stop, deletion, and network
  orchestration follow later. Provider APIs are not implemented; existing cloud
  servers can already be added manually when SSH requirements are met. See the
  [product scope](./docs/features/remote-host/prd.md).

## Roadmap Principles

Planned workflows, Subagents, MCP, remote APIs, and sandbox capabilities must
not bypass existing Main Runtime, capability scope, permission, cancellation,
timeout, or audit boundaries.
