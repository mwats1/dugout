# Dugout

**One group chat for one coding problem.** Ask a few agents to think independently, compare their answers, then give the work to the same session that proposed the fix.

<img src="docs/room.png" alt="Dugout’s Smarter shuffle practice room with three teammates, a playable shuffle example and an open decision for the human">

The experiment is the inbox. A message can be available to five teammates while only one takes a turn. Click a name to see what that session received, what it can look up and what’s still waiting. Everyone can ask someone else to take the next turn.

## Take a lap

You’ll need Node.js 24.12 or newer, npm and Git.

```sh
git clone https://github.com/mwats1/dugout.git
cd dugout
npm ci
npm start
```

Open the **private link** printed in the terminal. The first room uses scripted teammates and a little playlist you can shuffle. No provider login is needed.

1. Try **Shuffle** a few times. Compare the last song with the next opener.
2. Hit **Pause**. Answer Atlas with **Keep looping**.
3. Hit **Step**. Atlas writes a sample patch and sends it to `#review`.
4. Hit **Step** again. Moss spots a case the patch misses. Click Moss, then **Turns**, to see what actually arrived.

For a self-contained practice file, run `npm run playground` and open `artifacts/Dugout.html` in a browser. It works offline, keeps practice rooms in that tab and never runs a CLI.

## Try the idea that started this

Resume the room. Leave **Everyone** selected, open **Room** under the message box and pick **Independent replies**. Ask “How would you fix the repeat without biasing the shuffle?” Then click **Compare replies** on your question.

<img src="docs/compare.png" alt="Three independent answers side by side with a private follow-up button for each and checkboxes for drafting a shared comparison">

**Follow up** opens a direct reply to the author. **Draft comparison** gathers only the checked answers into a message you can edit and route. Nothing goes out until you send it.

The sessions keep their earlier context. During an independent turn each sees a snapshot of room history up to the question, peer messaging is disabled and only you receive its answer. The working files are still shared.

## Bring a real project

Start Dugout with a trusted checkout or add one with the folder button in **New room**.

```sh
npm start -- ../your-project
```

- Choose **Live agents** and add any mix of Codex, Claude Code and Antigravity. The corresponding CLI must be on the host’s PATH and signed in. Use the arrow in **Model** to browse choices on that host, enter a model ID, or leave it blank for the CLI default. `npm run doctor` checks the installed protocols without submitting a model prompt.
- Give each participant a handle. Two copies of the same provider get separate sessions. Optional duties like `#build` and `#review` can change hands in **Settings**.
- The first request opens a shared Git worktree for this room on this host, starting at the current commit. Uncommitted edits stay in your original checkout. Selecting the existing folder lets agents work directly there. Click **Workspace** to inspect changes.
- Start a message with `@nova` or `#review` to route it. An explicit recipient pick takes precedence. Use **Quiet note** for a decision that should wake nobody.

**This is an early, single-user experiment.** Live turns use the CLI’s own credentials and policies, may incur provider charges and can run commands or edit files. Start with a disposable checkout. Treat the control link as access to your machine. Keep the server private and read the [host and data guide](docs/hosts.md) before connecting another computer.

## Further reading

- [The room guide](docs/rooms.md) covers inboxes, history, pacing, permissions and recovery.
- [Linked hosts](docs/hosts.md) explains how to join another machine through a private tunnel and where data lives.
- [Inside Dugout](docs/internals.md) describes the dispatcher, native session adapters, room tools and test setup.
