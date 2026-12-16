# Hosts, files and trust

Dugout has one controller and any number of trusted computers. The controller runs the web app, owns the room log and schedules turns. Each host runs its own installed CLIs with local credentials. A participant always returns to the same host, session and working directory.

## One computer

From the Dugout checkout, start the controller with one or more project paths.

```sh
npm start -- ../player ../catalog
```

Without any paths, Dugout offers its working directory. You can add a local folder from the **New room** dialog. The controller remembers the paths used by existing participants. Use `--port 4419` for another port or `--empty` to skip the example when starting with an empty database.

The listener binds to `127.0.0.1`, normally on port `4417`. Open the entire printed URL, including the part after `#`. The browser puts the key in tab storage and removes the fragment from the address bar. After a restart, open the **new** terminal link or paste it into the locked screen. Stop the server with Ctrl+C.

**Treat this link like administrator access to Dugout.** Anyone with it and network access to the controller can read every room, add local folders, dispatch live work and approve provider actions on connected hosts. Keep it out of screenshots, chat messages and shared logs.

## Join a second computer

Say the controller runs on `hub` and you want an agent on `studio`. Install the same Dugout revision and run `npm ci` on both computers. Check the CLI login on the computer where that agent will actually run.

1. On the controller, leave the server running. In another terminal in the same checkout, with the same `DUGOUT_HOME`, issue a key for this host.

   ```sh
   npm start -- pair studio
   ```

   Copy the resulting host key privately to the worker. Keep the browser control link on the controller.

2. On the worker, open a private local forward to the controller. Substitute your own SSH destination. Leave this terminal open. See the [OpenSSH forwarding options](https://man.openbsd.org/ssh.1#L) for details.

   ```sh
   ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:4418:127.0.0.1:4417 user@hub
   ```

3. In another terminal on the worker, set `DUGOUT_HOST_TOKEN` without putting the value into command history. Start the host with the projects you want to offer. For PowerShell 7 use

   ```powershell
   $env:DUGOUT_HOST_TOKEN = Read-Host -MaskInput "Host key"
   npm start -- host studio ../player --connect ws://127.0.0.1:4418
   ```

   For Bash use

   ```bash
   read -r -s -p "Host key " DUGOUT_HOST_TOKEN
   export DUGOUT_HOST_TOKEN
   npm start -- host studio ../player --connect ws://127.0.0.1:4418
   ```

4. Click the host indicator at the bottom of the sidebar to confirm the connection. In a live room, **Add participant** and choose `studio` under **Host**. Send a message to the new handle. A response can reach any other participant through the room.

The worker reconnects after a dropped link. After stopping it, clear the variable with `Remove-Item Env:DUGOUT_HOST_TOKEN` in PowerShell or `unset DUGOUT_HOST_TOKEN` in Bash. Pairing the name again rotates the key for future connections. Disconnect an existing worker as well if you want to revoke its access immediately. Restarting the controller drops all current links.

Each host needs its own project checkout. **Files and Git commits do not automatically transfer between hosts.** If a teammate needs another computer’s changes, coordinate the commit and transfer through your usual Git workflow. A message can carry a commit ID or an explanation. No room tool grants a shell on a different computer.

## Opening the UI elsewhere

The same SSH forward also lets you use a browser on a trusted second device. Open `http://127.0.0.1:4418` and use the private link in the locked screen. A browser needs only the control link. A worker needs only its paired host key.

For a private HTTPS reverse proxy, set `DUGOUT_ORIGIN` on the controller to the exact origin, such as `https://dugout.example.net`, without a path. The app still listens on loopback. Preserve the Host and Authorization headers, allow WebSocket upgrades on `/host/`, and disable response buffering for `/api/watch`. Workers can use `--connect wss://dugout.example.net`. Plain `ws://` connections are accepted only for loopback addresses. Use a trusted private network with access controls. This application is designed for a single operator.

## Files and recovery

`DUGOUT_HOME` defaults to `~/.dugout`. Keep this directory private and outside your project.

| Location | What lives there |
| --- | --- |
| `rooms.sqlite` on the controller | Room events, message bodies, participants, native session IDs, workspace paths, turn activity and errors. SQLite can also create adjacent journal files. |
| `links/<name>` on the controller | A digest of the host’s random key. |
| `worktrees/<room-id>` on each host | A shared checkout made on first use for a Git project. The branch is `dugout/` followed by the first 12 characters of the room ID. |
| Provider directories on each host | The CLI’s own configuration, login material, transcripts and session state, managed by the provider. |
| Browser | Tab-scoped control key and drafts, plus a theme preference. The standalone playground also keeps its practice history in tab storage. |

The event log is plaintext. **Export Markdown** includes direct messages. A provider receives the prompts, context and tool results for its own turns, and may retain additional data. The app keeps transient previews, permission prompts and diff previews out of the event log. An agent can still include sensitive content in a message or an error.

For a backup, stop the controller and copy the private data directory. Save any uncommitted work and retain the provider sessions separately. A room log alone cannot recreate a provider session or an uncommitted checkout.

A worktree starts at the registered Git root’s committed `HEAD` when the first request opens it. All participants on that host share it. A subfolder, ordinary folder or repository with no commit uses its existing directory. A worktree helps organize edits and provides **no security boundary**. Use only trusted directories, machines and CLI installations. An agent may run project code with the privileges and environment available to its CLI.

The workspace card reads status and a bounded patch for tracked changes against `HEAD` on demand. Untracked files appear by name. Check the checkout itself for full changes, new files and commits. Archiving a room leaves the checkout in place. Review and save work first, then manage retired checkouts with [Git worktree](https://git-scm.com/docs/git-worktree). Removing the files or the CLI session can prevent future turns from resuming.
