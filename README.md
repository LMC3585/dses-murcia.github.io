# dses-murcia.github.io

## Jarvis: control your devices from your phone

A mobile-first web app, hosted on GitHub Pages at `/jarvis/`, that turns a phone into a voice
and touch controller for every device in Home Assistant, with Claude as the conversation agent.

- **Try it now:** `https://lmc3585.github.io/dses-murcia.github.io/jarvis/` runs in demo mode with sample devices.
  (The repo is owned by the `LMC3585` account, so GitHub serves it as a project site under that account, not at `dses-murcia.github.io`. Rename the repo to `lmc3585.github.io` to get the short address.)
- **Set it up for real:** follow [docs/SETUP.md](docs/SETUP.md). Everything is doable from a phone.
- **Agents, skills, goals, team sync:** [docs/AGENTS-SKILLS-GOALS.md](docs/AGENTS-SKILLS-GOALS.md).
- **Hub configs:** [hub/](hub/) has the Docker Compose file, Home Assistant snippets and an n8n workflow.

### Repo layout

```
jarvis/            the web app (no build step, ES modules straight from Pages)
  index.html         five tabs: Devices, Jarvis, Skills, Goals, Settings
  app.js             wiring and rendering
  lib/               store, ha, demo, ui, agents, skills, goals, team
  supabase/          schema.sql for the optional team workspace
hub/               configs for the always-on hub (Home Assistant + n8n)
docs/SETUP.md      step-by-step guide, phone only
docs/AGENTS-SKILLS-GOALS.md   the four features and their real limits
```

### What it does

- **Devices** — live control of everything Home Assistant exposes, with favorites and search.
- **Agents** — several named bots, each with its own role, conversation thread and set of devices.
- **Skills** — record a sequence of device actions and replay it from a trigger phrase, locally.
- **Goals & reminders** — reminders handed to Home Assistant so they survive the phone being closed;
  ongoing goals your agents check in on.
- **Team workspace** — optional Supabase sync of agents and skills across phones. Off by default.

### How it works

The app calls Home Assistant's REST API directly from the browser using a long-lived access
token stored only on the phone. Device toggles use `/api/services`, and the chat and mic use
`/api/conversation/process`, which routes to whichever assistant you configured in Home
Assistant (Claude via the Anthropic integration). No server of ours sits in between, so there
is nothing extra to host, pay for, or leak your token to.

Skills run in the app rather than through the agent, so a trigger phrase costs nothing per run
and works even when the agent does not parse the wording. Reminders are the exception that needs
the hub: a web app cannot wake itself on a closed phone, so anything that must fire overnight is
handed to Home Assistant's to-do integration. The limits of each feature are written down in
[docs/AGENTS-SKILLS-GOALS.md](docs/AGENTS-SKILLS-GOALS.md).
