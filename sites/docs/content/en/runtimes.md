# Choose a Runtime

A Runtime selects the execution path for a request. A connection answers which model service to call, while the Runtime organizes the request, tools, and execution space. Each request retains visible status, tool activity, cancellation, and failure information.

## Available Runtimes

| Runtime | Best for | Model configuration |
| --- | --- | --- |
| Direct models | Chat, retrieval, image generation, and GoodBuddy capabilities | GoodBuddy model connections |
| OpenCode | Coding agents, files, commands, and Skills | GoodBuddy connection or OpenCode config |
| Continue | Rules, prompt presets, and coding work | GoodBuddy connection or Continue config |
| DeepSeek Harness | A fixed host and compatible plugin capabilities | A GoodBuddy API-key connection using OpenAI Chat Completions, OpenAI Responses, or Anthropic Messages |
| Pi | A lightweight coding agent with files, commands, Skills, and MCP | GoodBuddy connection (Chat Completions, Responses, or Anthropic Messages) |
| Factory Droid (planned) | Native sessions, background tasks, local or in-network models, and airgapped coding | Planned mapping from GoodBuddy model profiles to Droid BYOK custom models |

Use Direct models for ordinary questions and retrieval. Choose OpenCode or Continue for continuing project-file and command work. Choose DeepSeek Harness when its fixed host capabilities fit. Factory Droid is in design and validation, with the native SDK and a local daemon planned for BYOK, questions, and background tasks. Todo, Skills/MCP and background subagent controls have validation evidence; product UI, targeted background-shell stopping and the full composition remain unverified. Tools and native questions differ by Runtime. See [Factory Droid Airgap Runtime design](https://github.com/mesalogo/goodbuddy/blob/main/docs/agent-runtime/providers/factory-droid/README.md).

## Runtime settings

Runtime settings live under **Store → Installed → Runtimes**, not in system settings:

- Choose the **Default Runtime** at the top of the tab. New conversations and projects without their own choice use it, and the change is saved immediately.
- Runtimes are listed in three groups: **Built-in** (Direct model, OpenCode, Continue, DeepSeek Harness), **Installed** (optional Runtimes already on this computer, such as the Pi included with GoodBuddy), and **Available to install** (Runtimes you can download or import). Empty groups are hidden.
- The OpenCode, Continue, DeepSeek Harness, and Pi cards show the version in use and where it comes from (included with GoodBuddy, a custom program, or installed on this computer). The Direct model has no separate program, so it shows no version.
- The settings button on each Runtime card opens its page. OpenCode and Continue can follow a GoodBuddy model connection or use their own configuration and executable; DeepSeek Harness selects a compatible connection; Pi can pin one GoodBuddy connection and otherwise follows the recommended one; the Direct model page explains the Runtime and links to model connections.
- **Save settings** on a Runtime page saves only that Runtime's options; it does not change model connections or other Runtimes. **Save and test** saves first, then tests the connection with those settings.
- **Runtime settings…** at the bottom of the composer's Runtime picker opens the current Runtime's page directly.
- In the **Store** menu at the bottom left, the settings button next to **Manage Apps & Tools** opens the settings view directly, listing every app, connector, and Runtime.

Model connections, API keys, and context compression stay in **Settings → Model connections** and **Settings → Context control**. When a model connection is deleted or changed, Runtimes that used it fall back to the recommended connection or their own configuration.

## Installing Skills from the Store

When you are connected to a ShareServer, **Store** at the bottom left lists the Skills its administrator has published. Select **Install** to use one. Devices registered anonymously see public Skills only; register with a member account to see your organization's Skills too.

A newly installed Skill is enabled and assigned to every Runtime. Disable, reassign, update, or delete it under **Store → Installed → Skills**. Enabled Skills use conversation context, so turn off the ones you do not need. A Skill cannot be installed while a built-in Skill or one you added has the same ID; delete the one you added first.

## Installing MCP servers from the Store

**Store** also lists the MCP servers you are allowed to use. Register this device under **Device Sharing**, then select **Install**; there is no address or key to enter. A newly installed MCP server is enabled and assigned to every Runtime. Test, disable, reassign, or delete it under **Store → Installed → MCP**.

Calls go through the ShareServer. If an administrator disables an MCP server or removes your access, it stops working immediately; the rest of your conversations are unaffected.

## Installing and managing Pi

Pi is included in the GoodBuddy installer and needs no download (about 17 MB on disk). On a new GoodBuddy installation, open **Store** at the bottom left and select **Install** on the Pi card to add it to the Runtime picker. If you upgraded from an earlier version, Pi is already installed.

When you are connected to a ShareServer and its administrator publishes a newer Pi, the card shows an **Update to** button. You can cancel the download and resume it later. A reply in progress finishes on the previous version, and the next message uses the new one. Without a ShareServer, import an offline package from the card's **More** menu.

The **More** menu also restores the included version, exports it as an offline package, or uninstalls Pi. Pi cannot be uninstalled while a reply is running or its terminal is open. Updating, restoring, and uninstalling do not affect conversation history.

Pi runs in local projects only and uses the selected GoodBuddy model connection; the model key stays in the GoodBuddy main process. Pi can use the Skills, built-in MCP, and custom MCP assigned to it, but it has no todo list, subagents, or structured questions. Choose OpenCode or Continue when you need those. "Open in terminal" starts Pi's own terminal interface in a new workbar terminal tab, using the current project directory, model, and the Skills and MCP assigned to Pi. It is a separate session that does not continue the current chat, and it needs Node 22.19 or later in the local tool environment.

## Selection and capabilities

A project selects a concrete Runtime. A conversation follows the project by default, while the composer can select its own choice. The picker shows defaults, individual connections, and Runtime-owned configuration with their source. Requests use the Runtime, enabled capabilities, knowledge scope, execution space, and current account permissions.

GoodBuddy has no Ask / Execute mode and no separate general tool-approval switch. Unsupported capabilities are reported clearly. Local Runtimes run locally; remote projects use the Agent and managed Runtime on the SSH host. The Agent is not bundled with the desktop app; see [Remote projects](./remote.html).

The workbar shows Runtime, connection, tool state, cancellation, errors, and saved results. Closing a panel does not cancel background work, and stopping a request affects that request only.
