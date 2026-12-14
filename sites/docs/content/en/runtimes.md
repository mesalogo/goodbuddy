# Choose a Runtime

A Runtime selects the execution path for a request. A connection answers which model service to call, while the Runtime organizes the request, tools, and execution space. Each request retains visible status, tool activity, cancellation, and failure information.

## Available Runtimes

| Runtime | Best for | Model configuration |
| --- | --- | --- |
| Direct models | Chat, retrieval, image generation, and GoodBuddy capabilities | GoodBuddy model connections |
| OpenCode | Coding agents, files, commands, and Skills | GoodBuddy connection or OpenCode config |
| Continue | Rules, prompt presets, and coding work | GoodBuddy connection or Continue config |
| DeepSeek Harness | A fixed host and compatible plugin capabilities | GoodBuddy-managed compatible connection |
| Pi | A lightweight coding agent with files, commands, Skills, and MCP | GoodBuddy connection (Chat Completions, Responses, or Anthropic Messages) |
| Factory Droid (planned) | Native sessions, background tasks, local or in-network models, and airgapped coding | Planned mapping from GoodBuddy model profiles to Droid BYOK custom models |

Use Direct models for ordinary questions and retrieval. Choose OpenCode or Continue for continuing project-file and command work. Choose DeepSeek Harness when its fixed host capabilities fit. Factory Droid is in design and validation, with the native SDK and a local daemon planned for BYOK, questions, and background tasks. Todo, Skills/MCP and background subagent controls have validation evidence; product UI, targeted background-shell stopping and the full composition remain unverified. Tools and native questions differ by Runtime. See [Factory Droid Airgap Runtime design](https://github.com/mesalogo/goodbuddy/blob/main/docs/agent-runtime/providers/factory-droid/README.md).

## Installing and managing Pi

Pi is included in the GoodBuddy installer, so it is available in the Runtime picker right after installation, with no download (about 17 MB on disk). The Pi card under **Application Center → Runtimes** shows **Included with GoodBuddy**. The included Pi is updated together with GoodBuddy and cannot be uninstalled on its own.

If the included Pi is unavailable (for example, removed by security software), select **Install** on the same page to download the version GoodBuddy has validated. GoodBuddy checks each package against its pinned integrity hash and runs a startup check before Pi becomes available. The download follows the update-source setting: GitHub uses the official npm registry and Mirror uses npmmirror, both through the system proxy. Without npm access, export an offline package from another GoodBuddy and import it here. A manually installed Pi can be removed; GoodBuddy then uses the included version, and conversation history is not affected.

Pi runs in local projects only and uses the selected GoodBuddy model connection; the model key stays in the GoodBuddy main process. Pi can use the Skills, built-in MCP, and custom MCP assigned to it, but it has no todo list, subagents, or structured questions. Choose OpenCode or Continue when you need those. "Open in terminal" starts Pi's own terminal interface in a new workbar terminal tab, using the current project directory, model, and the Skills and MCP assigned to Pi. It is a separate session that does not continue the current chat, and it needs Node 22.19 or later in the local tool environment.

## Selection and capabilities

A project selects a concrete Runtime. A conversation follows the project by default, while the composer can select its own choice. The picker shows defaults, individual connections, and Runtime-owned configuration with their source. Requests use the Runtime, enabled capabilities, knowledge scope, execution space, and current account permissions.

GoodBuddy has no Ask / Execute mode and no separate general tool-approval switch. Unsupported capabilities are reported clearly. Local Runtimes run locally; remote projects use the Agent and managed Runtime on the SSH host. The Agent is not bundled with the desktop app; see [Remote projects](./remote.html).

The workbar shows Runtime, connection, tool state, cancellation, errors, and saved results. Closing a panel does not cancel background work, and stopping a request affects that request only.
