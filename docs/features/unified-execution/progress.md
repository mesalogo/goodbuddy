# 进度与证据

## 2026-12-28 OpenCode output-limit continuation

Two Desktop tasks failed with `Tool execution aborted` after the model reached
the 32,000-token output limit while writing `write` arguments. OpenCode ends such
a turn normally; its ACP adapter also reports `end_turn`, so the managed SSH path
recorded the same truncation as a completed task. Both paths now continue in the
original Session at most twice, then fail with a specific message. The rules are
in [Runtime interactions](../../agent-runtime/contracts/interactions.md#opencode-输出达到上限).

- `src/agent-daemon/opencode-output-limit.test.ts` runs the bundled OpenCode
  `1.19.3` on Windows x64 with a scripted Anthropic stream: one and two
  truncations recover, three stop with the specific error, on both the Desktop
  Runtime and the Agent prompt owner with the production plugin. The scripted
  Chat Completions stream did not reproduce the failure, because OpenCode
  recovered from it by itself.
- Shared Linux x64 Host over VPN: `scripts/remote-recovery-host-probe.ts
  --output-limit` with current-source Agent daemon, model bridge helper and
  Desktop protocol driver plus the installed OpenCode `1.19.3`: **12 of 12**
  consecutive runs passed. Each run covered recovery, exhaustion and a follow-up
  in the same conversation with three Desktop prompt starts. External model
  calls: **0**. Earlier launches with an empty `HOME` timed out during OpenCode
  startup, as did the existing `--tool-failure` mode on its first launch.
- Not covered: a real provider reaching its limit, an installed Agent package and
  installed Desktop UI acceptance.

## 2026-12-08 Remote Agent: faster remote sessions with less internal state

Following the limit removal below, an efficiency and KISS pass removed per-turn
RPCs, stored state that can be derived, and checks that duplicated other
checks. The rules are in the
[remote Host design](../remote-host/technical-design.md), the
[direct-model design](../../agent-runtime/providers/direct-model/technical-design.md)
and [process reuse](../../agent-runtime/design/process-reuse.md).

- Agent protocol: requests other than `controller/resume`,
  `runtime/resumeAcpChannel` and `runtime/replayAcpChannel` are dispatched
  concurrently, and transcript reads, ACKs and question answers no longer wait
  behind the global control queue. A fast request behind a slow one went from
  503 ms to 3 ms.
- Transcript delivery: `runtime/pagePromptTranscript` long-polls (`waitMs` up
  to 10 s; the Desktop uses 10 s, 1 s while a question is pending, 0 during
  catch-up) and carries the previous page's ACK. Mean event delivery went from
  241 ms to 0.2 ms, idle polling from about one request per second to one per
  10 s, and a warm prompt start from 3 RPCs to 2. The semantic store caches
  statements and uses WAL with `synchronous=NORMAL`; append went from 2.8 ms to
  0.07 ms. Boundary: an OS crash or power loss can drop the newest events,
  including a terminal event the Desktop already read.
- Compatibility: the `runtime/acp` capability version is now 7. The Desktop
  asks users of released Agents to update before remote OpenCode prompts; the
  attach protocol stays 2.x.
- The Agent model gateway streams the provider response instead of buffering
  it. With a fake provider sending 20 chunks 50 ms apart, the first byte went
  from 1070 ms to 59 ms. A call is recorded as completed only after the whole
  body is read; a failure mid-body is recorded as outcome unknown, and the
  Runtime is stopped and reconciled so the task reports the model failure.
- Shared OpenCode process: by user decision it stays running while any binding
  keeps its ACP channel connected or a prompt is running. On the Host a cold
  turn took about 2.0 s, a warm turn about 0.08 s, and each OpenCode process
  used about 178 MiB.
- Direct tools: the release RPC is sent only when a result references output
  (1 RPC per call instead of 2; about 87 ms to 45 ms per call locally).
  Attachments are imported through `workspace/manage` in 256 KiB chunks
  (10 MB: 428 RPCs and 19.5 s became 43 RPCs and 3.3 s). The tool provider is
  cached per workspace root; its shared output directory is empty between
  calls and removed at shutdown.
- Installation and attach: removed the HMAC installation challenge. Attach
  relies on the same-UID peer check, the 0700 private socket directory and the
  per-installation socket path. The retirement check runs every 5 s instead of
  every 250 ms. The launch scan no longer re-hashes installed payloads (809 ms
  to 35 ms), and install hashes once (897 ms to about 570 ms). Boundary: a
  same-size local change to an installed payload is no longer detected at
  launch.
- Controller identity: `controller/resume` checks the daemon boot ID and
  generation in memory. `controllers.json` and the 25 ms ACP cursor file
  writes are gone; the Desktop controller state keeps only controller and
  connection identity and drops older fields on read. The Agent event journal
  drops its retired ACP channel tables on open (internal records, not user
  data). Desktop recovery keeps one entry per task, and unused event append
  methods were deleted.
- Fixed: image attachments of about 4 MB or more failed with
  `RangeError: Maximum call stack size exceeded` in the base64 check
  (reproduced in Node 24 and Electron), although the attachment limit allows
  12 MB. The check is now linear; a 6 MB image test passes.

Validation:

- New and updated regressions cover concurrent dispatch, long-poll and
  piggybacked ACK, gateway streaming and mid-body failure, chunked attachment
  import, the controller resume rules and the 6 MB image.
- `npm run typecheck` and `npm run lint` passed.
- `npm run test:fast`: 583 files and 7182 tests passed, 5 files failed. All
  five start Electron; four abort with "Running as root without --no-sandbox"
  and one finds no X display on this machine.
- Shared Host, current source built into a test Agent with the installed
  Agent's Node and the real OpenCode Runtime: `--daemon-restart`,
  `--channel-budget`, `--reopen-channel`, `--catch-up`, `--live-channel-budget`,
  `--start-response-loss`, `--prepare-loss`, `--closed-channel`,
  `--tool-failure`, `--provider-failure`, `--runtime-crash`, `--retirement`,
  `--direct-retirement`, `--direct-disconnect` and `--direct-shutdown` passed.
  The direct-tool checks covered `process_execute`, 300 KB output,
  `apply_patch`, a missing-file error and a 10 MB attachment whose SHA-256
  matched (3.0 s). The retirement probes now wait for the reported draining
  state, and `--direct-retirement` checks the shared output directory after
  shutdown instead of before it.
- `--real-stream`: 1 real model request (`claude-haiku-5-5`, Anthropic
  protocol) through the Agent gateway and real OpenCode. The Desktop received
  the first text at 5178 ms, before the provider stream ended at 5568 ms. The
  provider key stayed in the probe's relay; the Agent and Runtime did not
  inherit it.
- `--live-disconnect` and `--gateway-reset` fail with the same assertions on
  unchanged upstream `c73f1097`; they are not caused by this change.
- Not validated: Agent package attach, install and update over SSH. Only
  Host-local probes ran.
## 2026-12-07 Remote Agent: remove limits and checks that ended working sessions

Following the robustness fixes below, a KISS review removed defensive code that
could fail a normal long session or that duplicated a check made elsewhere. The
remaining rules are in the
[remote Host design](../remote-host/technical-design.md).

- Removed limits that ended working sessions: the Agent's lifetime cap of 4096
  opened bindings, the 1000-operations-per-binding cap, the per-channel,
  per-Desktop and frame-count journal quotas, the 10,000-events-per-prompt cap,
  and the 16 MiB total transcript cap. A prompt now limits only unacknowledged
  transcript bytes (64 MiB); the 512 MiB daemon journal bound makes output wait
  instead of failing.
- Desktop: a refused `controller/resume` continues as a new controller instead
  of a terminal error, and a daemon that reports `starting` is retried. Removed
  the 8-conversation semaphore, request and queue count caps (byte bounds stay),
  the clock-skew acceptance deadline check, duplicate schema parses and identity
  re-checks, and the binding-store transition table and field-equality checks.
  The binding store still rejects changing the active prompt operation while a
  prompt runs and changing the ACP session outside the atomic claim.
- Remaining boundary: while the Desktop is detached, a Runtime that stalls at
  the daemon journal bound can make a later resume wait until its deadline.

Validation:

- New regressions: 1005 prompts on one binding, 4097 bindings over a daemon
  lifetime, unacknowledged journal frames, and unacknowledged transcript bytes.
- `npm run typecheck` and `npm run lint` passed.
- `npm run test:fast`: 583 files and 7169 tests passed, 5 files failed. All five
  start Electron, which aborts with "Running as root without --no-sandbox" on
  this machine.
- Shared Host (this machine), current source built into a test Agent with the
  installed Agent's Node and the real OpenCode Runtime, no external model calls:
  `--daemon-restart`, `--channel-budget` (12,300 requests), `--reopen-channel`,
  `--catch-up`, `--live-channel-budget`, `--start-response-loss` and
  `--prepare-loss` passed. `--live-disconnect` failed with the same assertion as
  unchanged upstream `c73f1097`. On a fresh HOME the first OpenCode runs timed
  out at initialize because models.dev is unreachable from the Host; HEAD and
  the current source both passed once that HOME was warm.

## 2026-12-07 Remote Agent connection and cancellation robustness

A review of the recent gbagent robustness commits found four reachable
failures. The rules are in the
[remote Host design](../remote-host/technical-design.md); this entry records
the fixes and their evidence.

- After an Agent daemon restart, a cached managed Runtime kept its connection
  lease, and `reconnect()` failed with "boot changed before controller resume"
  until the Desktop restarted. The first acquisition after the restart also
  failed while another lease was held. The pooled connection entry now
  handshakes as a new controller on the same lease instead of failing.
- Every request and transcript page used one channel from a 4096-per-connection
  lifetime budget. An active session exhausted it in minutes, and the forced
  reconnect also cut in-flight direct tools. The lifetime cap is removed; only
  the active-channel cap and a FIFO window of 4096 recently closed IDs remain.
  A closed protocol client now also disposes its attach transport.
- Post-attach `agent/status`, `agent/capabilities` and `controller/resume`
  had no abort signal, so a stalled daemon could hold the shared connect promise
  forever. They now use the attach timeout.
- Stop while the Agent was unreachable saved the binding as `outcome-unknown`.
  Recovery then rejected it, the task showed failed while the Agent task kept
  running, and a new message could start a second concurrent task. The binding
  now stays `prompt-running`; Main records the Stop in memory and the next
  recovery attach sends operation cancellation. Stop during recovery backoff is
  recorded the same way.

Kept by product decision: Agent model gateway retries of `ECONNRESET` before
response headers, which can reach the provider up to three times for one call.

Validation:

- New regressions fail on the previous source and pass now: four connection
  manager cases (retained lease reconnect after restart, first acquire while a
  lease is retained, attach transport disposal, readiness timeout), the Runtime
  cancel-while-unreachable case, and the IPC Stop-to-recovery cancellation.
  Channel-state and protocol-client tests now open and close three times the
  ID window on one connection.
- `npm run typecheck` and `npm run lint` passed.
- `npm run test:fast`: 576 files passed, 11 failed. Every failure is outside
  the changed code: Electron utility-process suites abort because this Linux
  machine runs as root without a sandbox, and `App.test.tsx` renderer cases
  do not import any changed module. `ipc.test.ts` passed in full when rerun
  alone. All remote-agent, Agent daemon and ACP Runtime suites passed.
- Shared Linux x64 Host (this development machine is `192.168.0.23` /
  `10.7.0.23`), current source bundled into `/root/tmp` with the installed
  Agent's Node/koffi and the installed OpenCode Runtime registry; the running
  user daemon was not touched and test directories were removed afterwards:
  - `--daemon-restart` passed: the retained lease reconnected to the new boot
    and ran a fresh command (2 attaches).
  - `--channel-budget` passed: 12,300 sequential status requests on one
    connection without a reconnect, then the existing relay-outage recovery.
  - `--live-channel-budget` passed: 12,300 requests while a real OpenCode prompt
    stayed active, 1 attach, 1 prompt start, readiness before terminal.
  - `--catch-up`, `--start-response-loss` and `--reopen-channel` passed, each
    with exactly one prompt start per turn.
  - `--live-disconnect` fails ("Catch-up must finish while the real Runtime
    remains active", ready 0). It fails identically on upstream `c73f1097`
    without this change (2 runs each), so it is pre-existing and still open.
  - External model calls: **0**. Right after a Host reboot, OpenCode
    `initialize` stalled for over 30 s in several runs while `models.dev` was
    unreachable; later runs started normally.
  The probe's `--daemon-restart`, `--channel-budget` and `--live-channel-budget`
  assertions were updated to the new behavior. Installed Desktop UI and a
  physical network outage were not tested.

## 2026-11-22 Local OpenCode dynamic MCP tools

The embedded OpenCode adapter previously allowed only the initial tool names
after denying temporary MCP namespaces. OpenCode 1.19.3 received the changed
catalog, but newly loaded tools were filtered from the next model request.
The per-tool-name allowlist is removed: the adapter no longer calls
`getAvailableToolNames` or enumerates custom tools. Both the built-in and the
custom registration of the current request are allowed only as
`<registration>_*`, while the deny rules for other registrations remain.

A second reproduction removed the fixture's delay: the next model step could
overtake notification processing. The gateway now reads the dynamic catalog
after an OpenCode custom-tool call and marks changed results in MCP `_meta`.
The embedded plugin waits for OpenCode's existing `mcp.tools.changed` event
(emitted after its cache update), without reconnecting or replaying the tool.
See [technical design](./technical-design.md#local-opencode-dynamic-mcp-catalogs).

Validation on Windows with the real OpenCode 1.19.3 binary:

- `tests/opencode-dynamic-tools-runtime.test.ts`: two cases passed, with an
  immediate notification and with the result arriving without a notification.
  Each uses one prompt and three model rounds: load, call the newly exposed
  query tool, finish. Both assert the wire catalogs and actual tool execution;
  neither inserts a sleep to let catalog refresh settle.
- `opencode-runtime.test.ts` retains the foreign-registration deny rule and
  checks that only the active registration receives a wildcard allow.
- Four plugin tests cover event ordering, parallel registration isolation,
  long-running tools, timeout and session-end cleanup.
- After removing the allowlist: full suite 620 files / 7113 tests passed,
  21 files / 93 tests skipped, including the real OpenCode 1.19.3 dynamic-tools
  cases above.
- `npm run typecheck` and `npm run lint` passed.

The two fixture cases above use a real Runtime binary and GoodBuddy gateway, with
CRM protocol responses and model decisions from local fixtures.

Live acceptance (2026-11-22, Windows): `tests/opencode-dynamic-tools-live.test.ts`
ran the real OpenCode 1.19.3 binary and GoodBuddy gateway against the real CRM
MCP server and a real model (`claude-sonnet-5-5`, Anthropic Messages protocol
through the configured BigToken endpoint). In one prompt the model called
`crmtools_load_tools` for the customer-tag group, then called the newly exposed
`crmtools_list_customer_tags`; both calls completed and the model reported the
four returned tags. The test passed twice on the final code. The prompt forbids
create/update/delete tools and the assertion requires every dynamic call to be
a read-style tool; no CRM business record was changed. The test skips unless
`GOODBUDDY_LIVE_CRM_TOKEN`, `GOODBUDDY_LIVE_MODEL_API_KEY` and
`GOODBUDDY_LIVE_MODEL_BASE_URL` are set, and never logs them.

Not established: a control run of the pre-fix adapter against the live stack.
An attempt to revert the whole adapter file failed in about one second, which
points at the revert rather than at dynamic loading, so it proves nothing about
the old behaviour. The earlier fixture reproduction remains the evidence for
the original defect. This is a test harness run, not the installed desktop app.
Continue remains outside this fix.

The remote Agent uses `AcpRemoteRuntime` and its own OpenCode profile, not this
embedded adapter or its `gbc-*` rules. Its profile allows tools, and the generic
remote custom-MCP forwarding gap remains separately documented. No Agent
package or remote-host implementation was changed or validated by this fix.

## 2026-11-20 Agent model connection resets

`scripts/remote-recovery-host-probe.ts --gateway-reset` ran the candidate's
production Agent daemon, model gateway and SQLite ledger with actual OpenCode
`1.19.3` and Node `24.19.0` on the shared Linux x64 Host over VPN. It used
the installed model-bridge helper with isolated state, not an installed
`0.15.16` package. The responder read the **complete HTTP POST** before
resetting its TCP socket. Real Node fetch reported `ECONNRESET` both before
headers and after a partial response body.

| Case | What reached the test responder | Result |
| --- | --- | --- |
| Reset before headers every time | 3 identical POSTs for one model call | Dispatch failed with `ECONNRESET`; one unknown ledger entry. |
| Reset after headers and partial body | 1 POST | Response-body failure, not resent; one unknown ledger entry. |
| First dispatch reset, then recovery | 2 identical POSTs for the first call; 1 post-tool model round | OpenCode read the fixture, its marker reached the next model round, and the final reply reached the conversation. Both ledger entries were acknowledged. |

Three explicit prompts started in each passing run. The first passing run used
**one real external text request, HTTP 200**, in the final round; a desktop
relay sent only a synthetic marker, never Host history, paths or credentials
from the Host. The fault responses and tool instruction were controlled; no
paid request was intentionally duplicated. Two initial launches closed before
the first provider POST and made no external request; their startup cause was
not established. The final harness repeated all three cases with a controlled
last reply, **zero** additional provider requests, and the same counts.

The paid run inherited the local development TLS override. The retained relay
uses normal HTTPS verification; a separate certificate-verified handshake to
the configured provider passed without HTTP or credentials. Test-owned Host
processes and scratch files were checked and cleaned, and the installed
Agent registry was unchanged. This is not installer, macOS or arm64 acceptance.

## 2026-11-17 Release count limits Host validation

The user authorized a bounded current-source probe on the shared Linux x64
Host through VPN only. `scripts/release-counts-host-probe.ts` exercised the
production shared Continue adapter with pinned Continue `1.5.47` and Node
`24.19.0`, using 201 configured rules and 201 prompts. Static configuration
inspection accepted 101 MCP entries; this does not mean 101 live connections
were opened. The static native prompt inventory still returns its existing
200-row display window.

The actual `AgentImageToolMcp` HTTP endpoint accepted nine source-image IDs
and reached its controlled downstream responder, which deliberately stopped
before image generation. A real text model then selected `save_image` through
Continue and saved one 68-byte fixture PNG on the Host. The probe compared
the saved bytes with the fixture and received the expected final answer.
Exactly **two provider requests returned HTTP 200**, with **one image-save
call and zero image-provider requests**. Provider credentials stayed in the
desktop relay; only synthetic requests/responses crossed SSH.

Setup initially used string rules that the static inventory does not display;
the fixture was corrected to the native named-rule shape. An obsolete
Electron-bootstrap launch recipe then failed before inference with an unknown
`--port` option. The final probe uses the same Node entry/arguments and detached
process-group behavior as `continue-acp-helper`. All setup failures made zero
provider calls. No installed Agent, Runtime package, user workspace or network
configuration was replaced.

The reusable probe takes Host, Node executable, remote bundle, Continue entry
and local provider-env path as explicit arguments. Bundle its current source
with Node-targeted esbuild (Zod CJS aliases, `electron` and `*.node` external),
copy only the bundle into a dedicated Host `/root/tmp` directory, and run the
desktop relay with `TMPDIR` set to that owned remote directory. It has a
four-request ceiling and no automatic paid retry. Do not log credentials or
provider bodies. Final cleanup verified zero owned probe processes and removed
the owned Host directory.

This is source/Runtime/HTTP-MCP validation, not full Agent daemon task recovery,
installed Desktop UI, actual image generation, or non-Linux acceptance.

## 2026-11-11 Provider failures retain their cause and bounded pre-connect retries

Read-only inspection of the shared Linux Host found a task started at 15:57:11
and marked `outcome-unknown` at 16:28:14 (UTC+8). Its first 95 model calls were
delivered; call 96 failed after about 63 seconds with `outcome-unknown` and no
delivery ACK. The deployed Agent maps that gateway error to `identity-conflict`
cleanup and replaces it with `Runtime stopped before the prompt reached a
terminal state`. There was no daemon restart or recorded connection close at
that time. Another stored task completed after roughly 57 minutes with 72
delivered calls. This is not evidence of a 30-minute task deadline. The original
provider transport cause was not retained, so its exact failure remains unknown.

Changes:

- Agent gateway retries only explicit failures to establish the provider
  connection (`ECONNREFUSED`, `ENOTFOUND`, `EAI_AGAIN`, `UND_ERR_CONNECT_TIMEOUT`),
  at 250 ms and 1 second, at most three attempts total. Attempts share the
  existing call identity, cancellation signal and configured total timeout.
- A reset, socket failure, headers/body timeout or incomplete response is not
  replayed. Final errors retain an in-memory cause and expose only the failure
  phase and allowlisted transport code, without provider URLs, keys or content.
- Uncertain model calls still interrupt the affected task and preserve its
  progress. Cleanup now uses `model-request-failed` and persists the gateway
  error instead of a generic Runtime stop or identity conflict. This does not
  claim that an uncertain provider call can continue automatically.
- Existing Agent diagnostics now record `runtime.model.failed` with the phase
  and safe error code. No new state machine, RPC or database schema was added.
  Local Runtime and desktop direct-model execution do not use this Agent gateway;
  their retry behavior is unchanged.

Validation:

- Four focused assertions failed against the prior implementation: refused
  connection retry, dispatch/body error details, and preserved task terminal.
- Five related suites: **140 passed, 10 skipped**. Coverage includes retry
  exhaustion, cancellation and configured timeout during backoff, no replay
  after uncertain writes/body failures, diagnostic redaction, and a virtual
  31-minute request with no configured deadline that remains cancellable.
- Current-source `scripts/remote-recovery-host-probe.ts --provider-failure` on
  the shared Linux Host used actual OpenCode. A local provider accepted the HTTP
  request and closed the socket without a response: **one uncertain dispatch**,
  specific model error delivered to Desktop, and the same conversation's next
  explicit message completed. **Two messages, two task starts**; external model
  requests in this fault test: **0**.
- Default real-provider validation: **two gpt-6-astra / Responses requests, both
  HTTP 200**. Actual OpenCode completed a task after relay interruption/progress
  synchronization and then a follow-up message. **Two task starts, one progress
  attach**; the original task was not replayed. Provider credentials were
  decrypted only in the isolated desktop process and added by its local proxy.
- `npm run typecheck`, changed-file ESLint and `git diff --check` passed.

Host launch setup initially failed because the isolated bundle lacked dependencies
and the expected Node layout; those attempts never reached the provider and are
not counted as passing fault tests. Test-owned resources and the isolated
credential profile were cleaned. No installed Agent or desktop was replaced.
Full-repository tests and installed-app UI acceptance were not run in this round.

Re-run the focused suites with:

```text
npx vitest run src/agent-daemon/agent-model-gateway.test.ts src/agent-daemon/runtime-acp-backend.test.ts src/agent-daemon/diagnostic-log.test.ts src/agent-daemon/model-bridge.test.ts src/agent-daemon/direct-linux-stdio-process-owner.test.ts
```

## 2026-11-09 Agent-owned execution without unused ACP binary registration

Reproduced `Remote Runtime binary channel could not be registered` on the shared
Linux x64 Host with actual OpenCode: finish a turn, dispose the Desktop Runtime
while retaining its ready binding and shared Host connection, then recreate the
Runtime and send the next turn. The legacy binary-registration path rejects the
retired channel identity. Explicit `releaseConversation` instead closes the saved
binding and did not reproduce the problem; the probe now exercises Runtime
eviction rather than conflating these two lifetimes.

Managed Agent-owned execution now opens only the existing execution binding and
uses task RPCs, without allocating the unused Desktop ACP binary stream or
binary replay cursors. Its disconnect returns to task synchronization. Execution
disposal still closes the binding; progress-reader disposal remains local. Direct
ACP callers retain binary transport, with bounded error-code diagnostics on
registration failure. No Agent RPC/schema/database changes were required; local
Runtime and direct-model tools do not use this changed execution-channel factory.
Authoritative behavior: [remote lifecycle design](../remote-host/technical-design.md#agent-owned-prompt-与-desktop-恢复).

Validation:

- Two new focused tests failed before the production change: unused binary
  registration blocked task execution; disconnect started binary recovery.
- Final four suites: **254 passed**, including the managed production channel
  factory, transcript/ACK, cancellation, next-message and Agent backend tests.
- Current-source Host probe `--reopen-channel`: legacy mode
  (`GB_PROBE_LEGACY_BINARY=1`) reproduced the registration error; fixed mode
  completed **3 turns, 3 task starts, 1 shared connection**, with Runtime eviction
  between turns. `--closed-channel` and `--start-response-loss` each passed with
  **1 task start, 2 connections, 1 progress reader and 1 attach**. Local scripted
  responses were used for these fault comparisons; external requests: **0**.
- Real-provider entry `tests/support/remote-task-progress-provider-live.ts`:
  **2 gpt-6-astra / Responses requests, both HTTP 200**. The task completed after
  disconnect/progress synchronization, and the same conversation's next message
  completed. **2 explicit messages, 2 task starts**; no replay. Test resources,
  isolated Electron profile and credential snapshot were cleaned.
- Full `npm test`: **6,977 passed, 93 skipped, 15 failed** in three files:
  `canvas-wheel.test.mjs` (13, missing `getActiveObjects` in the fixture),
  `inline-help.electron.test.ts` (hover-transfer assertion), and
  `magic-notes-analysis.electron.test.ts` (composer focus timeout). These are
  outside the changed remote modules; full-suite acceptance is not claimed.
- `npm run typecheck`, `npm run lint` and `git diff --check` passed.

The Host probe uses current source, actual Runtime processes and authenticated
relay transport, with controlled disconnects. It does not establish physical
network interruption or installed-app UI acceptance. This reproduces a concrete
registration failure, not proof that every previously reported stuck turn has
the same cause. No installed desktop or user Agent process was replaced.

## 2026-11-08 Real-provider task progress and follow-up

Validated the production recovery code committed in `ff4bbe0e` on the shared
Linux x64 Host with actual OpenCode and the configured default **gpt-6-astra /
OpenAI Responses** provider. Both provider requests returned **HTTP 200**.

- The first task received a real provider response. The probe held delivery of
  that response, disconnected its relay and made the immediate reconnect fail,
  then waited until the old channel was closed. Desktop acquired a new connection
  and queried/read/acknowledged the original task through the task-progress reader.
  Catch-up completed before the task terminal; releasing the response completed
  that same task with the exact `RECOVERY_OK` answer.
- A second, explicit message in the same conversation returned `FOLLOWUP_OK`.
  It replaced the progress reader with an execution channel. Final counts were
  **2 connections, 3 channel objects (including 1 progress reader), 1 attach,
  2 Prompt starts and 2 provider requests**. The two starts correspond to the two
  explicit messages; progress synchronization did not submit another Prompt.
- This is a real-provider/current-source Agent and Runtime test, using the
  existing relay pipe adapter and deliberately held response delivery. It does
  not establish physical-network or installed Electron UI acceptance.

The first validation setup could not decrypt the default profile in a fresh
Electron user-data directory. A fallback configuration made **1 model request
attempt without a recorded HTTP response**, and the test stopped before fault
injection. It is not counted as a successful recovery or provider completion.
The final helper requires the default profile rather than silently substituting
another model. Copying the source profile's encrypted Windows `Local State` into
the isolated Electron directory before startup made the configured credential
readable. No decrypted key was written to disk or sent to the Host; the local
proxy added provider authentication in memory.

Reusable entry: `tests/support/remote-task-progress-provider-live.ts`; the Host
probe's `--real-model` mode now verifies the follow-up as well. The Electron
entry uses `GB_PROBE_HOST`, `GB_PROBE_INSTALLED_AGENT`, `GB_PROBE_RUNTIME_ROOT`,
`GB_PROBE_SETTINGS` and `GB_PROBE_ELECTRON_DATA`; it has a two-request budget and
no automatic paid rerun. Typecheck and lint of both validation scripts passed.
Production source was unchanged in this validation turn.
Confirmed the isolated Electron processes exited and no probe processes or
`real-*` test directories remained on the Host. Removed the local runner outputs,
settings snapshot and isolated Electron profile, including its encrypted Local
State copy. Validation scripts and this evidence remain in the workspace.

## 2026-11-08 Task progress independent of the old ACP channel

Agent-owned task synchronization now uses the existing attach/page/ACK RPCs
without first opening or resuming an ACP execution channel. The protocol reader
retains the recorded epoch only as local metadata and does not register a binary
stream or issue remote channel close on disposal. Its disconnect returns to the
existing task-sync retry. A subsequent new message opens an execution channel.
Agent attach now reads the durable task first; a terminal task does not require
an in-memory execution binding. Live attachment still updates connection ownership
and lifetime for questions/cancellation. No database fields, new RPCs or recovery
state machine were added. Rules: [remote lifecycle design](../remote-host/technical-design.md#agent-owned-prompt-与-desktop-恢复).

Validation:

- Ran two new regression cases against the committed production modules through
  a temporary Vitest source loader. Both failed: old channel refusal blocked
  transcript access; a durable completed task with no memory binding was rejected
  as `not-found`. Both pass with the changed source.
- Four relevant full suites: **250 passed**. They cover task-only reads/ACK/close,
  disconnect without ACP resume or cancellation, terminal reads without a binding,
  two concurrent tasks with cancellation of one while its peer completes,
  lost-start/closed-channel retries and the next message's execution channel.
- Shared Linux x64: current-source Agent and desktop protocol with actual OpenCode
  passed both closed-channel and lost-start-response tests. Each used two connections, one task-progress reader,
  one attach and **one Prompt start**; synchronization reached live state while
  the task remained active. Model responses were local test responses, external
  model calls **0**. The probe uses its existing relay pipe adapter, not installed
  Electron UI or physical network interruption.
  Initial Host attempts failed before the fault scenario because of the selected
  installed helper's dependency/launch layout. The passing runs used a dedicated
  current-source CLI helper with a real Node executable in its expected layout.
  Test daemon/Runtime processes and the dedicated local/remote probe directories
  were cleaned after validation; no user daemon was stopped.
- Full repository run: **6,975 passed, 93 skipped, 2 failed**. Failures were in
  `message-edit-branch.electron.test.ts` (history/focus timeout) and
  `local-knowledge-reference.electron.test.ts` (composer text assertion). Their
  output also reports missing Feishu/WeCom snapshot handlers, without establishing
  those warnings as the cause. Full-suite acceptance is not claimed.
- Standard typecheck and full lint passed on the later validation run. An earlier
  typecheck encountered concurrently edited DeepSeek test support errors, which
  were no longer present on that run. Unrelated working-tree changes were retained.

Commands:

```text
npx vitest run src/main/remote-agent/protocol-remote-runtime-channel.test.ts src/agent-daemon/runtime-acp-backend.test.ts src/main/agent/acp-remote-runtime.test.ts src/main/remote-agent/managed-remote-acp-runtime.test.ts
npm test
npm run typecheck
npm run lint
```

No installation or release was performed. Agent restart still requires a valid
new connection, and a lost process is not resumed by reading its persisted results.

## 2026-11-08 Sending after remote recovery failure

Reproduced two blocking defects before changing production code: both a recovery
failure event and a failed startup snapshot left the send button disabled; after
a daemon boot change, a retained controller's terminal connection stayed cached
and rejected a fresh acquisition. The UI now treats failed recovery as settled
for sending and queue admission, while retaining its error and manual retry.
The connection manager evicts the invalid predecessor after boot/capability
generation changes. Old leases cannot dispose the replacement connection.

Main now settles failed recovery as `interrupted` local task metadata and an
explanatory message, preserving remote identity, committed cursor and raw semantic
events. Database tests verify that subsequent transcript completion can still be
committed and acknowledged. A manual retry restores the message's active UI from
Main's active-request projection; another failure releases it again. This is not
a claim that the remote task stopped, and no original prompt is resubmitted.
The authoritative rules are in [remote lifecycle design](../remote-host/technical-design.md).

Validation:

- Four full suites (IPC, database, connection manager, conversation persistence):
  **404 passed, 2 skipped**.
- App recovery selection: **8 passed**; queue selection: **16 passed** (separate
  selections, not a claim of full App-suite acceptance). The new UI tests type
  and send a new message through the existing queue to `agent.run`, with both
  startup and live recovery failures.
- Shared Linux x64, current-source `remote-recovery-host-probe.ts --daemon-restart`:
  stopped an isolated AgentDaemon, restarted against the same state directory,
  observed the exact boot-change resume error, acquired a fresh connection and
  executed a new remote command. **Passed**, three attach connections, external
  model calls **0**. The probe's attach pipe adapter and actual daemon/protocol/
  connection-manager implementations were used. Test processes and uploaded
  probe were cleaned; no existing user daemon was stopped.
- Standard typecheck, full-repository lint and diff checks passed. Full repository
  tests and installed Electron UI acceptance were not run for this change.

```text
npx vitest run src/main/assistant/assistant-database.test.ts src/main/ipc.test.ts src/main/remote-agent/remote-agent-connection-manager.test.ts src/renderer/src/conversation-persistence.test.ts
npx vitest run src/renderer/src/App.test.tsx -t recover
npx vitest run src/renderer/src/App.test.tsx -t queue
npm run typecheck
npm run lint
```

## 2026-11-08 Runtime completion with unfinished tool metadata

Removed the IPC projection that changed Runtime `done` into task failure when
a tool remained pending, running, cancelled or interrupted. The ordinary and
recovery paths now retain the Runtime terminal; their redundant tool-state maps
and unfinished-tool error helper were removed. Existing renderer and remote
storage reducers settle pending/running tools as interrupted, retain partial
output and references, and release the conversation queue. No Agent protocol,
schema or Runtime adapter change was needed. The behavior contract is in
[Runtime interactions](../../agent-runtime/contracts/interactions.md).

Evidence:

- Before the fix, six targeted cases failed: four ordinary completion cases
  and two recovery cases with persisted pending/running tools. All pass after
  removal of the projection. Actual Runtime failure/cancellation and replay of
  previously committed terminal events remain covered.
- IPC, renderer event handler and database suites: **373 passed, 2 skipped**.
  The optional Host case was then run separately and passed. Renderer tests
  check retained output/references, interrupted tool cards, completion and queue
  release; database tests check terminal tool state through replay and reopen.
- Shared Linux x64: current-source Agent tool execution over SSH read a missing
  file and returned the expected error. A test adapter deliberately omitted
  the tool terminal update and emitted `done`; the production IPC handler
  completed the task without a task error. **1 Host test passed**, external
  model calls **0**. This is a deterministic tool-event loss test, not a real
  model or installed Electron UI acceptance. Fixture resources were cleaned.
- Standard typecheck, full-repository lint and diff checks passed. Full test
  suite and installed application acceptance were not repeated.

Reproduction:

```text
npx vitest run src/main/ipc.test.ts src/renderer/src/agent-event-handler.test.ts src/main/assistant/assistant-database.test.ts
npx vitest run --config tests/support/ipc-host-validation.ts -t "real Host read"
npm run typecheck
npm run lint
```

The Host command needs `GB_DIRECT_MODEL_HOST` and `GB_DIRECT_MODEL_HOST_NODE`
set to the existing SSH target and installed Node executable. Its Node-only
config avoids esbuild's typed-array mismatch in the default jsdom environment;
the first two jsdom attempts failed before opening a Host connection.

## 2026-11-06 Real-provider recovery and direct-model acceptance

At the user's request, repeated the affected flow with the configured default
**gpt-6-astra / OpenAI Responses** provider. Total external model HTTP requests:
**4**, with no automatic validation rerun. Both validation processes exited 0.

- ACP recovery: **1 external request**. The current-source Host probe's new
  `--real-model` mode used real OpenCode and the actual provider response. An
  isolated Electron Main process read the saved encrypted settings, decrypted
  credentials in memory, and forwarded one request over a loopback SSH tunnel.
  The provider returned HTTP 200. The probe held delivery of that real response,
  killed its relay and made the first reconnect unavailable, then waited for the
  original channel to close. Reattachment reached live state while the Runtime
  was waiting; releasing the response completed the original task with the exact
  expected `RECOVERY_OK` answer. Counts: **2 connections, 2 channels, 1 attach,
  1 Prompt start**. No synthetic model response or second Prompt submission.
- Direct model: **3 external requests** through the existing
  `tests/support/remote-direct-model-provider-live.ts` production fixture. The
  model selected the remote read tool, read the actual uploaded token file,
  returned its exact token, and repeated it in a follow-up without tools. One
  completed read; attachment transfer bytes were absent from the model prompt;
  conversation history retained the result. This verifies the normal direct
  tool/provider path, not resumption of an interrupted direct-model write.

The Host probe accepts `GB_PROBE_MODEL_URL` (a separately credentialed loopback
forwarder), `GB_PROBE_MODEL_NAME` and `GB_PROBE_MODEL_PROTOCOL` for the real mode;
provider credentials are not passed to the Host or written into the probe. The
forwarder used an isolated Electron user-data directory with the existing
`Local State.os_crypt`, copied before Electron initialization. Credential
snapshots, profiles, local/remote bundles and owned test resources were removed
after both processes exited; existing user daemons were untouched.

Standard typecheck, probe ESLint and diff checks passed. This validates real model
requests and Runtime completion under controlled channel failure, with response
delivery deliberately gated. It is not a physical network outage during provider
generation or installed Desktop UI acceptance. Earlier full-suite failures remain
as recorded below; installation deployment and UI acceptance remain outstanding.

## 2026-11-06 Closed cached channels prevented task recovery

Follow-up review found a gap in the stale-generation fixture: it invalidated the
channel but threw a generic transport error, while production throws
`StaleRemoteRuntimeGenerationError`. Using the actual error reproduced an
unwanted cancellation escalation. The shared recovery classifier now treats this
transport-generation error as transient; explicit binding mismatch and Host
identity failures remain terminal. The diagnostic error-type allowlist also
retains the generation error. A delayed-close regression verifies cancellation
during stale-channel cleanup does not attach later, releases its channel permit
after cleanup, and leaves the original operation recoverable.

Review validation: the six related suites passed **443 tests, 1 skipped** before
the additional delayed-close case; the final three directly changed suites
(`acp-remote-runtime`, `remote-task-recovery`, `desktop-diagnostics`) passed
**152 tests** including that case. Standard typecheck passed. The final source
was bundled again and the shared Linux `--closed-channel` probe passed with
**2 connections, 2 channels, 1 attach, 1 Prompt start**, readiness before terminal,
and **0 external model calls**. This review did not repeat the full repository
suite; its previously recorded unrelated failures below remain unresolved.

Reproduced two branches in `AcpRemoteRuntime`: after an accepted task loses its
channel, `getSession` returns the cached attached session before checking the
channel; after a lost start response it removes only the session, leaving the
closed context for `openSession`. Repeated task recovery can therefore reuse the
same unusable channel. Earlier transcript-interruption tests threw an error but
kept their mock channel usable, so they did not exercise this lifetime boundary.

The fix checks channel lifetime/generation before session reuse, evicts only the
transport-owned cache, and uses the existing persisted binding to attach the
original task. It adds no state machine, protocol or database schema. Protocol
`closed`/`transport` failures now share the existing transient-error classifier,
preventing transcript cleanup from cancelling an accepted task on these errors.
The connection pool still owns connection replacement; task recovery retains its
existing finite retry policy. Binary transport recovery is retained where it
already works; this change repairs the handoff after that channel has closed.

Desktop diagnostics now preserve bounded protocol reason/method/RPC-code fields
through persistence and export, including wrapped errors. Unknown fields and raw
messages remain excluded. The installed November 6 logs contain only error types,
so this reproduction is not proof that every reported failure had this cause.

Validation on current source:

- New closed-channel tests failed before the fix. Regressions cover accepted
  tasks, lost start responses, stale generations before close notification, a
  failed reopen followed by successful attachment, and transient errors without
  cancellation. Existing cancellation, initialization retry, semantic ACK and
  recovery-readiness tests remain in the related suites.
- Shared Linux x64 over VPN: `scripts/remote-recovery-host-probe.ts --closed-channel`
  kills its own relay and makes the first reconnect unavailable, waits for actual
  channel closure, then restores connectivity. The same probe bundled with the
  HEAD version of `acp-remote-runtime.ts` failed its recovery-readiness assertion.
  The fixed source passed: **2 connections, 2 channels, 1 attach, 1 Prompt start**;
  readiness arrived while real OpenCode remained active. Cancellation/disposal
  completed in probe cleanup. The one-time fault is scoped to the test operation,
  rather than being injected again on every replacement channel.
- Real Host `--live-disconnect` and `--start-response-loss` controls also passed,
  each with **1 Prompt start**. The fixture uses actual Agent/Runtime processes and
  authenticated pipe relays on the Host, with local scripted model responses; it
  is not an installed Electron UI or physical network-outage acceptance.
- `tests/remote-direct-model.live.test.ts`: **2 passed** over real SSH, including
  file/search/process tools, long output, timeout, concurrent cancellation and
  provider failure after a remote write without replay. This path shares the
  connection infrastructure but does not use `AcpRemoteRuntime` session caching.
- Final focused command: `npx.cmd vitest run src/main/agent/acp-remote-runtime.test.ts
  src/main/remote-agent/managed-remote-acp-runtime.test.ts
  src/main/remote-agent/remote-task-recovery.test.ts
  src/main/remote-agent/protocol-remote-runtime-channel.test.ts
  src/main/desktop-diagnostics.test.ts src/main/ipc.test.ts`:
  **442 passed, 1 skipped** across six files.
- Standard typecheck and full-repository lint passed. Full Vitest run:
  **6,932 passed, 98 skipped, 2 failed tests plus 1 failed suite setup** (3 failed
  files). The remaining failures are OpenCode selection-isolation setup
  (`spawnSync npm.cmd EINVAL`), overlay Electron hit-testing timeout and workspace
  Files Electron focus timeout. Full-repository acceptance is therefore not green.
- External model calls: **0**. Probe processes and task-local/remote temporary
  artifacts were cleaned. No user daemon was replaced or stopped. Installed
  Desktop UI deployment/acceptance and confirmation against the original incident
  remain outstanding; this entry records source-level fixes and Host evidence.

## 2026-10-27 Tool failure no longer overrides Runtime completion

Reproduced in IPC regression tests: both plain and remote-provenance streams
changed a normal `done` after a failed tool into a failed request. Main now keeps
the Runtime terminal when tool calls have completed with an error. The original
tool error remains visible; no later assistant text is required. Unfinished tool
states and actual Runtime errors/cancellation still retain their existing checks.
The same helper covers ordinary execution and remote task recovery.

Recovery also reads a previously persisted terminal from existing task events and
replays it verbatim when its full provenance matches. Two real SQLite regression
cases verify old projected failures committed before their checkpoint can still
deduplicate and ACK after this change, with and without an unfinished peer tool.
No database schema or Agent protocol changes were needed. Shared behavior is
defined in [Runtime interactions](../../agent-runtime/contracts/interactions.md#消息底部请求状态).

Validation:

- `npx.cmd vitest run src/main/ipc.test.ts src/main/agent/acp-remote-runtime.test.ts
  src/main/assistant/assistant-database.test.ts`: **481 passed, 1 skipped**.
- Standard typecheck and changed-file ESLint passed.
- Shared Linux x64, reached over VPN after LAN SSH closed: current-source Agent,
  helper and Desktop protocol driver with installed OpenCode. The new
  `scripts/remote-recovery-host-probe.ts --tool-failure` mode requested a missing
  file through the real Read tool. Its failure reached the next model turn; that
  turn ended without response text, the tool retained `failed`, the Runtime
  returned `done`, and a follow-up prompt in the same conversation completed.
  Local scripted model calls **3**, external model calls **0**. This probes the
  real Runtime lifecycle; IPC status projection is covered separately above.
- Supplemental `tests/remote-direct-model.live.test.ts` attempts twice exceeded
  the 60-second command bound before reporting a result. They are **not counted
  as passing**; isolated transfer/setup artifacts were cleaned. The OpenCode
  lifecycle probe above passed. No installed Desktop UI acceptance was run.

## 2026-10-26 Pre-submission recovery fix

Implemented the submission boundary described in
[remote Host technical design](../remote-host/technical-design.md#项目保存).
Fresh and cached Agent-owned preparation failures close the unsubmitted binding.
Only transient connection failures retry initialization (1/2/5 seconds, three
retries); cancellation, definitive errors and unsettled timeouts do not retry.
Submission and transcript consumption remain outside that loop. IPC receives a
Main-only submission notification instead of marking every generator invocation
as an accepted remote operation. Exhausted preparation failures retain their
original error and do not start attach-only task recovery.

Final current-source shared Linux x64 validation:

- `--prepare-loss`: first OpenCode prompt completed; relay killed after the next
  preparation reached the Agent, before its response reached the Runtime.
  Automatic initialization retry completed the second prompt, second-prompt
  starts **1**, recovery attachments **0**, final binding **ready**.
- `--start-response-loss` and `--live-disconnect`: each reconnected to the
  original running prompt; **2 connections, 1 prompt start**, recovery ready
  before task termination. The Host probe now revalidates its workspace after
  acquiring a transport, matching production `ManagedRemoteRuntimeResources`.
- Four targeted test files (`acp-remote-runtime`, `ipc`, `remote-task-recovery`,
  `managed-remote-acp-runtime`): **363 passed, 1 skipped**. Includes retry
  exhaustion, cancellation/consumer return during backoff, definite rejection/timeout, and IPC
  handling before/after submission. Real SSH direct-model regression: **2 passed**.
- Standard typecheck and changed-file ESLint passed. External model calls **0**;
  OpenCode uses the local scripted endpoint. Isolated test resources cleaned.

The earlier diagnosis below is retained as before-fix evidence. No installed
Desktop or user Agent was replaced; installed UI acceptance remains outstanding.

## 2026-10-26 Attach-unavailable diagnosis (before-fix evidence)

The initial investigation added diagnostic tests and Host probe modes before
changing production recovery behavior. The installed Desktop diagnostics contained
three `RemotePromptRecoveryUnavailableError` entries on October 26; two follow
protocol-channel failures, but the log lacks request correlation and cannot prove
the reported incidents share the reproduced cause.

Confirmed in `AcpRemoteRuntime`: after an existing session completes, a transport
failure during the next `preparePrompt` writes `outcome-unknown` with the next
operation ID. Attach-only recovery then rejects locally before contacting the
Agent. Cold initialization preserves `prompt-running` for the same failure.
Neither diagnostic case invokes `startOwnedPrompt` for the failed request.
The IPC ordinary stream also marks managed SSH execution accepted before entering
the Runtime generator; this is not evidence that the Agent accepted a prompt.

Shared Linux x64, current-source bundled Desktop driver, Agent and helper, with
installed OpenCode and a local scripted SSE endpoint:

| Probe | Observed result |
| --- | --- |
| `--prepare-loss` | First real prompt completed. Next preparation reached the Agent; its response was withheld and relay killed. Failed-request start count 0, recovery attach count 0, local binding `outcome-unknown`, exact reported Chinese error reproduced. |
| `--live-disconnect` | Kill relay after prompt start; two connections, one prompt start, recovery ready while task remains running. |
| `--start-response-loss` | Agent starts prompt; withhold response and kill relay. Recovery attaches original request; two connections, one prompt start. |

The fault wrappers control the cut point; SSH carries the probe to the Host, and
the existing probe uses child-process pipes for the attach transport. This is not
an installed Electron UI acceptance or a physical network-outage simulation.
An initial probe setup failed because the helper bundle did not invoke its CLI;
the successful runs used a current-source `runAgentCli` entry and a regular Node
executable in the isolated helper layout. No existing user daemon was replaced.

Validation: `npx.cmd vitest run src/main/agent/acp-remote-runtime.test.ts
src/main/remote-agent/remote-task-recovery.test.ts`: 125 passed. Real SSH
`tests/remote-direct-model.live.test.ts`: 2 passed (including remote side effect
followed by provider failure without replay). Typecheck, changed test/probe lint,
and diff whitespace checks passed. External model calls: 0. Test run directories
were removed by probe/fixture cleanup. The diagnostic assertions described the
defect; the fix above replaces them with successful initialization-retry assertions.

The follow-up fix above corrects pre-submit versus uncertain-submit classification,
preserves the original failure, and validates the repaired Runtime path. Passing
the control cases above does not establish that all production disconnects recover.

## 2026-10-25 Exhausted protocol connections become reconnectable

The exact reported `Connection channel lifetime is exhausted` string originates
in `AgentConnectionChannels.open`: 64 active channels and 4096 cumulative channel
identities are different limits. Every transcript read/ACK allocates a new control
channel, so a healthy long-lived connection can reach the cumulative limit even
with no concurrent work. Previously allocation threw a raw `ChannelProtocolError`
without closing the client. The pool could therefore keep returning the same
exhausted connection. This identifies the source and reachable failure mechanism;
it does not establish that every reported transcript disconnect has this cause.

Desktop now translates only cumulative exhaustion into a closed-client error and
notifies existing connection owners before dispatch. Control and registered binary
channels share this handling. Existing reconnect/resume logic can then replace the
generation. Temporary active-channel capacity and protocol errors keep their
original handling. Agent-side protocol limits and persistent formats are unchanged.
Behavior and direct-tool boundaries are defined in [remote Host design](../remote-host/technical-design.md#agent-owned-prompt-与-desktop-恢复).

Validation:

- Eight focused files (protocol client, connection manager, Runtime channel,
  recovery retry, ACP runtime, IPC, Agent channel state and direct tool adapter):
  **426 passed, 1 skipped**. New regressions allocate all 4096 identities, test
  both control and binary allocation failure, pending reader/request settlement,
  no failed-request dispatch and healthy active-capacity recovery.
- Standard typecheck and changed-file ESLint pass.
- Shared Linux x64 source probe `--channel-budget`: **4094 successful status
  requests**, plus initialization reaching the real cumulative limit. The old
  connection becomes offline; one injected outage is retried; a new generation
  on the same daemon serves the original lease. Two attaches total.
- Source probe `--live-channel-budget`: real installed OpenCode Runtime remains
  active against a loopback model endpoint while the connection consumes its full
  channel budget. Existing channel recovery reconnects and resumes the accepted
  task: **two attaches, one prompt start, readiness before terminal**. This checks
  automatic recovery after actual budget exhaustion, not an artificially lowered
  test quota. The initial transcript interruption is injected by the probe.
- `tests/remote-direct-model.live.test.ts`: **2 real-Host tests pass**, covering
  direct tools, long output, process timeout/cancellation, concurrent peer isolation
  and provider failure after a write. These do not inject channel exhaustion into
  an in-flight direct write and do not prove transparent continuation of that write.
- External model calls: **0**; model responses use fixtures/loopback. Test-owned
  Host/local temporary resources cleaned up. Installed Desktop/Agent packages were
  not replaced, and the full repository suite was not repeated.

## 2026-10-25 Recovery progress ends at transcript catch-up

The project banner previously waited for every recovered prompt to terminate.
A live task or pending question could therefore keep “restoring conversation”
visible indefinitely. `AcpRemoteRuntime` now reports readiness after consuming and
ACKing the last available transcript page and restoring pending questions. Main
clears catch-up progress while continuing to consume the same task. No Agent wire
protocol, database schema, or direct-model execution change is needed: this path
reattaches Agent-owned ACP prompts, not desktop-owned direct-model requests.
The authoritative behavior is in [remote Host design](../remote-host/technical-design.md#agent-owned-prompt-与-desktop-恢复).

Project progress now considers each task independently. A live peer cannot hide
another task's failure or prevent its manual retry. Controllers deduplicate tasks
during retry backoff as well as live consumption. New interruptions after readiness
enter through a fresh project recovery request ID; this preserves Renderer's
existing protection against late updates to completed requests.

Validation on current source:

- `npm exec -- vitest run src/main/ipc.test.ts src/main/agent/acp-remote-runtime.test.ts src/main/remote-agent/remote-task-recovery.test.ts src/renderer/src/ProjectSwitcher.test.tsx`:
  **363 passed, 1 skipped**. Added cases cover empty history, multiple pages,
  pending questions before readiness, failed ACK, concurrent catch-up, failure
  beside a live peer, manual retry, another disconnect after readiness, and no
  return to cursor progress during live output. Existing cancellation and shutdown
  regressions remain green.
- `npm exec -- vitest run src/renderer/src/App.test.tsx -t 'keeps managed SSH histories visible|restores live question controls and Stop'`:
  **2 passed**. Existing UI tests verify project isolation, request identity,
  completion unblocking, and recovered question/Stop controls. The switcher suite
  also verifies completion feedback disappears after three seconds.
- Standard `npm run typecheck`, changed-file ESLint and `git diff --check` pass.
  The unrelated full repository test and lint suites were not repeated.
- Shared Linux x64 Host: bundled current-source `remote-recovery-host-probe.ts
  --catch-up` runs the real daemon, authenticated relay, protocol channel, desktop
  ACP adapter and installed OpenCode Runtime. It injects a transcript-read
  interruption after start, reattaches the same running prompt, observes readiness
  before any terminal, and checks exactly one prompt start. A loopback model
  response stays open until test cancellation. External model calls: **0**.
  The final source was rerun successfully; this is not an installed Desktop UI
  test or a physical network outage. Dedicated test resources were cleaned up.

Deployment remains outstanding: the installed Desktop has not been replaced.

## 2026-10-25 Remote lifecycle fault matrix

Expanded validation covers both ACP-owned tasks and desktop-driven direct models.
The latter shares model request/retry/cancellation code with local direct models;
remote file, search and process calls use the Agent's direct-tool handler.

Confirmed and fixed additional failures:

- A late socket-close callback captured a mutable ACP binding. After an output
  write failure and takeover, it detached the replacement connection. The new
  regression failed with an ACP replay identity/phase error before the fix.
  Cleanup now captures and rechecks the originating connection identity.
- Agent retirement ignored completed direct-tool calls between output-page
  requests and still admitted new calls. The direct-tool handler now drains:
  new calls are rejected, retained output and running calls block retirement,
  and read/cancel/release remain available until cleanup finishes.
- An already-aborted direct-tool connection could miss its disconnect callback;
  it now starts cleanup after registering the settled operation.
- Direct long-output copying ignored cancellation, and release failures replaced
  the original execution error. Both had failing regressions. Copying now checks
  cancellation and aborts partial output; release preserves the original failure.
  A known complete result also survives a closed transport during release without
  repeating the successful command.

| Scenario | Evidence | Result |
| --- | --- | --- |
| Cancelled ACP, connected/unconnected Desktop, unacknowledged terminal | Unit tests, real OpenCode Host probe | Wait while connected; retire after disconnect; retain transcript after stop |
| Unexpected ACP process exit | Shared/dedicated unit cases and real OpenCode SIGKILL probe | Non-success terminal retained; subsequent disconnect permits retirement |
| Late close from old connection after takeover | Ordered write-failure/reconnect unit regression | Replacement connection remains replayable |
| Model HTTP failure, ambiguous dispatch, partial stream, stalled body, cancellation during retry | Existing direct-model request tests rerun | No replay after published output/uncertain dispatch; cancellation and timeout settle |
| Direct remote write followed by Provider 401 | Real Host tools with scripted ModelAgentRuntime responses | Two model rounds, one write; no duplicate side effect |
| Direct command exit 7, timeout, parent/child cancellation, concurrent peer | SSH Host direct-model suite | Correct nonzero/timeout result; cancelled tree gone; peer succeeds |
| Direct output pending during upgrade | Source AgentDaemon Host probe | New calls rejected; output fully copied; release permits retirement |
| Direct command running during disconnect or Agent shutdown | Source AgentDaemon Host probes | Parent and child no longer exist; no completion marker or output temp directory remains |
| Cancellation while copying output; execution plus release failure; late close during release | Desktop adapter unit regressions | Partial backing removed; original error/known result preserved |

Final checks: **577 passed, 2 skipped** across 11 focused test files; **2 real-Host
direct-model tests passed**. Standard `npm run typecheck` and changed-file ESLint
pass. This turn did not repeat the unrelated full repository suite; its earlier
failures are recorded below. Host probes use current source for daemon, protocol,
backend and direct tools; real OpenCode uses the installed bundle. The model
responses are deterministic fixtures or a loopback endpoint, not external model
providers. External model calls: **0**. The direct-model suite has ten scripted
model rounds per run (eight normal/delegated rounds and two failure rounds).

Reproduction uses `scripts/remote-recovery-host-probe.ts` modes `--retirement`,
`--runtime-crash`, `--direct-retirement`, `--direct-disconnect`, and
`--direct-shutdown`, plus `tests/remote-direct-model.live.test.ts` with the existing
Host and Node environment variables. This verifies source behavior, not a newly
published/installed Agent package or packaged Desktop UI. Existing user daemons
were not replaced or stopped.

Remaining operational acceptance: deploy the updated Desktop and Agent, verify
recovery through the installed UI, and separately inspect and clean already-stuck
superseded daemons. Source validation does not mark those actions complete.

### Commit verification commands

Run from the repository root. In Windows PowerShell, use `npm.cmd` if execution
policy prevents invoking `npm.ps1`. Keep `TEMP` and `TMP` in a task-specific
directory under the repository's ignored `temp/` directory.

```text
npm exec -- vitest run src/agent-daemon/runtime-acp-backend.test.ts src/agent-daemon/direct-model-tools.test.ts src/agent-daemon/daemon.test.ts src/main/remote-agent/remote-model-tools.test.ts
npm run typecheck
npm exec -- eslint scripts/remote-recovery-host-probe.ts src/agent-daemon/daemon.ts src/agent-daemon/direct-model-tools.ts src/agent-daemon/direct-model-tools.test.ts src/agent-daemon/runtime-acp-backend.ts src/agent-daemon/runtime-acp-backend.test.ts src/main/remote-agent/remote-model-tools.ts src/main/remote-agent/remote-model-tools.test.ts tests/remote-direct-model.live.test.ts
git diff --check
```

These commit checks cover the changed lifecycle suites; the broader fault matrix
and real-Host results above are development-time evidence from the preceding run.
Commit-time rerun on 2026-10-25: **76 tests passed across 4 files**; standard
typecheck, changed-file ESLint and `git diff --check` passed. No additional Host
probe or external model request was made during this documentation/commit pass.

## 2026-10-25 Cancelled-binding retirement

Host inspection found two superseded daemons with no Runtime children or owner
records and only terminal prompts. They retained four and two unacknowledged
cancelled prompts respectively. Both shipped bundles skipped `closed` bindings
on connection teardown, leaving a live transport marker that blocked `drain()`.

The fix detaches all bindings belonging to the disconnected connection, including
closed bindings. Existing drain rules continue to protect running work and allow
a connected Desktop to commit and acknowledge terminal output. No new timeout,
forced process kill or data deletion was introduced.

Two new regression cases (shared and dedicated Runtime) failed before the fix
and pass afterward. They verify that a connected unacknowledged cancelled task
blocks retirement, disconnect releases the blocker, and backend disposal retains
the terminal transcript. Seven affected Agent test files pass **111 tests**;
standard `npm run typecheck` and changed-file ESLint pass. Repository-wide lint
still fails on documentation site output and the unrelated office preview demo.

The `--retirement` mode of `scripts/remote-recovery-host-probe.ts` was run on the
shared Linux x64 Host with current-source Agent daemon, runtime composition,
backend, private endpoint and attach relay, plus the installed real OpenCode
Runtime. A loopback model endpoint held the request until cancellation; external
model calls: **0**. The probe set the superseded condition after cancellation,
verified the connected Desktop still blocked retirement, killed its dedicated
relay, observed retirement eligibility, stopped the daemon, and reopened the
semantic store to read the unacknowledged cancelled terminal. Test state and
processes were isolated from the user's daemon and projects.

The existing superseded daemons are running old code; this source change does
not hot-patch them. The test did not stop those daemons or replace installed
Agent packages. Deployment and cleanup of already-stuck instances remain separate
operational actions.

## 2026-10-25 Remote session recovery

The reported transcript disconnect led to a reproducible pooled-connection bug:
`acquire()` awaited the previous successful connection promise while the entry
was offline and retained by another session. The regression failed before the
fix with `Remote Agent connection request became stale`. Acquisition now joins
or starts reconnect, preserving the leases used by other sessions.

Accepted-task recovery now uses bounded backoff and reloads committed cursors
before reattachment. Transcript timeout/closure no longer triggers owned-task
cancellation. Stop during backoff and application exit stop retry timers; an
unreachable task is not falsely marked cancelled. Behavior and limits are defined
in [remote Host design](../remote-host/technical-design.md#acp-与断线).

Validation:

- Seven focused files: **417 passed, 1 skipped**. They cover connection acquisition,
  shared reconnect, retry exhaustion, cancellation/shutdown during backoff,
  refreshed semantic cursor, owned-prompt continuation without a second start,
  existing channel/runtime recovery, and diagnostic persistence/export.
- Shared Linux x64 Host: bundled current source from
  `scripts/remote-recovery-host-probe.ts`; real `AgentDaemon`, authenticated private
  endpoint, attach relay, framed protocol client and connection manager. Killing
  the dedicated relay and injecting one connection outage produced one automatic
  retry, two attaches total, a newer controller generation on the same daemon,
  and a usable original retained lease. The adapter replaces SSH exec with child
  pipes on the Host; this is not a packaged Desktop UI or live-model recovery test.
  Probe model calls: **0**. No Agent daemon production source change is required;
  the fix is in Desktop acquisition, ACP consumption and IPC recovery scheduling.
- Full `npm test`: **6,706 passed, 4 failed, 85 skipped** in the concurrently changing
  workspace. Failures: Markdown cache timing, message expansion Electron timeout,
  overlay divider layout, and Obsidian's test requiring a temp directory outside
  the checkout (conflicts with the repository temp rule). These are not accepted
  as a clean full-suite result.
- Changed-file ESLint passes. Full lint scans generated VitePress cache files and
  fails. Standard typecheck reports TS6307 for Agent files imported by concurrent
  `tests/support/remote-direct-model-host.ts` work; Node typecheck with
  `--composite false`, and normal Agent/Renderer typechecks pass. This does not
  replace the standard project-reference validation.

The installed application has not been replaced. Full packaged UI/live-task
validation and resolution of the workspace-wide check failures remain outside
this verified source-level result.

## 2026-10-05 K07/K08 局部修复

最终集成补注：排除并行删除功能后，待提交内容的隔离全量测试为 6,212 项通过、0 失败、87 跳过，类型检查及 lint 通过。下文分组阶段的失败轮次不是最终结果；完整证据见[KISS 验收](../../review/kiss-local-fixes-2026-10-05.md#最终检查)。

K07 已修复共享 Runtime 在模型路由清理阶段阻塞控制队列、取消后迟到安装留下路由的
问题。broker 关闭与终态提交顺序保留，原生路由撤销在队列外完成；迟到安装按原
transport／Session／operation 再次清理。transport 退出中止未完成路由 HTTP 请求。
规则见[Session 所有权](../../agent-runtime/design/process-reuse.md#61-连接与所有权)。

K08 在监督正文超容量时立即取消，清空正文并只消费用量事件，清理等待上限 1 秒。
原容量错误优先于后续流错误与超时，不重试、不重复记账；超时以后返回的事件不写库。
该路径由桌面直连模型执行，远程项目的监督也使用同一实现；具体用量规则见
[监督模型调度](../conversation-supervision/technical-design.md#模型阶段超时与调度)。

### 回归与检查

首轮七项持久回归在修复前全部失败：取消／截止时间后的 peer 查询仍等待路由释放，
迟到安装残留，OpenAI／Anthropic 已收到的 12 input／3 output 用量丢失，以及超限后的
记账消费与清理边界不符。修复后增加缓冲完成响应、transport dispose／exit 回归，
共十一项新增用例通过。检查取消终态只有一条、peer 仍 running、无重复 Prompt、
用量只有一个 call，以及迟到事件不会在池槽释放后写入。

```text
npx --no-install vitest run src/main/assistant/supervision-model-retry.test.ts src/main/assistant/supervision-production.test.ts src/main/agent/model-runtime.test.ts src/agent-daemon/runtime-acp-backend.test.ts src/agent-daemon/agent-owned-acp-prompt.test.ts src/agent-daemon/protocol-server.test.ts
npm run typecheck
npm run lint
```

上述六文件 243 项通过、1 项跳过；12:22 的 Main／Agent／Renderer 类型检查及全仓 lint 通过。
并发工作树的完整 `npm test` 为 6,214 项通过、5 项失败、87 项跳过，耗时 870.20 秒；
失败位于监督布局、IPC 的 provider 重试、监督恢复和快照读取测试，K07/K08 文件均通过。
原始输出为批准临时目录中的 `k07-full-tests-1791174423486.log` 及同名 `.json`。
这轮结果不能当作全仓验收通过；未修改其他任务负责的数据库、IPC 或界面文件。
12:45 单独复跑 IPC provider 场景通过（1 项通过、190 项按筛选跳过）；期间其他任务仍在
修改测试，后一次类型检查报 `supervision-ui-reads.test.ts` 的 `publishing` phase 类型
错误。最终整体检查需由合并工作树的负责方复跑，不能用本模块的通过结果替代。

### Linux x64 当前源码

复用前阶段 `a01-runtime-host` 的凭据与 SSH 固定身份入口，仅以 esbuild 生成当前
Desktop driver、Agent daemon 和 CLI/helper 测试 bundle。使用 Host 已安装的原生
OpenCode／Continue，在 `/root/tmp/gb-lifecycle-*` 专用目录运行，未安装生产包或更换
Host current。阻塞点只由 harness 注入；路由安装、撤销及 409 缺失校验通过真实 helper。

| 场景 | peer 查询 | 取消完成 | 外部文本 HTTP 请求 | 结果 |
| --- | ---: | ---: | ---: | --- |
| 首轮 OpenCode | 51 ms | 206 ms | 2 | 取消及迟到路由清理通过；后续工具恢复触及旧夹具的两次调用上限 |
| 最终 OpenCode | 13 ms | 176 ms | 3 | peer 完成、工具执行、detach／恢复、测试 Agent 提升、终态重放通过 |
| 最终 Continue | 46 ms | 194 ms | 3 | 同上 |

准确合计 **8 次外部文本提供商 HTTP 请求、0 次图片提供商调用**，八个响应均 HTTP 200。
最终每个 Runtime 包含一次短文本 peer 调用和两次工具／恢复调用，预算在 harness 中
显式设为三次；被取消的启动未调用提供商。三个运行结束时所属进程均为 0，额外的
只读 SSH/SFTP 检查确认本轮时间范围内的专用目录残留为 0，该检查新增模型调用 0 次。
延迟是单次场景观察，不作为 p95 或桌面性能预算结论。

最终 Host 事件通过现有批处理器和隔离 SQLite 校验：OpenCode 41 条事件、21 个
checkpoint；Continue 16 条事件、8 个 checkpoint；重放去重通过。没有读写用户生产库。

原始脚本位于 `C:/Users/jiang/AppData/Local/Temp/opencode`：
`k07-runtime-host-build.cjs`、`k07-runtime-host-run.cjs`、`k07-host-cleanup-build.cjs`。
日志位于其 `k07-runtime-host/` 子目录：`opencode-1791173985798.log`、
`opencode-1791174187014.log`、`continue-1791174187010.log`、`inspect-1791175306647.log`。
验证不覆盖签名安装包、macOS、Linux arm64、完整 UI 操作或生产规模性能；远程修复需
部署包含本次源码的 Agent，当前未提交或发布。

## 2026-10-05 Runtime 生命周期审查修复

A01（远程启动阻塞控制队列）和 A02（本机 OpenCode 提交失败后等待静默 SSE）已修复。
远程启动等待释放 backend 控制队列及协议接收分派，取消、watchdog、关闭和其他
binding 可以继续处理；Session owner 合并相同启动、拒绝冲突，并关闭取消后迟到的
原生 Session。本机提交错误立即唤醒所属 SSE 消费，保留原错误和既有 Session 取消。
两条实现均未增加整个 Prompt 的默认总时限；共享进程、终态提交和写帧顺序规则见
[Runtime 进程复用设计](../../agent-runtime/design/process-reuse.md)。

### 确定性复现

持久回归中，本机拒绝、错误响应、10 ms 提交超时三种情况在旧代码经过 100 ms
假时钟后仍未结算；远程共享进程中的第二个 Session 启动被挂起时，旧代码经过
200 ms 后，取消/截止时间和同进程另一 binding 的查询均未结算。上述五项先运行旧
实现，全部按这些断言失败。真实 Host 首轮还定位到协议 dispatcher 串行等待启动
响应，新增帧级回归在修复前只分派 `start`，没有分派后续 `cancel` 和 `peer`。

修复后的九项新增回归通过，另覆盖启动 watchdog、默认关闭时限、相同启动重放及
冲突。共享 peer 保持 running；迟到 Session 收到自身的 `session/close`，取消的
启动不发送 Prompt。原始审查探针曾在 131 秒假时钟后观察到启动、取消、peer 查询
仍等待，默认 10 秒 dispose 报超时且 stop 次数为 0，现有关闭与 watchdog 回归不再
等待原生初始化响应。各假时钟值是确定性边界，不是系统性能测量。

### 当前源码实机验证

复用已有 lifecycle harness，用 esbuild 重建当前 Desktop driver、Agent daemon、
CLI/helper；凭据从 GoodBuddy 已有加密配置的临时副本加载，SSH 校验已固定 Host
identity。共享 Linux x64 经 `192.168.0.23` 连接，只使用 `/root/tmp/gb-lifecycle-*`
专用目录和所属进程，未替换原 Host 安装或修改无关数据。

| 场景 | 实际结果 | 真实文本提供商调用 |
| --- | --- | ---: |
| 首轮 Host 启动挂起 | backend 修复后，协议 dispatcher 仍阻塞；测试退出后所属进程为 0 | 0 |
| OpenCode 启动取消及工具、detach、controller 恢复、测试 Agent 提升、重放 | 启动响应被挂起时控制查询 48 ms、取消 216 ms；工具与恢复完成；两个提供商响应均 HTTP 200 | 2 |
| Continue 同场景 | 控制查询 60 ms、取消 258 ms；工具与恢复完成；两个提供商响应均 HTTP 200 | 2 |
| Windows 当前源码 OpenCode 普通文本 | 真实原生二进制经有界 loopback 转发访问已配置模型，返回 `LOCAL_RUNTIME_OK`，0 工具调用；总耗时 4,727 ms | 1 |

本轮合计 **5 次真实文本提供商调用、0 次图片生成调用**。两次本机脚本准备失败发生在
SDK 动态加载阶段，均为 0 次模型调用，随后修正测试 bundle 并通过。所有成功场景均
使用最终相关生产源码。Host 启动取消阶段各为 0 次模型调用，最终所属残留进程均为 0，
专用目录由 harness 清理；本机 Runtime 和凭据临时副本也已清理。

真实数据检查使用本轮原生工具和模型产生的事件：OpenCode 45 条写入、23 个 checkpoint，
Continue 16 条写入、8 个 checkpoint，经生产 `AssistantDatabase` 和
`RemoteEventBatcher` 写入隔离 SQLite，再重放确认全部去重。未迁移、改写用户生产
历史库，也未以构造事件代替本轮 Host transcript。

原始脚本和日志位于 `C:/Users/jiang/AppData/Local/Temp/opencode`：
`a01-runtime-host-build.cjs`、`a01-runtime-host-run.cjs`、`a01-runtime-host/`，以及
`a02-local-model.ts`、`a02-local-model-run.cjs` 和 `a02-local-model-1791142126078.log`。
Host 成功日志为 `opencode-1791141713375.log`、`continue-1791141785721.log`。
延迟为各场景一次实测，不宣称吞吐、p95 或完整桌面性能提升。

### 检查命令与边界

```text
npx vitest run src/agent-daemon --testTimeout=30000 --hookTimeout=60000
npx vitest run src/main/remote-agent src/main/agent/acp-remote-runtime.test.ts src/main/agent/runtime-controller.test.ts src/main/agent/local-runtime-registry.test.ts --testTimeout=30000
npx vitest run src/main/agent/opencode-runtime.test.ts
npx vitest run src/main/agent/opencode-runtime-lifecycle.test.ts --testTimeout=30000 --hookTimeout=60000
npm run typecheck
npm run lint
```

四组测试分别为 323 通过/33 跳过、393 通过、156 通过、4 通过，共 876 项通过；
typecheck、全仓 lint 和修改范围 `git diff --check` 通过。初次合并运行中，既有
OpenCode `cleanup-timeout` 用例失败一次；该用例独立复跑及随后完整 OpenCode 文件
复跑通过，未改动该用例或相关产品清理逻辑。较早 Main 类型检查的并发监督者 fixture
错误在最终全仓检查时已消失。

验证覆盖当前源码、真实 Windows OpenCode 二进制和共享 Linux x64 Host，不含签名包
安装验收、完整 UI 点击、macOS/Linux arm64 或用户生产大库性能测试。首轮定向验证
未运行全仓 `npm test`，后续完整检查见下节；远程更新仍须部署包含本次源码的 Agent，
未提交或发布。

### SDK cleanup-timeout 复查

后续全仓验证为 6,130 通过、1 失败、87 跳过，唯一失败是 OpenCode SDK
`cleanup-timeout` 用例。复查通过独立 Node 子进程的十轮显式 GC 和受控取消复现：
旧 fetch 替身只保存 `request.signal`，返回永不结算的 Promise，没有在途 Request
所有者或 abort 处理。Request 及 Undici 内部 AbortController 被回收后，外层超时
signal 已中止，保存的 Request signal 仍未中止。真实 loopback fetch 在同样 GC
条件下保留 Request，取消后 SDK 返回错误，未观察到产品清理提前完成。

修正仅涉及测试：挂起的 fetch 替身在 abort 时以 `request.signal.reason` 拒绝，
闭包保持 Request 存活至取消。原有 `signals.every(signal => signal.aborted)`、调用
顺序、错误脱敏及超时均保留。新增 GC 回归在旧替身上稳定失败，修正后通过；九项
SDK 定向用例、Main 类型检查及该文件 ESLint 通过。本次跟进新增外部模型调用 0 次，
生产代码与远程 Agent 路径均未改动，无需重新执行 Host 模型验证。

修正后的完整 `npm test` 于 04:00:22 开始，852.63 秒完成，退出码 0：518 文件通过、
15 文件跳过；6,136 项通过、0 失败、87 跳过。计数包含并发工作树中的其他修复。
原始记录为 `C:/Users/jiang/AppData/Local/Temp/opencode/a02-cleanup-final-20261005.log`
及同名 `.json`；GC/真实 loopback 对照脚本为该目录的 `a02-cleanup-gc-probe.mjs`。

## 2026-10-04 调研与设计

调研阶段，用户确认彻底移除 Ask / Execute，包括界面、原生工具与 MCP 限制，并允许升级清理历史模式字段。该阶段先交付文档，随后用户确认删除安全设置并授权实施；实现结果见下文。

已完成只读源码调研：共享合同、Renderer、Main IPC、Model/OpenCode/Continue/Harness、原生客户端、Agent/桥接/辅助程序、图片工具、子代理、通道、队列、日程和数据库迁移入口。具体路径见[源码调研](./source-audit.md)与[数据迁移](./data-migration.md)。历史检索未返回相关存储决策，设计依据为当前会话要求与源码。

调研基于有未提交改动的工作树，不对应冻结的发布提交。记录到 Desktop 版本 0.15.10、数据库 schema 59、Agent wire 2.0 和 runtime/acp capability 5；实施前须重新检查并发变更。

## 已知工作树改动

本会话较早阶段按“Ask 仅提供只读工具”的旧方向修改了浏览器权限、网关分类、IPC 发放及相关测试。该方向已被完全移除模式的需求替代，后续源码改造已清理这些模式条件。

旧方向的聚焦测试曾报告 280 通过、1 跳过，类型检查与 lint 通过；这不构成本功能的验收证据。当时发现的 Model/Continue 上层授权分支和图片服务模式检查已在本次实现中移除。

工作树另有并发的任务统计、监督者、界面和文档改动，均不属于本次移除实现。未对其回退或覆盖。

## 2026-10-04 当前实现与定向验证

主要源码改造已落地，最终类型检查、lint 与生产构建通过。全量测试和后续定向复跑结果见“最终集成检查”；当前不声称全仓测试全绿。

| 技术设计阶段 | 状态 | 剩余工作 |
| --- | --- | --- |
| P1 合同与迁移 | schema 60、Runtime 设置 22 及无模式合同已实现；合成回归 44 个文件、538 项通过，见[迁移记录](./data-migration.md#8-本地存储验证) | 真实旧库与未声明历史形状取证 |
| P2 本地执行 | Model、OpenCode、Continue、Harness 模式分支及一般工具审批已移除；内部无工具构造保留 | 全量测试及各平台最终验收汇总 |
| P3 各入口与原生客户端 | 队列、日程、通道、委派、子任务及原生配置已改为无模式 | 外部委派服务、原生客户端发布包矩阵 |
| P4 远程协议 | runtime/acp 6 与当前源码真实 Linux Host 定向验证通过 | 配套签名包重建、升级与发布矩阵 |
| P5 界面与文档落地 | 模式与安全分类已删除；清除数据搬迁后的 Electron 定向验证通过 | 中英文、主题、键盘完整矩阵及最终文档汇总 |

### 真实 Host

原始证据：`C:/Users/jiang/AppData/Local/Temp/opencode/unified-execution-host/validation.md`。基于并发工作树，用 esbuild 重建 Desktop driver、Agent daemon 与 CLI/helper，连接共享 Linux x64 Host，在专用目录测试；上游 OpenCode/Continue 工件使用 Host 已安装版本。这是源码开发验证，不是签名包或发布验证。

| 场景 | 真实模型调用 | 实际结果 |
| --- | ---: | --- |
| OpenCode 无模式请求及进程重建后的原生历史 | 2 | 通过 |
| Continue 无模式请求及进程重建后的历史 | 2 | helper 原生模式修正前通过 |
| OpenCode 原生工具、detach、controller 恢复、测试 Agent 提升及重放 | 2 | 通过 |
| Continue 取消及新请求 | 2 | helper 原生模式修正前通过 |
| Continue 原生工具/detach 首次尝试 | 1 | 失败：没有 running tool 事件，helper 选择了原生 chat/`--readonly` |
| Continue 原生工具、detach、controller 恢复、测试 Agent 提升及重放 | 2 | helper 改为原生 agent 后通过 |
| Continue 取消及新请求 | 2 | helper 改为原生 agent 后通过 |

共 13 次真实模型调用，每次运行关闭后所属残留进程均为 0。真实图片提供商调用为 0；图片绑定、生成与保存仅由受控提供商测试覆盖。结构化提问由远程测试及既有原生二进制探针覆盖，没有真实 Host 提供商提问场景的结论。

最终远程回归命令：

```text
npx vitest run src/agent-daemon src/main/remote-agent src/main/agent/acp-remote-runtime.test.ts src/shared/remote-agent-contracts.test.ts src/shared/remote-runtime-launch-contracts.test.ts src/shared/agent-protocol --testTimeout=30000 --hookTimeout=60000
```

66 个文件通过、2 个跳过；723 项通过、33 项跳过。helper 最终修改后的局部 ESLint 通过。原始记录当时报告全仓 lint 通过，但 typecheck 仍被并发调用方和夹具阻塞，Agent-only 检查剩余 `DirectModelSubagentParent.workMode` 错误；这保留为当时结果，不作为最终聚合检查结论。

### 真实 Electron

实施方提供的通过结果与 [unified-execution-main.ts](../../../tests/support/unified-execution-main.ts) 对应：生产 App、preload、IPC、设置和 SQLite，隔离无关启动服务。种子消息证明首次点击不删除、取消保留、确认经生产 IPC 删除且重载后仍删除；同时检查输入区及项目表单无模式控件、安全分类消失、入口属于 General / Platform Features，模型请求为 0。该证据不等于完整启动服务或全部 UI 场景验收。

### 现行文档

根 README、双语 FEATURES、BUILD、UI-DESIGN、运行时约定与受影响功能 Markdown 已同步无模式规则。规划功能仍保持规划状态；历史发布、原型及日期明确的验证段保留当时结果。站点中英文页面、内置工具描述与联网诊断请求也已清理旧模式说明和字段。

### 专家执行空间与远程图片保存

审查发现智能路由删除 Ask 条件后，原先全局缓存的专家模型可能把项目写操作落到全局目录。现已按当前项目创建专家实例，传递父请求的能力上下文，并在子任务结束时释放其自身资源。两份不同本地根目录的回归验证写入位置和上下文继承；内部综合仍使用独立无工具实例。

SSH 专家保留父请求已解析的 OpenCode 或 Continue 选择，通过现有 managed remote runtime 使用专家模型配置。图片保存因此沿用 Host 的 image MCP，不调用 Desktop 的本地保存函数，也没有新增文件传输协议。复核未再发现上述执行空间或保存目标问题。

真实 Host 记录：`C:/Users/jiang/AppData/Local/Temp/opencode/expert-image-validation.md`。两个 Runtime 均完成无覆盖保存、重复保存冲突、显式覆盖测试，SFTP 读取结果与替换 PNG 的 68 字节完全一致；每个成功场景 3 次图片读取、0 次桌面保存，退出后所属进程为 0。此处图片是测试夹具，不是提供商生成。

该轮共 12 次真实文本提供商请求，包括初始验证脚本预算不足的两次尝试各 2 次请求，以及最终成功的两组各 4 次请求。加上前述无模式链路的 13 次，本功能开发验证累计 25 次真实文本请求、0 次图片生成请求。SSH 专家修复后五个聚焦文件 260 项通过、1 项既有跳过。

### 最终集成检查

- `npm run typecheck`：Main、Agent、Web 通过。
- `npm run lint`：通过。
- `npm run build`：最终专家修复后通过，包含上述类型检查和 control-plane installer 检查；保留一条共享工作区模块静态/动态导入的构建提示。
- `npm test`：完整运行 523 个文件，497 通过、12 失败、14 跳过；6,062 项中 5,956 通过、20 失败、86 跳过，并出现 1 个未处理错误。该运行期间工作树有并发修改。
- 失败定位与修正后，最后针对六个文件复跑为 360 通过、1 失败；其中 App 348 项、真实存储 Worker 3 项、工作栏布局 2 项、OpenCode 生命周期 4 项和远程路径访问 3 项通过。
- 本功能遗漏的存储 Worker 旧夹具已修复，并增加直接通过历史迁移链构造 schema 59 的真实 Worker 升级验证；相关三个文件共 145 项通过。

最后复跑仍失败的是 `tests/supervisor-layout.electron.test.ts`：驱动等待 `.supervisor-workspace__inline-error`，并发监督者改造已改用通知。该问题不属于本次工作模式移除，没有回退或改写对应业务变更。它阻止当前工作树被描述为测试全绿。

完整及复跑报告分别位于临时目录的 `ask-execute-full-20261004.json`、`ask-execute-focused-20261004.json` 和 `ask-execute-final-followup-20261004.json`。这些数字属于各次运行，不相加作为去重测试总数。

尚未进行用户生产旧库副本迁移、签名安装包发布或全部跨平台验收。远程使用需配套支持 runtime/acp 6 的 Agent；现有已发布锁文件未被伪造为兼容新协议。

## 调研阶段验证边界

早期只读调研没有执行迁移、读取真实用户数据库或调用模型，调用次数为 0。后续实施验证单列在上文，不能将两个阶段的证据范围混为一谈。

仍需实际取证：旧 `runs` JSON 形状、Agent 不透明事件中的应用自有字段、旧远程操作跨升级恢复，以及外部委派服务兼容性。不得用递归删字段或清空日志回避这些问题。

## 调研阶段文档检查记录

已对九份文档进行交叉审查，核对范围、需求与故事映射、源码引用、相对链接和当前状态表述。审查发现的独立授权验收缺项、原生设置范围歧义和起草阶段备注已修正。

`deai-writing` 扫描九份文档，阻断项为 0。复核项主要为未验证状态、数据保留条件和字段枚举；结合技术文档语境保留这些限定，不将迁移计划改写为已完成事实。

`git diff --check -- docs/features/unified-execution docs/features/assistant-workbar/README.md` 通过已跟踪改动的空白检查。新建文档另经内容与链接核对；该命令不会把未跟踪文件当作已验证差异。文档检查不替代运行时验收，后者按用户故事与技术设计执行。

## 2026-10-05 直连模型工具错误回传

普通工具执行失败不再直接终止直连模型循环，错误结果继续交给模型处理，取消行为保留。
实现、三协议回归及全量测试边界见[直连模型修复记录](../../agent-runtime/providers/direct-model/progress.md#2026-10-05-工具执行异常回传)。
