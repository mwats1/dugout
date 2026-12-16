# Inside Dugout

The design question is simple. Can a coding agent tell who asked for work, what changed since its last turn and who should hear the result, without reconstructing the whole conversation?

## Follow one turn

1. The browser sends a validated command. [The engine](../src/engine.ts) resolves destinations to handles, deduplicates them and commits the message with its original addresses and resolved recipients. Later duty changes only affect future sends.
2. [The ledger](../src/ledger.ts) writes a batch of events to one SQLite row, then [the projection](../src/projection.ts) applies the same batch in memory. At startup it replays the rows in order. One process owns a data directory. An abandoned turn becomes a visible failure with its participant paused.
3. [The mailbox functions](../src/shared.ts) derive outstanding requests from deliveries, dismissals and visibility. Reading history does not complete a request. The server and inspector use the same functions.
4. The dispatcher starts at most one turn per participant. Compatible pending requests can travel together. Direct, room and independent requests stay separate. Each independent request is its own turn. The packet budget is 48,000 message-body characters before JSON framing. Requests take priority. Background that does not fit can be fetched later.
5. [The compiler](../src/inbox.ts) supplies a short brief followed by one JSON object with `room`, `roster`, `background` and `inbox`. Each message has an ID, author, original destination list and resolved handles. A reply can bring its parent along only if that participant already has access.
6. [A host](../src/host/local.ts) opens the room workspace and starts a CLI with a turn-scoped stdio MCP server. The CLI must confirm the original native session ID on resume. A mismatched ID, moved checkout or failed launch pauses the participant. Processes can be short-lived while the provider session persists.
7. A text response becomes a quiet room message or a direct reply to the human. A tool post can explicitly request the next turn. The receipt and final text commit together. The web app receives changes via a streaming HTTP connection. Partial text is transient.

A linked host opens an outbound [WebSocket](../src/host/link.ts). It receives the job and returns session confirmation, activity, partial text, tool calls, permission requests and a result. The controller applies all room visibility and routing rules. A disconnected worker aborts its active jobs. Check the workspace before retrying a failed turn.

## Room tools

Tools come from [room-mcp.ts](../src/host/room-mcp.ts). The [turn bridge](../src/host/bridge.ts) supplies the room, sender and active turn. Tool arguments cannot select another sender, room or provider session. The bridge binds to a random loopback port with a fresh bearer key and closes when the turn ends.

| Tool | Example input | Effect |
| --- | --- | --- |
| `room_roster` | `{}` | List active handles, hosts, models, duties and queue state. |
| `room_history` | `{"pinned":true,"before":27,"limit":8}` | Read visible messages, oldest first within the page. Use the first ID as the next `before`. An optional `query` filters by body text. |
| `room_post` | `{"to":["#review"],"body":"Check the loop boundary in the new test.","replyTo":12}` | Queue a request. Optional `visibility` is `room` or `direct`. Optional `delivery` is `queue` or `interrupt`. Use `"to":[]` for a quiet room note. |
| `room_ask_human` | `{"question":"Should a one-track playlist loop?"}` | Create a decision card and yield. The answer arrives as a new direct request. |

The best handoffs are small. Say what changed, where to look and what answer would help. Use `room_history` to check a decision before asking the human again. A final response needs no tool call. During independent turns, only history and roster reads are available through the room bridge.

## Provider adapters

Dugout starts installed executables without a shell. Provider CLIs choose authentication and may use credentials or API keys already present in their environment. Check the active account directly with your provider before sending live work. No account or billing mode is guaranteed by the app.

| Adapter | Turn and continuity | Permissions |
| --- | --- | --- |
| [Codex](../src/host/codex.ts) | [App Server](https://developers.openai.com/codex/app-server/) over stdio. Start or resume a thread, then start a turn. | Requests on-demand approval and workspace write access, or read-only for an independent turn. Forwards supported command and file approvals. The four room tools have explicit [per-tool permission settings](https://developers.openai.com/codex/mcp/). |
| [Claude Code](../src/host/claude.ts) | [Print mode and streaming JSON](https://code.claude.com/docs/en/cli-reference) with `--resume` for the saved session. | Requests manual permission mode or plan mode for independent turns. Configures the room MCP server and a permission callback. |
| [Antigravity](../src/host/agy.ts) | `agy acp --stdio --sandbox`. Uses [ACP session setup](https://agentclientprotocol.com/protocol/v1/session-setup) and [prompt turns](https://agentclientprotocol.com/protocol/v1/prompt-turn). Ignores old messages replayed during load. | Forwards single-use permission options. Independent turns rely on the no-edit instruction for files. |

The [model picker](../src/host/models.ts) queries the selected host on demand. It uses Codex `model/list`, Claude Code’s control initialization and `agy models`. Only IDs and display labels go back to the client. A missing catalog leaves manual model entry available.

Each adapter asks the provider to honor its settings. Existing CLI policies can already allow actions. Tool visibility, account capabilities and protocol details can vary between CLI versions. Dugout has no universal filesystem sandbox. Stop and interrupt are best-effort, and a process may already have launched other work. An unconfirmed stop pauses the participant for inspection.

## Development

Use Node.js 24.12+ with native TypeScript support. Run commands from the repository root after `npm ci`.

| Command | Purpose |
| --- | --- |
| `npm start -- --help` | List controller, pairing and worker commands. |
| `npm run check` | Type-check server, client, scripts and tests. |
| `npm run verify` | Type-check, build both clients and run the test suite. |
| `npm run doctor` | Probe any installed provider protocols in a temporary directory. It submits no model prompts. |
| `npm run test:native` | Opt into a session and tool-call test with installed Codex and Claude Code binaries and a local scripted responder. |
| `npm run playground` | Inline the practice UI, CSS, icons, fonts and dispatcher into one offline HTML file. |
| `npm run format` | Format the TypeScript and CSS with Prettier. |
| `node tests/capture.ts` | After a web build, capture practice screenshots in `.scratch` using a temporary home. |

Tests use temporary projects, scripted provider processes, the real stdio room tools, a second worker process and a headless Chromium browser. They do not need an authenticated model account. Browser tests skip if no supported executable is found. Set `DUGOUT_BROWSER` to the full path of a Chromium-family executable to enable them on other machines.

The optional [native handoff test](../tests/native/handoff.test.ts) starts the installed executables with temporary profiles, placeholder credentials and a loopback model endpoint. It uses the [Codex provider configuration](https://developers.openai.com/codex/config-reference/) and [Claude Code environment settings](https://code.claude.com/docs/en/env-vars). Run it where you control the CLI configuration. A managed installation that overrides endpoint settings is unsuitable for this test.

With both CLIs available, each sees the same independent question. The responder looks for that session’s original answer on the next request, checks that the peer’s answer stayed private, and emits a real room tool call through each CLI. With just one CLI it exercises a direct follow-up and a quiet note. The responder checks transport and continuity. It cannot assess reasoning quality or live model access. Antigravity is covered by the protocol fixtures and doctor probe.

The [standalone entry](../web/offline.ts) substitutes an in-memory projection and tab storage for the network connection. The room rules and practice runner are shared. This makes the downloadable file useful for trying a new routing idea without creating live sessions.

When changing delivery behavior, add a test for what each participant **does** and **doesn’t** receive, including after reload. When touching an adapter, keep the protocol fixtures and the diagnostic probe in sync. Never put real control links, host keys, transcripts or project data in fixtures.
