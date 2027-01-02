# GoodBuddy Agent Guide

## Scope

These instructions apply to the entire repository.

GoodBuddy is a cross-platform Electron desktop assistant for internal
organizational networks. It uses Electron, React, TypeScript, Vite, Vitest, and
SQLite. User-facing copy is primarily Simplified Chinese.

## Product Priorities

GoodBuddy is primarily an internal-network product. Unless the user states
otherwise, assume a trusted organizational environment, not a hostile public,
multi-tenant, or zero-trust deployment.

Use this order when requirements or implementation choices compete:

1. Complete, working product functionality.
2. Measured performance and responsiveness.
3. Clear, low-friction user experience.
4. Simple, conventional, maintainable implementation.
5. Security controls only for a concrete risk in the actual deployment model.

Functionality and performance are the primary acceptance criteria. Do not
disable, delay, restrict, or complicate a working product path for speculative
security hardening. Preserve the existing Electron, credential, user-data, and
release-signing boundaries, but do not expand them without a concrete current
risk or an explicit user requirement.

## Design Simplicity

Follow KISS and YAGNI. Use the smallest conventional design that completes the
real user workflow. NO over-engineering or over-design.

- A demonstrated failure authorizes only the smallest proportional fix, not a
  general recovery, compatibility, or security framework.
- Prefer deleting bounded staging and retrying, idempotent operations, and
  reconciliation from one authoritative source of truth. Do not persist copies
  of state that can be derived or safely retried.
- Do not add durable snapshots, journals, versioned internal receipts, rollback
  engines, compatibility readers, multi-phase state machines, protocol phases,
  cryptographic identities, trust tiers, consent ceremonies, or quotas when
  cleanup, retry, or reconciliation is safe.
- Before introducing any of that machinery, stop before coding. Explain the
  reproducible current failure, why the simple alternative is insufficient,
  and obtain the user's explicit approval for the added complexity. A reviewer
  suggestion, test-only scenario, hypothetical crash, or possible future need
  is not sufficient evidence.
- Performance outranks simplicity only for a measured bottleneck. Security
  complexity requires a concrete threat at an actual trust boundary.
- Ignore hypothetical threats that require a hostile public network,
  untrusted tenants, or zero-trust deployment unless that environment is an
  explicit product requirement. Do not turn such findings into implementation
  work.
- A complete workflow means the normal production path plus demonstrated
  failure cases. It does not require exhaustive recovery from every
  hypothetical interruption point.
- Test Hosts are test environments. Do not turn their workflows into production
  compliance exercises.

When the user asks to implement a feature, deliver the complete usable user
workflow unless the user explicitly requests a prototype, scaffold, staged
landing, or partial implementation. Internal contracts, managers, protocols,
disabled UI, unavailable catalog entries, placeholders, and tests around
injected fakes do not count as completion when the real product path still
cannot be used. If required metadata, dependencies, or integration details are
missing, investigate and resolve them as part of the implementation. Do not
turn missing implementation work into a product "security gate", permanent
unavailable state, or acceptance criterion. If a genuine external blocker
cannot be resolved, stop and ask the user rather than presenting the partial
work as the implemented feature.

## Architecture

- LAN services commonly have only a host IP and port, with no DNS/domain.
  Support and test this path for ShareServer/ONLYOFFICE and remote Hosts,
  including editor loading, plugin CORS, downloads and save callbacks. Browser
  addresses must be client-reachable; Docker names and localhost are not remote
  server addresses. Do not hard-code test Host addresses into product defaults.
- `src/main`: privileged Electron main process, runtimes, persistence, IPC,
  knowledge, automation, and OS integration.
- `src/preload`: the narrow, typed bridge exposed to the renderer.
- `src/shared`: schemas, contracts, presets, and IPC channel definitions shared
  across process boundaries.
- `resources/skills`: bundled skills.
- `build`: packaging scripts and icons.
- `out` and `dist`: generated output. Change source files instead.

Keep these existing Electron security boundaries intact. They do not authorize
additional hardening beyond the actual internal-network threat model:

- Preserve context isolation and sandboxing.
- Never enable renderer Node integration.
- Validate IPC input with shared Zod schemas and verify trusted senders.
- Expose only explicit preload methods. Do not pass raw Electron APIs.
- Keep API keys in the main process and encrypted settings store.

## Runtime Behavior

- Normal requests use the selected Runtime, enabled capabilities, and execution
  account permissions without Ask/Execute or the product `toolApproval` policy.
  Do not restore a product work mode or general tool approval gate.
  Implementation and validation status belongs
  in `docs/features/unified-execution/progress.md`.
- Respect explicit user instructions such as explanation-only requests. Keep
  dedicated internal text tasks tool-free. Do not add T2/T3 trust tiers,
  separate consent checklists, per-tool approvals, or a replacement work mode.
- Preserve cancellation, timeout, bounded-output, and shutdown behavior.
- When fixing Runtime behavior or limits, also inspect the remote Runtime path
  through GoodBuddy Agent (`gbagent`). Verify whether local and remote execution
  actually share the affected control logic; do not assume that a desktop fix
  covers the Agent, bridge, launcher, or bundled Runtime. Fix any affected
  remote-specific implementation and validate it under the GoodBuddy Agent
  development validation rules below. If no separate remote fix is needed,
  record which shared implementation covers it or why the remote path is
  unaffected.
- Keep model/provider credentials in Main, but do not otherwise reduce execution
  permissions with extra product policy gates. Keep child-process cleanup
  straightforward and reliable.
- On test Hosts, GoodBuddy may install and start its own test resources and
  create dedicated work directories. Never delete or overwrite unrelated Host
  files.
- A successful image-model configuration check does not prove generation works.
  Only an actual generation request verifies the provider path.
- Do not fetch provider-returned image URLs. Accept and validate bounded inline
  image data, then persist it as an artifact in the main process.

## Data and Compatibility

- Before changing released database schemas or large-data migrations, read
  [`docs/development/database-migrations.md`](./docs/development/database-migrations.md).
  Keep feature-specific storage rules and validation evidence in the owning
  feature documents.

- Preserve released user-owned data, migrations required by released data, and
  supported external contracts. Only break compatibility for released features
  when the task explicitly calls for a migration or breaking change.
- For features not yet formally released, you may change public and persistent
  parameters, IPC contracts, schemas, and UI controls directly. Update the
  implementation, tests, and documentation together. Do not add compatibility
  aliases, migrations, or legacy storage handling solely for unreleased behavior.
- Compatibility does not apply to unshipped, branch-local, or safely disposable
  internal operation records. Replace or discard those records instead of
  adding migrations, legacy readers, versioned receipts, or recovery machinery.
- Do not weaken SQLite transaction, lifecycle, deduplication, or cleanup logic.
- Treat user workspaces and untracked files as user-owned.
- Keep Windows, macOS, Linux x64, and Linux arm64 behavior in mind.
- Do not hard-code machine-specific paths, credentials, or provider endpoints.

## Implementation Conventions

- Read and follow
  [`docs/architecture/performance-principles.md`](./docs/architecture/performance-principles.md)
  before designing, implementing, or reviewing a feature. Treat its performance
  budgets, process boundaries, state ownership, startup rules, and review
  checklist as implementation constraints. Include this reference in parallel
  agent assignments so all agents follow the same rules. For performance or
  hot-path changes, provide the applicable measurements and validation required
  by that document; do not claim improvements without evidence.
- For new feature work, also follow the repository maintenance rules in
  [`docs/development/agent-feature-maintenance.md`](./docs/development/agent-feature-maintenance.md).
- Follow surrounding TypeScript and React patterns.
- Reuse installed libraries and shared contracts before adding dependencies.
- Keep changes focused. Do not add unrelated refactors or documentation.
- Reviewer findings do not expand task scope. Implement a finding only when it
  identifies a reachable current failure, a released compatibility contract,
  or reproducible user-visible harm. Record speculative concerns without
  building machinery around them.
- Validate the real end-to-end path, not only schemas, mocks, injected test
  doubles, or isolated infrastructure. A feature is not complete until its
  normal UI action reaches the production implementation and produces the
  intended result.
- Security work must remain proportional to a concrete risk and must not
  replace missing product functionality. Use established platform and
  repository mechanisms instead of inventing extra gates, ceremonies, or
  disabled states.
- Add or update focused tests for behavioral changes and regressions.
- Read [`docs/quality/recurring-defects.md`](./docs/quality/recurring-defects.md)
  before changing overlays, store lookups, retrieval entry points, cancellation
  behavior, or render-time derived values. It records defect types that have
  already recurred in this repository and the shared mechanism that covers each
  one. When fixing an instance of a listed type, extend that shared mechanism
  instead of patching the one reported case, and add an entry when a new defect
  type recurs.
- After completing any functional change, inspect the affected product,
  architecture, design, feature, setup, and operational documentation and
  update every relevant document to match the implemented behavior. Treat the
  final code and validated runtime behavior as the source of truth: correct
  stale documentation rather than preserving outdated intent. Avoid
  documentation churn only when the change has no documented impact.
- Avoid broad catches that erase HTTP status, cancellation, or provider error
  context.
- Keep UI accessible with labels, keyboard behavior, semantic roles, and visible
  focus states.

## Product Design Documentation

- Organize feature documentation by product feature under
  `docs/features/<feature-name>/`, not by document type.
- Agent Runtime is the user-selected cross-feature exception: use
  `docs/agent-runtime/README.md` for the unified onboarding standard, with shared
  contracts/designs and provider-specific documents in its subdirectories. Follow
  `docs/agent-runtime/AGENTS.md`; keep general storage, Host deployment, and workbar
  UI rules with their existing owners and link to them.
- Treat each feature directory's `README.md` as its documentation entry point.
- Follow `docs/features/AGENTS.md` for required document responsibilities,
  naming, traceability, progress evidence, and migration rules.
- Keep cross-feature architecture, quality protocols, development procedures,
  and product-wide roadmaps outside feature directories only when they cannot
  be owned by one feature.
- Maintain one authoritative definition for each requirement, state rule, UI
  behavior, technical contract, and implementation fact. Link to it instead of
  duplicating it across documents.
- Update the affected feature documents after functional changes. The
  implemented and validated production behavior is the final source of truth.

## UI Consistency

- Treat `UI-DESIGN.md` as the canonical UI design system. Read and follow it
  before changing renderer layout, shared controls, interaction feedback,
  themes, responsive behavior, or accessibility semantics.
- Reuse the shared `PageTabs` and `SegmentedControl` primitives instead of
  creating page-specific tab or toggle styles. A semantic tab set may use the
  shared segmented visual variant, but it must retain `tablist`, `tab`,
  `tabpanel`, `aria-selected`, roving focus, and arrow-key behavior.
- Use the shared sliding Switch pattern for persistent binary states and expose
  `role="switch"` even when it is implemented with a checkbox input. Keep
  Checkbox visuals and semantics for multi-select, assignment, and explicit
  confirmation. Do not create page-specific Switch styling.
- Use the bundled `Inter Variable` and `Noto Sans SC Variable` UI fonts through
  the shared typography tokens. Do not add remote font requests or page-local
  font stacks. Keep redistributed font licenses in packaged resources and
  retain system fallbacks for startup and unsupported glyphs.
- Route transient success and informational feedback, plus asynchronous errors
  that are not tied to one field, through the application notification
  viewport. Do not render page-local copies of the same notification pattern.
- Keep inline feedback only when it must remain attached to its context, such
  as field validation, destructive confirmation, operation progress, a
  blocking page state, or an error with an immediate local recovery action.
- Do not show the same event both inline and as an application notification.
  Preserve user input and actionable error context when an operation fails.

## Commit Messages and Release Notes

Release notes are derived in part from commit history, so commits for
user-visible changes must record product intent rather than only the
implementation mechanism.

- Classify the commit by the user-visible behavior. Use `feat` only for a
  capability users did not previously have. Use `fix` when restoring intended
  behavior, removing inconsistency, or making two existing entry points reflect
  the same underlying setting, even if the implementation adds new
  synchronization logic.
- Keep the subject concise, then add a commit body for non-trivial user-visible
  changes. State the previous user-facing problem, the resulting behavior, and
  the affected surface or workflow. Include permissions, migration,
  compatibility, cost, data, preview-status, or other usage caveats when
  relevant.
- Describe the user outcome precisely. Do not promote an internal refactor,
  synchronization mechanism, schema change, or newly added implementation code
  to a product feature unless it creates a genuinely new user capability.
- When a change is release-note worthy, include a short `Release note:` line in
  the commit body written in user-facing language. Prefer a concrete usage
  scenario and benefit over technical implementation terminology.
- Treat commit messages as evidence, not as the sole source of truth. Before
  drafting release notes, verify the diff and resulting behavior, correct any
  inaccurate `feat` or `fix` classification, and include actionable usage
  notes where the change affects defaults, synchronized settings, permissions,
  resource usage, compatibility, or user data.

Example:

```text
fix: unify project settings across channel entry points

The top-left project settings and the project settings shown under messaging
channels could present or save inconsistent values. They now edit the same
project configuration for the project name, description, Runtime, and work
mode.

Release note: 修复左上角项目设置与消息通道项目设置不一致的问题；现在从任一入口修改后，另一处会同步显示相同配置。
```

## Releases

Detailed release operations are governed by
[`docs/development/release-runbook.md`](./docs/development/release-runbook.md).
Read that runbook only when preparing, publishing, recovering, or verifying a
desktop or GoodBuddy Agent release. It is an operator and CI procedure, not an
authorization to add product persistence or recovery machinery.

Repository-wide release invariants:

- Write each release-note feature item as two or three clear sentences that
  identify the user situation, the available action, and the resulting
  behavior or important boundary. Do not impose an arbitrary per-item
  character limit; use the detail needed to make the user scenario clear.
- For a Desktop release candidate, update `package.json` and both root
  `package-lock.json` version fields in the candidate commit. Verify the
  bilingual release notes and push that exact commit to `main` on both remotes.
- Before approving the exact release commit and bilingual release notes,
  inspect the English `FEATURES.md` and Simplified Chinese
  `FEATURES.zh-CN.md` against the verified changes since the previous stable
  release. Keep both versions aligned, and update their provided capabilities,
  roadmap status, current versions, limitations, and remaining release
  acceptance work as needed. Include any required update in the release
  candidate; if no change is needed, explicitly confirm that both feature lists
  were reviewed and remain accurate.
- Never create or push a release tag before the user approves the exact release
  commit and bilingual release notes. For a Desktop release candidate, use a
  new annotated `v<version>` tag after main-branch CI source validation and
  the production bundle pass.
- Before preparing a Desktop release, ask the user these two questions for that
  release, even if an earlier release used the same choice:
  1. Is this a release candidate (`RC`) or a stable release?
  2. Should this release also receive the experimental LoongArch preview build?
  Treat `x.y.z-rc.N` as RC and `x.y.z` as stable when checking the final tag.
  RC preparation follows the candidate process; stable preparation summarizes
  all user-visible changes from the latest stable tag through the exact
  release commit into the cumulative bilingual notes draft.
- Never move, delete, recreate, or reuse a release tag.
- Keep desktop and Agent release paths, tags, artifacts, and Latest status
  separate.
- GitHub Actions is the release build and cross-platform packaging authority.
  During release preparation, run local tests, type checks, and lint, but do
  not run `npm run build`, `npm run build:bundle`, local packaging, or
  packaged-app probes. Push the approved candidate commit first and require its
  main-branch CI validation and production build to pass before tagging it,
  unless the user explicitly requests an additional local build.
- LoongArch is a separate experimental preview. Build or publish it only when
  the user explicitly requests it for that release.
- Never commit or publish credentials. Production publication uses the existing
  protected environments and short-lived credentials described in the runbook.

## Validation

### Local Temporary Files

- Put all agent-created local temporary files under the repository-root `temp/`
  directory (`D:\my_git\goodbuddy\temp` in this checkout), in a task-specific
  subdirectory. This includes database copies, scratch scripts, test fixtures,
  logs, screenshots, and temporary build or validation artifacts. Do not put
  them in Windows Temp or `AppData/Local/Temp/opencode`.
- Resolve this directory from the checkout root rather than hard-coding a
  machine path in scripts. Point test-tool temporary directory options and
  child-process `TEMP`, `TMP`, or `TMPDIR` here when needed. Leave production
  application data paths unchanged.
- `temp/` is Git-ignored and disposable. Never store original user data,
  required backups, or the only copy of a deliverable there. Keep reusable
  validation scripts in `scripts/` or `tests/` and concise results in the
  owning feature documentation.
- Clean task temporary files after validation, including database copies and
  their WAL/SHM files, on success and failure. Close owned processes and
  database connections first. Reuse a baseline copy where possible instead
  of retaining a full database for each test case. If cleanup is blocked,
  report the remaining path; do not silently accumulate copies.
- Apply these rules to parallel agents as well. Remote Host temporary files
  continue to follow the dedicated remote-testing directory rules below.

Run validators after source changes when function/fix done, not on every source change:

```text
npm test -- <related test files>
npm run typecheck
npm run lint
```

Run only the tests related to the change, not the full suite: the tests of the
changed modules and of the code that uses them. Run a real-Electron test
(`tests/*.electron.test.ts`) only when it exercises the changed UI, window,
overlay, or Main/Preload path; a renderer change alone does not require
`npm run test:electron`. Widen the selection when shared code changes, and
report which tests ran. The full `npm test` runs in CI on every push to `main`
and locally before a release candidate, or when the user asks for it. See
[BUILD.md](./BUILD.md) for the project split and how to select tests.

Run `npm run build` for production build changes during development, but not
solely as a release-preparation step; release candidates use the main-branch CI
production build before tagging. Use `npm run portable` only when a current
Windows portable package is requested. The user has granted standing
authorization in this repository for bounded real text-model calls needed to
validate changed product paths; do not ask again for each such call. Keep each
validation call minimal, disable tools and attachments where possible, and
report the exact call count. This standing authorization does not cover bulk,
high-cost, destructive, publishing, messaging, purchasing, or other
consequential external actions.

### GoodBuddy Agent development validation

Every source change that can alter the deployed GoodBuddy Agent or the
desktop-to-Agent production path must be validated on the shared Linux x64 test
Host while the change is being developed. This includes Agent daemon and
protocol changes, packaging and installation, attach/update behavior, Runtime
launch and process ownership, workspaces, model bridges, and lifecycle or
recovery behavior. Unit tests, mocks, fixtures, CI, and waiting for release
validation are not substitutes for this development-time check.

- Reach the shared Host at `192.168.0.23` on the LAN when available, otherwise
  use `10.7.0.23` over VPN. These are two routes to the same physical machine,
  not two independent test targets or architecture results.
- Exercise the current source or package under development, not only the
  previously published Agent. Run the affected production path as soon as it is
  runnable and repeat the relevant scenario after the final change.
- Select the real-Host scenario from the changed surface: attach/bootstrap or
  update for installation changes; unified tool execution and a bounded real
  model request for Runtime or model-bridge changes; and the applicable disconnect, restart,
  cancellation, or reconnection sequence for lifecycle and recovery changes.
- Use the existing pinned Host identity and GoodBuddy credential storage. Never
  add credentials to source, documentation, commands, logs, or test output, and
  never hard-code these test addresses into product behavior or defaults.
- Keep all artifacts in GoodBuddy-owned test directories. Before stopping or
  changing a remote process, verify that it belongs to the test run; never
  modify unrelated Host files or processes.
- During remote testing, prefer dedicated test directories under `/root/tmp`
  for temporary files. Avoid creating files under `/tmp` where possible, since
  it may be memory-backed and consume additional RAM. Set `TMPDIR` to the
  dedicated test directory when needed so test tools use it as well.
- If neither route is reachable, report the real-Host validation as blocked and
  do not present the Agent work as complete or defer its first real validation
  to release time.

The detailed scenario rules are documented in
[`docs/features/remote-host/technical-design.md`](./docs/features/remote-host/technical-design.md).

### Client and ShareServer joint development

For work that needs GoodBuddy and a running ShareServer together, develop and
run the server side directly in `~/my_git/goodbuddy-shareserver` on the shared
Host above, and run the GoodBuddy client locally against the Host's IP address.

- Connection settings are in the Git-ignored `.env.dev.remote-host` at this
  repository's root (`DEV_REMOTE_*`: LAN and VPN addresses, user, password,
  ShareServer directory, temporary directory). Try the LAN address first, then
  VPN. If the file is missing, ask the user for it.
- Supply the password through `SSH_ASKPASS`; never print it or put it on a
  command line.
- On Windows, run `scripts/mount-remote-dev.ps1` to mount the remote workspace at
  `../remote-dev-dir` (needs WinFsp and rclone), and edit its files there. Rerun
  the script after a disconnect; `-Unmount` removes the mount.
- Run git, repository-wide searches, npm, tests, builds, and Docker on the Host
  over SSH, not through the mount. The mount shows everything on the Host,
  including live data and secrets, so never delete or move directories in bulk
  there.
- Use `../remote-dev-dir` as the only ShareServer workspace on Windows. Do not
  create a second local clone. Before editing, check the remote `git status` over
  SSH and the local GoodBuddy status. If disconnected, remount before writing.
- The Host also runs the live `goodbuddy-shareserver` Compose project. Use a
  separate port, data directory, and disposable database for development, and
  update the live deployment only when the user asks.

Before committing or pushing, inspect `git status`, `git diff`, and
`git diff --cached`. Do not commit secrets, local databases, logs, generated
credentials, or private user artifacts.

Do not create a new branch unless it is necessary; work and commit on `main` by
default. When a branch is unavoidable, for example to isolate work from another
task's uncommitted changes, delete it and its worktree once it is merged.

Before a push that updates the `github` remote, ask whether the user wants a
release tag unless they already specified that choice. A branch-only push does
not require a version bump or tag.

This repository has two synchronized remotes, `origin` and `github`. Unless the
user explicitly names a remote, every requested push must update the current
branch on both remotes. When the user requests a release tag, push the new tag
to every remote receiving the branch update. Verify all updated branch refs and
any applicable tag refs after pushing.
