# Working in a room

A room is a team for one problem. Each handle has a provider, model choice, computer, workspace and session. The first addressed message starts the session. Subsequent requests resume that same ID. You can leave everyone unnamed beyond their handles, assign duties later and archive the room when the work is done.

Open the arrow beside **Model** when setting up a team to query that host’s CLI. The host caches the list for five minutes. The query can contact the provider for its catalog and sends no chat prompt. You can always type the ID yourself. Choosing a model suggests a short handle, adding a number if needed. Editing the handle locks in your choice.

## A first live conversation

In a disposable project, give two participants the handles `nova` and `moss`. Leave their duties blank. Ask both for **Independent replies**.

> Where does the player decide the first track after a loop? Trace the path, propose the smallest change and name one test that would catch a regression. Please leave the files untouched.

When both answers arrive, open **Compare replies**.

- If Nova’s proposal makes sense, choose **Follow up with Nova**. Ask for the patch and the test. This goes to Nova’s existing session as a direct reply.
- To debate the alternatives first, check the answers you want to share. Choose **Draft comparison**, edit the draft and pick who should take a turn. The draft starts out room-visible. You can change it to **Direct**.
- To assign review, open Moss in the lineup and add `review` in **Settings → Duties**. You can now address `#review`. If both sessions are on one host, Moss sees the same checkout. Open the workspace card to preview the diff or draft a review request.

If you started writing something else, opening a follow-up or comparison sets that draft aside. It comes back after you send. **Discard & restore** drops the new draft and brings the previous one back.

## Who gets what?

Every send has three independent choices.

| Control | Effect |
| --- | --- |
| Recipients | Determines who owes a turn. `@all` reaches the active lineup, including paused participants. `@nova` reaches one handle. `#review` reaches everyone holding that duty when you send. |
| Visibility | **Room** lets current teammates look up the message. **Direct** restricts it to the author, recipients and human. **Independent replies** asks two or more teammates separately and keeps their replies between each author and you. |
| Delivery | **Queue** lets current turns finish. **Interrupt** requests cancellation of each addressed teammate’s current turn and leaves the new message in their inbox. Changes already made stay on disk. |

Start a draft with `@nova @moss`, `#review` or a mix. Addresses elsewhere in a message are just text. The recipient picker overrides leading mentions until you select **Follow leading mentions** or send the draft. Duplicate recipients get one copy. An unknown address prevents the send.

**Quiet note** records a room message without assigning anyone a turn. An ordinary final response from a teammate also wakes nobody. Agents can explicitly request another turn from a peer through `room_post`. A direct request’s final response goes to you. Agents can use a direct tool post to answer a peer.

**Independent replies** are useful for an initial read. Each request gets its own turn, with history capped at the question and room posting disabled. Agents retain their previous session context. They share files and can have other tools, so use fresh participants and a clean checkout when prior exposure matters. Dugout asks them to leave files alone. The available enforcement depends on the [adapter](internals.md#provider-adapters).

## What did a teammate see?

Click a name to inspect a participant.

- **Inbox** shows pending requests, background planned for the next turn, delivered messages and available history. Dismissing a waiting request removes it from that inbox’s work queue. Restore it under **Dismissed** to queue it again. The original message remains in the record.
- **Turns** shows the native session ID and the message numbers supplied as requests, background and later history lookups. Delivery records what the app supplied. A provider may compact its context, and a model may overlook details.
- **Settings** controls duties and background. The default sends addressed messages, plus a visible reply parent when needed. You can also include new pins or all visible messages. Background never triggers a turn.

Click the destination on a message or its **Delivery details** action to compare all participants. On touch screens, use the three-dot message menu.

Add someone mid-conversation with **Add participant**. Choose a fresh start, pins, selected messages or all room-visible history. The choice is frozen at join time. Earlier direct messages and independent requests stay out. Pinning something old later cannot grant access. Future room messages become available normally. New arrivals stay idle until someone addresses them.

## Steer the pace

| Action | What happens |
| --- | --- |
| Pause room | Running turns may finish. New work waits. An active agent’s history lookups stop at the messages available when that turn began. |
| Step | While paused and idle, let the oldest eligible inbox run once. A turn can cover multiple compatible requests. Choose a participant’s inbox to step that person specifically. |
| Pause one participant | Their inbox accumulates work while everyone else continues. |
| Stop | Ask the current turn to stop. Its inbox is treated as handled on a confirmed stop. Send a new request to continue. |
| Bench participant | Remove an idle participant from new routing while retaining the session and waiting requests. Returning leaves that participant paused. |
| Archive | Pause and put the room away. Restore brings it back paused with the same sessions and files. |

After 12 turn starts without a new human message, answer or room resume, further automatic dispatch waits for you. This bounds a chain of handoffs. A single turn can still use many tools or a large amount of context.

## Decisions, permissions and failures

A **Needs you** question is a request for input. Answer inline or reply to the asker. A provider permission request is a separate decision. Read the operation and its arguments before choosing **Allow once** or **Decline**. The CLI’s own settings control which operations reach the prompt.

After a failed resume, lost host or interrupted server, inspect the files and inbox before retrying. A failed turn may already have written files or posted a message. The failed participant pauses and retains the request. Retry continues the original session when available. If that session has disappeared, add a new participant explicitly, give it the relevant history, and bench the old one.

A disconnected machine’s queued mail waits for that machine. Reconnecting can start pending work in running rooms. Pause a room before disconnecting if you want to review its inboxes first.

## Keyboard

| Key | Action |
| --- | --- |
| `/` | Focus the composer |
| `Enter` · `Shift+Enter` | Send · new line |
| `↑` `↓` · `Tab` | Navigate and accept an address suggestion |
| `Ctrl+K` or `⌘K` | Search room names and messages in the current room |
| `Alt+N` | Create a room |
| `?` | Open the guide or start a fresh example |
| `Esc` | Close a menu or dialog |
