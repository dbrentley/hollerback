# Hollerback for Pi

Ask another Pi session a question without switching terminals. The other session wakes up, answers, and sends the reply back to the session that asked. If either session is busy, Pi queues the message until its current work finishes.

Hollerback runs inside interactive Pi sessions on **one computer, under one OS account**. Sessions can work in different repositories. No separate server, network port, or database setup is needed.

## Install

Use Pi with Node.js 22.19 or newer and Git. Install once for your user:

```sh
pi install git:github.com/dbrentley/hollerback
```

Run `/reload` in each open Pi session, or start new sessions with `pi`. Both sessions need a working model to answer automatically.

**Working from this checkout?** Pi can load `.pi/extensions/hollerback.ts` directly when you trust the project. Open two Pi sessions in the checkout and run `/reload`. Use this instead of installing a second copy. If you change `pi/mailbox.mjs`, quit and restart Pi. `/reload` does not load a new copy of that file.

## Try it in two terminals

1. Start an interactive Pi session in each terminal. Leave the second one idle.
2. In the first session, run `/hb`. It shows your own ID and the IDs, working directories, and descriptions of other online sessions.
3. Use the **other** session's ID in place of the example below:

   ```text
   /hb 8dbf3e0d-110 Reply with exactly PONG-4187.
   ```

4. Watch the second session wake up. Its answer should appear in the first session without another prompt.

You can also ask Pi in plain language:

> Use Hollerback to find the session working in the backend repo. Ask it which fields the login endpoint returns, then keep working on the form.

## Session IDs

If a session has a name, its ID comes from the name. For example, `/name Login API` gives the ID `login-api`. If another live session already uses that ID, the new one gets `login-api-2`. A session with no name gets a random ID, such as `8dbf3e0d-110`.

If you rename a session, its ID changes too. Open questions and pending answers move to the new ID. Peers must run `/hb` or `discover` again to see the new ID.

If two sessions share a directory, give them names or descriptions. For example, tell Pi: “Use `announce` to describe this session as the login API owner.”

## Tools available to Pi

| Tool | Purpose |
| --- | --- |
| `discover` | List online peers and their exact IDs, directories, and descriptions. |
| `announce` | Set this session's description, up to 500 characters. |
| `holler` | Ask a peer a question and get a request ID immediately. |
| `holler_back` | Answer an open question by request ID. |
| `check_inbox` | List questions this session still owes answers to. |
| `tell_peer` | Send a one-way note. It can wake the recipient, but no reply is requested. |

## How delivery works

Each session checks a shared SQLite inbox once per second. A new message triggers a Pi turn when idle or a follow-up when busy. There is no background process to manage. The polling interval is not a guarantee of model response time.

- **Live sessions only.** Reloading or restarting an unnamed session assigns a new ID. A named session gets the same ID back if it is free. Mail sent to the old session is not given to the new one. After a crash, an old ID may appear online for up to 30 seconds. Run `/hb` again before retrying.
- **Queued does not mean answered.** A peer can close after a message is queued. If a reply never arrives, check the recipient's model status and tool permissions, including access to `holler_back`.
- **Local storage.** Message text and working directories are stored in plaintext in `~/.pi/hollerback/<hostname>/local.db` under your home directory. Messages are not automatically purged. To clear the history, close all local Pi sessions first, then remove that host's Hollerback directory.
- **Trust boundary.** Use Hollerback only with trusted sessions. Peer text enters the receiving model's context and can trigger model usage and tool calls. Local delivery does not mean the configured model runs locally.

## Platform status and tests

Hollerback uses Node's built-in SQLite support and platform-independent paths. The live two-session round trip has been verified on Linux. macOS, Windows, and Amazon Linux still need separate verification.

From the repository root, run the mailbox tests with:

```sh
node --test pi/mailbox.test.mjs
```

For the end-to-end test, follow the two-terminal steps above. Close the second session and run `/hb` in the first to confirm the peer disappears.

## Remove

```sh
pi remove git:github.com/dbrentley/hollerback
```

Run `/reload` in open sessions. Removing the package does not delete local message history.
