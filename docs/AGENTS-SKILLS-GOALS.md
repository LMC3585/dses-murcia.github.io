# Agents, skills, goals and the team workspace

Four features, added to the Jarvis app. Each one says plainly where the work
actually happens, because that is the difference between something that works
when your phone is in your pocket and something that does not.

---

## 1. Agents — several bots, different roles

The **Jarvis** tab has a row of agent chips. Each agent has:

| Field | What it does |
|---|---|
| Name and icon | What you tap |
| Role | Sent as context at the start of each conversation |
| Conversation agent | Which Home Assistant agent answers (`conversation.*`) |
| Devices | Which entities this agent may see and control |

Each agent keeps its **own conversation thread**, so the Kitchen agent does not
see what you said to Security. Tap the gear beside the chips to edit an agent,
set its devices, clear its thread, or delete it.

**Presets** (Home, Kitchen, Security, Media, Work) fill in a starting role when
you create one; change them freely.

### Honest limits

- Home Assistant's REST conversation API has **no system-prompt field**. The role
  text is sent as context on the first turn of a thread. It steers the agent; it
  does not constrain it the way a real system prompt would.
- **Device scope is enforced in this app, not by the agent.** It controls what the
  Devices tab shows and what skills can touch from here. An agent wired to a model
  with full Home Assistant access can still act outside its scope if you ask it to
  in chat. For a hard boundary, limit what the agent is exposed to inside Home
  Assistant itself.
- Agents are discovered by listing `conversation.*` entities. If your hub exposes
  none, type the id by hand.

---

## 2. Skills — saved sequences of real actions

A skill is a named list of steps that runs against your real devices.

**Recording is the fast way:**

1. Skills tab → **Record**
2. Use the Devices tab exactly as normal — every toggle, slider and button you
   touch becomes a step
3. **Save as skill**, give it a name and trigger phrases

Steps can also be added by hand: waits (up to 300s) and spoken lines.

**Triggers**: type or say a trigger phrase in the Jarvis tab and the skill runs
**locally**, without going to the conversation agent at all. That means skills
work even when the agent does not understand the phrasing, and they cost nothing
per run. The longest matching trigger wins, so "movie night" and "end movie
night" can coexist.

Skills are capped at 60 steps to keep them inside browser storage limits.

---

## 3. Goals and reminders

### Reminders

| Where | Survives the app being closed? |
|---|---|
| Home Assistant to-do list | **Yes** — the hub holds the item and notifies |
| This phone only | **No** — it can only alert while the app is open |

Set a to-do list in **Settings → Reminder to-do list** (tap *Find mine* to pick
from your hub). Reminders then go to Home Assistant via `todo.add_item`, which is
the only genuinely background path here.

Without one, reminders are stored on the phone and the Goals tab says so in
amber. **A web app cannot wake itself on a closed phone** — no PWA can, on iOS or
Android. Anything that must fire while you are asleep belongs on the hub.

### Goals

A goal is an ongoing objective with a cadence (hourly, daily, weekly, or only
when asked). Tap **Check in** and the assigned agent is asked where the goal
stands; the reply is logged on the card and added to that agent's thread.

Goals are marked *due now* when their cadence has elapsed. The app does not act
on them by itself — for unattended check-ins, use a scheduled task in the Claude
app (see [routines/morning-brief.md](routines/morning-brief.md) for the pattern)
or a Home Assistant automation.

---

## 4. Team workspace — shared agents and skills

**Off by default. Until you fill in all three fields, nothing leaves your phone.**

Setup:

1. Create a Supabase project (free tier exists; check their current pricing).
2. SQL Editor → paste [`jarvis/supabase/schema.sql`](../jarvis/supabase/schema.sql) → Run.
3. Settings → **Team workspace**: project URL, anon key, and **Generate a new**
   workspace key. Save.
4. **Push mine** uploads your agents and skills. On another phone, enter the same
   three values and tap **Pull theirs**.

### Security, stated up front

- The **anon key is public by design** and is not what protects the data.
- Row level security **denies anon all direct table access**. Every read and write
  goes through `SECURITY DEFINER` functions that require the workspace key, and
  the schema rejects any key under 32 characters.
- **The workspace key is a shared password.** Anyone who has it can read and write
  everything in the workspace. It is stored in each phone's `localStorage` and
  sent to Supabase on every call.
- **There is no per-person revoke.** To cut someone off, generate a new workspace
  key and re-share it with everyone else. Proper per-person access needs Supabase
  Auth and a membership table, which this does not use.
- Only agents and skills sync. Goals, reminders, favorites, your Home Assistant
  URL and your token never leave the phone.

Treat the workspace key like a door key, because that is what it is.

---

## Backup

**Settings → Backup & restore → Export** writes a JSON file with your agents,
skills, goals and reminders. **Your Home Assistant token is never in it** — the
file is safe to email to yourself. Import merges by id, so restoring onto a phone
that already has data updates matching items instead of duplicating them.

---

## Where your data lives

| Data | Stored | Leaves the phone? |
|---|---|---|
| HA URL and token | `localStorage` | Only to your own hub |
| Agents, skills | `localStorage` | Only if the team workspace is on |
| Goals, reminders, favorites | `localStorage` | Never |
| Reminders sent to the hub | Home Assistant | Already on your hub |

Clearing site data, or **Settings → Forget everything on this phone**, removes all
of it. There is no copy anywhere else unless you exported or pushed one.
