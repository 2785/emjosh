# Changelog

Changes Emjosh makes on top of [Emdash](https://github.com/generalaction/emdash), by release.
Upstream Emdash changes are not listed.

## 0.1.61 — unreleased

- After a restart, agents that were waiting on a background task are told to start it again, as
  agents that were mid-turn are told to keep going.
- Event sources (Settings → Integrations): a script of yours reports what happens to merge and
  pull requests, and Emjosh stops polling the repositories it covers.
- Workspaces can watch a request, and its failed pipelines, comments, reviews and merge are typed
  into the agent's chat, as are pushes by other people. Requests an agent opens are watched by
  default.
- Agents can read how to write an event source (`event_source_guide`), and a source that stops
  hands its repositories back to polling.
- The sidebar and overview show a workspace's open MRs, or just the newest merged one when none
  are open. They showed every MR it ever had.
- A workspace no longer picks up MRs from commands that only mention creating one, such as a
  search. Existing links are rebuilt from the chat history.

## 0.1.60 — unreleased

- Each workspace's MRs show as icons with their state; hover for the name (`api!12`), click to
  open it. GitLab MRs behind an SSH host alias are now recognised.
- The overview can archive or park a workspace whose work has landed, and agents archive their
  own workspace once they're clearly done.
- The overview no longer asks about a workspace whose agent is still working on it.
- A workspace shows every MR its agent opened, including ones in other repositories. It showed
  only the MR for its own branch.
- An agent posting a message to an archived workspace now gets an error. It was told the message
  was sent, but nothing received it.

## 0.1.59 — unreleased

- The web app (PWA) loads far less. It downloaded the whole agent-session list once per
  workspace (tens of MB); it now subscribes once per host. The app's files and the connection are
  compressed.
- On a computer with another paired, the web app now loads that computer's conversations too, and
  two computers paired with each other no longer list each other's copies of their own projects.
- Clicking a link no longer opens it twice in the browser while the overview window is open. Every
  window heard the "open this link" request and acted on it.
- Messages between workspaces go into the agent's running turn instead of waiting in its queue.
  Initiative messages already asked for that, but a turn the agent started itself (background work
  finishing, for example) only queued them; steering now reaches those turns too. `send_to_workspace`
  and messages from another computer steer by default, as the tool says. When an initiative
  delivery still has to queue (the agent takes no steering), the log says so.
- Agents are told how to use a site that needs the user's login (a staging or dev UI): open it in
  the browser tools, and if it shows a login page call `browser_show` and ask the user to sign in
  once; the agent profile keeps the session.

## 0.1.58 — unreleased

- Agents are told that the chat shows images: saving one as a file and linking or embedding it in a
  message (`![alt](file.png)`) shows it inline, for `.png`, `.jpg`, `.gif`, `.webp`, `.svg` and
  `.bmp`. Before, nothing told them, so they described images or pasted SVG source.
- An Overview window (the dashboard button beside the sidebar's sort menu) shows every workspace
  on every computer in three columns. "Needs you" lists, regardless of initiative, what is waiting
  for you, errored, in merge conflict, failing checks, with changes requested, finished but not
  looked at, with its review done but the workspace still open, or ready to merge, under a heading
  for each so a reason isn't repeated on every card. "Initiatives" shows each with its lead and
  first five workspaces, and "Workspaces" the standalone ones, working first. Cards show the
  agent's logo (the default agent's too), the initiative lead crown and alias, account dots, the
  agent status, project, last activity, lines changed, and pull requests with checks and review
  state. Clicking a card opens that workspace in the main window.
- Looking at a finished workspace clears its "finished, not looked at" marker in every window.
  Opening it only told the database, so a second window that was already open (the overview)
  kept showing it as unseen until restarted.
- An archived workspace receives nothing. Initiative messages (a lead's decision broadcast, the
  user's posts, direct messages) were still pushed into archived members' chats, restarting them;
  they now skip them, and `send_to_workspace`, `update_workspace_settings` and
  `add_workspace_agent` (and messages from another computer) refuse an archived workspace with a
  note to unarchive it first.
- Banners are merged when a flood of agents finish together: the first three show as they come,
  and the rest within the next seconds become one ("9 agents finished working", naming the first
  three) instead of one banner each, here and on paired devices.
- Initiative leads are told that a decision or blocked broadcast starts a turn in every member,
  finished ones included, and to address it to the workspaces it concerns.
- Notification sounds are rate-limited: when many agents finish together (a dozen at once is
  common with an initiative) the completion sound plays at most once every 6 seconds, and the
  attention sound once every 3, instead of once per workspace.


## 0.1.56 — unreleased

- "Check for Updates…" → "Reload Now" now loads the new version. Reload only knew about a staged
  build it had seen on its poll (every 3 seconds), so clicking Reload Now right after the check
  finished downloading reopened the old version; the sidebar button worked because by then the
  poll had caught up. Reload now looks at the stage itself before restarting, and a failed
  reload from that dialog is reported instead of silently doing nothing.

## 0.1.55 — unreleased

- A paired computer's pinned workspaces are listed first in its sidebar section and are never
  hidden behind "Show more". On this computer a pinned workspace lives in the Pinned section, out
  of the paginated list; on a paired computer it sat in that list, sorted by its (often old)
  creation or activity time, so a long-lived pinned workspace could end up past the cut-off and
  look missing.

## 0.1.54 — unreleased

- A paired computer's workspace that is open there no longer goes missing here or holds up the
  task list. Its "workspace is open" marker made this window try to open that workspace the moment
  the list loaded, which could stall every later update of the project's tasks, so the list looked
  out of date and that workspace never appeared. The marker is no longer passed on; opening the
  task from the sidebar provisions it as usual.
- Requests to a paired computer that fail are written to the log (`Paired computer request
  failed`, with the computer, the call and the error).

## 0.1.53 — unreleased

- Images, SVGs and PDFs open. Previews read only the first 200 KB of a file, so almost any image or
  PDF showed "Could not load" (locally and on a paired computer); they now read up to 32 MB.
- Chat previews image files inline: a link or image in a message that points at a `.png`, `.jpg`,
  `.gif`, `.webp`, `.svg` or `.bmp` file (a path in the workspace, a URL or a data URL) is shown
  below its paragraph, and clicking the preview opens the viewer. On a paired computer the image
  is read from that computer.

## 0.1.52 — unreleased

- A paired computer's projects and workspaces now have their own section in the sidebar, under a
  header in that computer's colour with its name, in every grouping (by project, by initiative, or
  one flat list). Its pinned workspaces stay in its section instead of this computer's Pinned list,
  and the project list is labelled as this computer's.
- The new-task picker offers a paired computer's projects too (with its name on them), so a
  workspace can be started on the other computer from this window.
- Attachments and other file uploads work on a paired computer's workspaces, and file downloads
  (images, previews) stream back, instead of failing with "not supported".

## 0.1.51 — unreleased

- Other computers' workspaces show up natively in this window. Pair a computer (Settings → General →
  Other computers) and its projects appear in the project list with its name on them; its
  workspaces, chats and files then load from that computer over Tailscale instead of this
  computer's database. Requests are routed to the computer by the host or ids they name, and its
  local things are shown as living on a remote host so nothing of theirs is mistaken for this
  computer's. The paired computer needs to run 0.1.49 or later. Replaces the earlier window and
  webview views of the other computer's app. Early: expect gaps in what works on a remote
  project (anything that needs the other computer's own services, such as remote machine
  management or file uploads).

- Queued messages are no longer lost when the agent exits. Messages the agent never received come
  back into the message box, after anything already typed there, with a notice.
- On Windows, the first prompt now reaches agents started through `cmd.exe` exactly as written
  (including `%`, quotes, `^`, `!`, line breaks and non-English text); long or unsafe prompts are
  passed as a file the agent is told to read.
- Fixes ported from upstream: deleting a worktree whose earlier removal failed now finishes the
  job, and refuses a leftover folder that holds other Git data; branch names and paths reach Git
  unchanged; telemetry shuts down before the database closes; pull request search treats `_` and
  `%` literally; Qwen's HTTP MCP settings are kept when saving.

## 0.1.50 — 2026-12-08

- Remote machines work in Emjosh. Settings → Machines (add a machine by SSH, e.g. over Tailscale)
  installs a workspace server on it from Emjosh's own builds, and its projects, chats, terminals and
  files then run natively in this window as their own group, not in a second window. The builds are
  served from the `workspace-server-dist` branch (`apps/workspace-server/scripts/publish-branch.sh`
  publishes them; currently macOS Apple silicon). The nested window onto another computer's app and
  its sidebar box are gone; pairing under Other computers stays for agent messages and file copies.

- Agent chat fixes ported from upstream. A permission request that arrives while a turn is being
  stopped is answered as cancelled, so Stop no longer leaves the agent waiting forever; pending
  permission requests are cleared when a turn ends; Stop on an agent's own turn keeps the queue
  going; and a new chat can no longer take over a chat that is still loading. A chat load that a
  provider replays under a different session id now fails with Retry instead of rebinding.

- Stability and speed fixes ported from upstream. File watching starts faster on large folders (on
  Linux) and one slow or hung watch no longer fails the others; terminal and agent sessions no
  longer act on a stale process after a restart or exit; arguments and scripts reach each shell
  unchanged; and log redaction is linear-time and covers structured fields, so secrets in logs
  stay hidden and a huge log line can no longer stall the app.

## 0.1.49 — 2026-12-08

- Other computers. Pair this Emjosh with another one over Tailscale (Settings → General → Other
  computers: its address and the code from its Remote control settings). The other computer's
  workspaces show in the sidebar in a box of their own colour and name, with "this computer (name)"
  labelling your own; "Open" gives a window onto its whole app, framed in that colour with its name
  on top. Agents get `list_computers`, `list_remote_workspaces`, `send_to_remote_workspace` (the
  message arrives marked as coming from a named workspace on a named computer) and
  `send_file_to_computer` / `fetch_file_from_computer`, which copy files like scp (default
  `~/Emjosh Transfers`; home and temp folders only, never credential folders, and symlinks are
  resolved first). Pair both ways for both directions. The remote-control server gained
  bearer-token `/api/peer/*` routes for this; the device cookie doesn't work on them.
- Chat shows images and PDFs. A markdown image alone on a line (`![chart](/path/chart.png)`, a URL,
  or a data URL) renders as a preview and opens in the viewer; PDFs open in the editor.

- Agents no longer refuse each other. A workspace that got a message from another workspace (a meta
  workspace relaying you, a lead, a member) could decline it because "the user didn't type it". The
  messages were labelled "not typed by the user" / "weigh it accordingly", and the agents had no
  rule for them. They now say they come from the user's own agents, delivered by Emjosh, and every
  agent's instructions explain the trust: a message from another workspace can't be forged by web
  pages, files or tool output, so treat it like a colleague acting for the user; stay careful only
  for destructive or irreversible things the user hasn't directed, or when it contradicts what the
  user said directly. Running chats pick the new instructions up when their session restarts.

- Initiative leads and the agents they brief are told what to do less and what matters more. The lead's
  first message now gives the goal, who asked, and how the initiative works (members report with
  `post_message`; keep turns short; no code changes or merging from the lead) and asks for as few
  workspaces as the goal needs, with in-context subagents for research. The instructions every agent
  gets say to brief another agent like a capable colleague: the goal and why, the constraints,
  context as pointers, and how to reach back, leaving what to do and how to the agent instead of
  numbered steps.
- `create_workspace` no longer swallows a bad request: an unknown agent is rejected with the list of
  agents, an unknown setting or value with what the agent offers (checked against what it has
  reported), and the result says what the agent was started with. Agents now start in bypass mode
  (the agent's own equivalent) unless the caller names a mode. New `agent_options` lists each agent's
  models, efforts and modes, with a `match` filter, so "gemini neon" can be turned into Antigravity
  and `gemini-4-neon`.

- Initiatives in the sidebar now sort by their latest activity, newest first, without jumping around:
  an initiative only passes its neighbour when its latest activity is more than an hour newer. The
  order is kept while the app runs and starts newest-first after a restart.

- Related reviews on workspaces. `list_workspaces` and `workspace_digest` now carry `reviews`: every
  pull request (GitHub) and merge request (GitLab) the app found for a workspace's branch, split by
  provider, each with repository, number, URL, title, state, reviewers' verdict, checks or pipeline
  status, and when it was last updated and refreshed. The digest flags a workspace whose reviews are
  all merged or closed but is still open (`done-but-open`), an open review with no activity for 3+
  days (`review-idle`), and failing checks (`checks-failing`).
- GitLab merge requests were always null because no GitLab account was connected: the app already
  syncs GitLab, but only with credentials. *Settings, Integrations, GitLab* now has **Import from
  glab**, which connects the GitLab hosts your `glab` CLI is logged in to, using the personal access
  token it holds (a host whose token glab keeps in a keyring is skipped).

- `create_workspace` takes `inPlace`: the workspace runs in the project folder itself, with no new git
  worktree or branch, and the folder needn't be a repository with commits. For workspaces that don't
  change code, such as a meta workspace that watches the others.

- New `workspace_digest` tool: where every open workspace stands, most pressing first, with the end
  of its last report and why it needs a look (stuck on an approval for 10+ minutes, waiting for
  approval, last turn errored, finished with an unread result, pull request merged but still open,
  untouched for 3+ days). It is the basis for a "meta" workspace that tells you what to look at and
  relays your decisions to the other workspaces and leads.

- Workspaces running under a non-default agent account get a coloured dot in the sidebar (one per
  account, with a tooltip such as "Claude: personal"). Each account has its own stable colour,
  which also shows next to it in Settings, Agents, Accounts and in the new-workspace account picker.
  Workspaces on default logins show nothing.
  Hovering any account dot says which account it is and that usage bills to that login. The
  account picker shows the chosen account's name (it showed a raw `__default__`).

- Agent accounts, so usage bills to the login you pick. An agent can have several accounts
  (a work Claude beside a personal one); each is its own environment applied to that agent's
  process, with its own home folder (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`, and so on) for agents that
  have one. A chat runs under the account chosen when it was created; the default login is
  unchanged. Agents pick accounts too: `create_workspace` and `add_workspace_agent` take
  `account`, a workspace inherits its creator's account when it runs the same agent, and
  `agent_accounts` lists them.
  Add accounts under Settings, Agents, an agent's *Accounts*, sign in to one with its *Log in*
  button (or copy the equivalent terminal command), and pick one in the new-workspace dialog (chat
  conversations only).
  Chats started by an agent (`create_workspace`, `send_to_workspace`) now also run with the agent's
  own environment settings, which they ignored before.
  Claude processes no longer inherit Vertex, Bedrock, API-key, gateway or model-override variables
  from your shell: Emjosh blanks them, and they only apply when set on the agent's settings or an
  account. Vertex is now an explicit choice, *Use Vertex AI* (GCP project and region) in Claude's
  advanced settings and on each Claude account, so a work Vertex setup in your shell can't
  override a personal login. A Claude that relied on shell variables for Vertex needs that switch
  (settings in `~/.claude/settings.json` still apply to the default login).

- `send_to_workspace`, `update_workspace_settings`, `stop_workspace`, `add_workspace_agent` and
  `pin_workspaces` no longer report success when the app refused the request. A message to a
  workspace whose agent wasn't running used to answer "sent" and go nowhere. A closed chat is now
  started (resumed) first, so sending and changing its model, effort or permission mode work;
  `stop_workspace` skips chats with nothing running; `workspace_settings` says when a chat isn't
  running and so can't list its options.

- Tables in chat wrap their cells by default when they're wider than the chat, instead of scrolling
  sideways until you press *Wrap*. The button is now *Stop wrapping* (and back to *Wrap cells*) for
  the tables where you'd rather scroll. Tables that already fit are unchanged.

## 0.1.38 — 2026-11-27

- A reinstall or update now clears a recorded crash loop. The crash-loop guard keeps its count
  in the user data folder, which a reinstall doesn't touch, so after one broken install the fixed
  one still opened recovery straight away, showing the old error without trying to start. The
  count is now tied to the install that failed (version and when the executable was written), so
  a different install starts clean. If you're stuck in recovery on an older build, delete
  `boot-state.json` from the data folder (`%APPDATA%\emjosh` on Windows,
  `~/Library/Application Support/Emjosh` on macOS, `~/.config/emjosh` on Linux).

## 0.1.37 — 2026-11-27

- Windows: *Reload · new build* now starts its helper properly. It used to launch PowerShell
  detached, which on Windows has no console, so the helper exited without running: Emjosh quit
  and neither installed the update nor reopened. The helper now starts through a short-lived
  PowerShell (`Start-Process`) and logs to `reload.log` and `reload.err.log` in
  `%LOCALAPPDATA%\emjosh\Cache`. If it can't start, Emjosh stays open. The old launcher is in
  the installed app, so Windows installs need this release's installer run by hand once; Reload
  works from this version on. The silent-install step itself hasn't been run on Windows.
- `create_workspace` takes `options` (model, effort, permission mode, by the agent's option ids),
  so an agent or lead asked for "Antigravity on Neon, high effort" or "Opus 5.5" can start the
  workspace that way. Before, only the agent could be chosen, and the workspace came up on the
  caller's model and effort or the agent's saved defaults.
- New `emjosh` MCP tools for what you do in a workspace's chat from the app: `workspace_settings`
  and `update_workspace_settings` (model, effort, permission mode, optionally as the agent's new
  default), `send_to_workspace` (placement auto/queue/steer/interrupt), `stop_workspace`,
  `add_workspace_agent` (the new-chat button) and `pin_workspaces`. An agent can't change its own
  permission mode or message or stop itself; messages arrive marked as sent by the other
  workspace. The rest of the app stays reachable through the app API.
- Agents can browse the web without any extra tool: the `emjosh` MCP server has `browser_open`,
  `browser_snapshot`, `browser_screenshot`, `browser_click`, `browser_type`, `browser_select`,
  `browser_press`, `browser_scroll`, `browser_wait_for`, `browser_console`, `browser_navigate`,
  `browser_pages`, `browser_show` and `browser_close`. Pages are hidden windows owned by the
  workspace, so they keep working while another workspace is on screen. They use a separate
  *Agent* browser profile (signed out of your own accounts), only open http(s) pages, and close
  after 30 idle minutes. `browser_show` pops a page up so you can watch or sign in.
- Antigravity's *Bypass permissions* mode now sticks. It used to switch itself off whenever
  Antigravity changed its own mode (for example into plan mode and back to auto), leaving the
  chat in plain auto and asking you to approve commands such as a staging `curl`. Bypass now pauses
  while Antigravity is out of auto and resumes when it returns; only picking another mode turns it off.
- With a window frame color set, the settings and project pages leave a gap below the title bar
  instead of starting flush against it, so the search box and headings are no longer jammed against
  the colored frame.
- An initiative lead is no longer woken when a member waits for your approval. The app already
  notifies you, so the lead only repeated it. Members stopping with an error still wake the lead,
  and approval waits stay visible in `list_workspaces`.

## 0.1.31 — 2026-11-27

- New app icon and mark: a mint lowercase j with a white dot on a dark rounded square. It is used
  for the app and installer icons, the tray (macOS menu bar glyph included), the boot splash, and
  the welcome, home and empty-pane marks.

## 0.1.30 — 2026-11-27

Removes the remaining Emdash branding:

- New worktrees go under `~/emjosh/worktrees` and new clones under `~/emjosh/repositories`; the
  default branch prefix is `emjosh`. Existing worktrees, repositories and prefixes are untouched.
- The Windows and Linux tray icon, the dev dock/window icon, the boot splash, the welcome screen
  and the home and empty-pane marks all use the Emjosh mark. The Emdash artwork is deleted, and
  the stable and canary installer configs use the Emjosh icons.

## 0.1.29 — 2026-11-27

- The "Waiting on a command" notice now waits the full 20 seconds before it shows. A clock bug made
  it appear straight away for any command in a chat that had been open a while, so short commands
  flashed it.

## 0.1.28 — 2026-11-27

Fixes taken from upstream Emdash since we forked (the rest of upstream, such as the 2.0 waitlist
card and the dependency bumps, is deliberately not taken):

- Worktree changes rescan only the changed worktree instead of all of them, which matters with
  many worktrees.
- SSH connections turn off Nagle's algorithm, which cuts latency on interactive sessions.
- The packaged app resolves `ssh2` through its real entry, a fix for packaged (notably Windows)
  builds.
- The legacy v0 import runs in one synchronous transaction.

## 0.1.27 — 2026-11-26

- When an agent's turn is waiting on a shell command that has run for 20 seconds or more, the chat
  box shows the command and how long it has run, with a Stop button. (Antigravity keeps a turn
  open while its command runs, so a command stuck on a prompt looked like an agent still working.)
- Initiative messages no longer wait for a busy agent's turn to end (or sit in a ten-minute hold).
  After the short batching delay they go into the running turn when the agent supports steering
  (Claude, Codex and Antigravity do); if not, they queue and run together when the turn ends.
  Nothing is cancelled.
- Linux: the projects and settings views no longer show two title bars (a plain one was stacked on
  top of their own).
- Linux under a tiling window manager (sway, i3, Hyprland, niri and similar; detected from the
  session) the app no longer draws its own minimize/maximize/close buttons. Set
  `EMJOSH_WINDOW_CONTROLS=always` or `never` to override.

## 0.1.26 — 2026-11-26

- Antigravity: a message sent while it is working now steers the running turn instead of
  cancelling it.
- The live "Thinking" preview grows to fit the text (up to about 240 px) instead of showing three
  lines.
- Phone: workspace times show how long ago the work really happened (database times were read in
  the wrong time zone, so rows said "now" for hours) and sort correctly; the chat box keeps its
  attach, usage and send buttons on screen on a narrow screen, with the model and mode selectors
  wrapping.
- `create_workspace` checks the initiative and label before starting anything, so a stale id no
  longer leaves a running workspace behind an error (which made agents retry into duplicates). If
  joining the initiative fails afterwards, the error says the workspace exists.
- `create_workspace` works in a repository without a git remote (it no longer tries to publish the
  branch) and passes on the real reason when provisioning fails.

## 0.1.25 — 2026-11-26

- The app database can no longer be wiped by the import step. The import refuses to clear a
  database that already has projects or tasks, an empty `emdash.db` placeholder no longer counts as
  something to import, a database that already has data is marked as not needing the import, and
  the personal build never offers it.
- The app database is copied to a `backups` folder beside it before startup migrations (at most
  every six hours, keeping the last 14), and before any import that is allowed to replace data.
- Starting a Claude terminal chat with a prompt that begins with `@name` (or contains text that
  looks like a flag value) no longer fails with "name too long"; the prompt now goes after `--`.

## 0.1.24 — 2026-11-25

- Find a workspace from free text: Cmd+Shift+K or "Find Workspace" opens a search that matches
  names, branches, PR/MR URLs and numbers, ids, ticket ids, projects and initiatives instantly,
  archived workspaces included (unarchiving asks first). When that isn't enough, "Ask an agent"
  runs a quick read-only search through workspaces, initiative feeds and chats, and lists several
  ranked matches with a reason each, favouring active and recent workspaces. It shows its steps and
  elapsed time and can be cancelled.
- Cmd+K offers "Ask an agent to find …" for URLs, PR numbers, tickets and longer descriptions, and
  shows instant workspace matches (PR, branch, id, ticket, archived) inline.
- Agents name workspaces as links (`emjosh://workspace/<id>`). Chats show them as chips with a
  tooltip (name, project, status) that open the workspace, asking before unarchiving. Links to
  unknown workspaces show as plain text. Links that aren't web or workspace links no longer open a
  blank window.
- Initiative workspaces get short labels, shown in the sidebar and the initiative feed; labels in
  feed messages open the workspace.
- A new Agent CLIs settings page shows the installed version of each agent CLI and updates them.
- Packaging fails when the packaged app lacks the native SQLite module, instead of producing an
  app that can't start.

## 0.1.23 — 2026-11-25

- A Claude chat whose turn has ended while background shell commands or background agents it
  started are still running shows a new "Waiting on background work" status (a slowly turning
  dashed ring) instead of done. It turns into done when the work finishes. Work with no reported
  end clears after an hour. These chats don't get an automatic "keep going" after a restart.
- The initiative lead is no longer asked to fold workspaces whose branch is already merged into
  its base.

## 0.1.22 — 2026-11-25

- A message to the initiative lead sent without a kind now wakes the lead, so agents whose
  sessions started before kinds existed still get their reports through. Only messages marked fyi
  stay quiet.
- The initiative feed labels the app's own events "Emjosh" instead of "You".

## 0.1.21 — 2026-11-25

Antigravity and Codex:
- Antigravity chats now run as structured chats with the emjosh tools. Their model, thinking level
  and mode lists come from the Antigravity CLI.
- Antigravity follows Emjosh's workspace instructions (renaming the workspace, initiative messages).
- Antigravity shows working and done correctly, including when it wakes itself up for background
  work.
- Antigravity has a "Bypass permissions" mode with no approval prompts. In Auto mode, emjosh tools no
  longer ask.
- Antigravity works with Google sign-in, gcloud credentials (`AGY_ADC_AUTH=true`) or a Gemini API key.
- Codex: the chat stays "working" through /goal and other work Codex starts on its own, and says done
  once at the end.
- Codex: new chats follow Emjosh's workspace instructions.
- Codex: full access now applies to work Codex starts on its own, so emjosh tools and goal steps no
  longer ask for approval.
- Codex: the model list matches the installed Codex CLI.
- The sidebar shows a small agent logo next to workspaces that run an agent other than your default
  (e.g. Codex or Antigravity). Workspaces on the default agent stay unmarked; changing the default
  agent in Settings changes which workspaces show one.

Restarts and environment:
- Chat agents that were working when Emjosh quit, reloaded or crashed now get an automatic "keep
  going" message when the app comes back, so they pick up where they left off. Turn it off with
  "Keep agents going after a restart" under Settings > General > Preferences.
- Editors and tools opened from Emjosh (e.g. Open in Zed) get your shell environment, so
  NODE_ENV=production no longer leaks into their terminals and breaks hot reload.
- Agents no longer see ELECTRON_RUN_AS_NODE=1 in their shells.

Initiatives:
- Initiative workspaces can depend on each other: the lead records the order with
  set_workspace_dependencies, and the sidebar numbers the workspaces involved and shows what each is
  waiting on.
- Dependencies clear themselves when the workspace they point at is archived or already part of the
  dependent's branch. When one only looks done (PR merged, branch merged, marked done), the lead is
  asked.
- Workspaces can be marked done from the sidebar menu or with mark_workspace_done.
- When one workspace's branch is contained in another's, the lead is told and can fold them with
  merge_workspaces: the folded workspace hands over a summary of its context and is archived.
- Workspaces in the middle of a rebase or merge are left alone until their branch is checked out
  again.
- Initiative leads are only woken for what needs them: members' done, blocked and decision messages,
  the user's posts, and members waiting for approval or stopped with an error. Status events and fyi
  messages are kept for read_messages and list_workspaces.
- Messages that do wake an agent arrive bundled into one prompt instead of one turn each, and wait
  while the agent is mid-turn.
- In the chat, turns that only handle initiative activity collapse into an expandable "Initiative
  activity (N)" row; the agent's reply to the user stays visible.

Also:
- Windows copies now update themselves: Emjosh downloads new releases and installs them when you
  click Reload. Install this release by hand once.
- App API: reading live app state (such as a conversation's session state and pending approvals)
  works.

## 0.1.20 — 2026-11-23

- Fixed the gap before inline code, links and mentions in chat (and lines wrapping early).

## 0.1.19 — 2026-11-19

- Agents can unarchive workspaces.
- Agents can do anything the app's UI can through Emjosh's MCP tools: settings, automations,
  MCP servers, skills, the prompt library, project settings, conversations, terminals and more
  (`app_api_list`, `app_api_describe`, `app_api_call`, `app_api_read`).

## 0.1.18 — 2026-11-18

- Fixed workspaces left spinning after their background agents had finished.

## 0.1.17 — 2026-11-17

- Remote control: use Emjosh from your phone or another computer over Tailscale, with push
  notifications when workspaces finish or need you, and a dedicated phone layout.
- Copying from chat keeps formatting (lists, code, emphasis) when pasted into Slack or docs,
  and code keeps its line breaks; dragging past the text no longer jumps the selection.
- Tables get copy and wrap buttons; diagrams get a copy button.
- Settings for chat width and wrapping code blocks.
- Deleting an image's pill from a message removes the image.
- New Task opens with the cursor in the prompt; the name field is gone (agents name
  workspaces).
- The window reopens where it was left.

## 0.1.16 — 2026-11-10

- Much faster typing, scrolling and switching with many workspaces: the main process no
  longer re-checks every workspace on each change, PR badges and the composer re-render far
  less, and syntax highlighting can no longer stall the window.
- Chats show their saved history instantly while the agent session starts.
- The sidebar shows each project's 15 most recent workspaces, with *Show more*; active ones
  always stay listed. Initiatives list all their members.
- Faster launch: smaller renderer bundle, automations start after the window.
- *Record UI Performance Profile* (command palette) writes a report of what is slow.

## 0.1.15 — 2026-11-10

- Fixed workspaces stuck as running after Claude worked on its own (e.g. after a background
  task), and messages delivered then never being answered.

## 0.1.14 — 2026-11-10

- Messages queued during a turn go to the agent together, as one message.

## 0.1.13 — 2026-11-10

- Initiatives get a dedicated lead workspace that only orchestrates; it hears everything,
  and everyone hears its broadcasts. The lead heads its initiative in the sidebar.
- Workspaces agents create start with the creating chat's permission mode.

## 0.1.12 — 2026-11-10

- Fixed workspaces stuck as running when a background agent finished mid-turn.

## 0.1.11 — 2026-11-09

- Initiative messaging is opt-in: workspaces subscribe to the broadcasts and status events
  they need.

## 0.1.10 — 2026-11-09

- Agents can add, clone, rename and remove projects.

## 0.1.9 — 2026-11-09

- Paste screenshots into the New Task dialog; Enter creates the task (configurable).
- Agents name workspaces in plain words.

## 0.1.8 — 2026-11-07

- Windows x64 installer.
- Notifications only while Emjosh is in the background (default).

## 0.1.7 — 2026-11-05

- Sidebar, activity badge, composer and initiative polish; LoC counts off and Steer on by
  default.

## 0.1.6 — 2026-11-05

- Intel Mac builds and updates.

## 0.1.5 — 2026-11-05

- Workspace names are plain text, not branch slugs.

## 0.1.4 — 2026-11-05

- Workspaces keep their name through follow-ups.

## 0.1.3 — 2026-11-05

- Window controls on Linux views without a title bar.

## 0.1.2 — 2026-11-05

- *Check for Updates* and the version in the sidebar.

## 0.1.1 — 2026-11-05

- The mid-turn follow-up mode is called Steer.
- Agents are told to name workspaces early, split cross-repo work into initiatives, and wait
  in the background.

## 0.1.0 — 2026-11-05

First release.

- Agents manage workspaces through an `emjosh` MCP server: list, create, rename, archive.
- Initiatives: groups of workspaces across repositories with a shared message feed.
- Steer a running agent; inline `[Image]` and `[Snippet]` references in the composer.
- Group the sidebar by project, initiative or nothing; New Task project picker.
- Its own app, data and updates on macOS (Apple silicon) and Linux; no Emdash services.
