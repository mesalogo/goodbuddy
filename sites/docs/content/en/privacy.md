# Data and privacy

GoodBuddy is a local-first desktop app and does not require a GoodBuddy account. Whether data leaves the computer depends on the model connection, Runtime, knowledge type, remote project, and browser features you use.

## Data flow

Local conversations, projects, workspace state, notes, task records, tool and MCP activity, settings, attachments, outputs, credentials, and knowledge indexes are stored in the application-data directory or in the project and workspace locations you choose. Direct models send the selected request context to the configured service; OpenCode, Continue, and Harness call models according to their Runtime configuration. GoodBuddy does not upload conversation history merely because you install the app or open an empty conversation.

With a local knowledge base, sources and indexes stay local and the Runtime receives bounded evidence and citations selected for the request. With Dify, FastGPT, or RAGFlow, the query goes to the configured instance. GoodBuddy does not upload the full conversation or local attachments or write to the external base. Returned bounded chunks and citations are stored with the local conversation.

When you use a configured model, connector, MCP server, browser, or remote project, GoodBuddy sends the selected prompts, context, files, tool inputs, or tool results required for that operation to that service. Remote projects send bounded model configuration and the selected task context to an authenticated Agent, where requests run with SSH account permissions. Each external service applies its own privacy and retention policy.

## Credentials and boundaries

API keys, SSH credentials, and authentication data are managed by Main and protected storage; the Renderer does not read them directly. Custom headers and bodies are ordinary settings, not a place for secrets. Tools, MCP, terminals, and plugins use current-user permissions and enabled capabilities. Ask / Execute is not a separate privacy boundary.

The Agent is not bundled with the desktop package. Reconnect restores confirmed Agent output; uncertain model calls are not replayed automatically.

## Preview and clearing data

Conversation HTML preview handles completed assistant HTML only. Scripts, network requests, forms, nested pages, and window operations are disabled; turning preview off still shows source. Clear local data is an explicit confirmed action and does not delete provider records, remote hosts, remote bases, exported files, or files saved in a workspace.
