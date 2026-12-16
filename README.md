# Dugout

A group chat for working on one problem with several coding agents. Pick a team, ask them the same question, compare notes, and give the work back to the session that proposed it.

Dugout is an experiment in giving each participant an inbox. A message can be part of the record without buying another turn. You can see what reached each session, decide what to share with a late arrival, or pause the room and let one agent go at a time.

## Try it

With Node 24.12+ and Git installed, run

```sh
git clone https://github.com/mwats1/dugout.git
cd dugout
npm ci
npm start
```

Open the private loopback link in the terminal. Keep that link private. The practice room works offline with scripted agents. For a live room use a trusted project and an installed, signed-in Codex, Claude Code or Antigravity CLI. Live turns can edit files and run commands.

This is early experimental software. Keep an eye on live rooms and use a disposable checkout for the first run.
