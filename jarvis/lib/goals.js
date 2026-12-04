/* Goals and reminders.
 *
 * Honest about where work actually happens:
 *  - A reminder with a Home Assistant to-do list configured is handed to Home
 *    Assistant (todo.add_item). The hub holds it and notifies, so it survives
 *    the phone being closed. This is the only truly background path here.
 *  - Without a to-do list it is kept on this phone and can only alert while the
 *    app is open. A web app cannot wake itself on a closed phone.
 *  - A goal is an ongoing objective with a cadence. The app tracks it and can
 *    check in on demand; for unattended check-ins see docs/routines/.
 */
import { KEYS, load, save, uid } from './store.js';
import { addTodo, isDemo } from './ha.js';

const state = {
  data: load(KEYS.goals, { goals: [], reminders: [] }),
};

export function goals() { return state.data.goals; }
export function reminders() { return state.data.reminders; }

function persist() { save(KEYS.goals, state.data); }

// ---------- goals ----------
export function createGoal(data = {}) {
  const goal = {
    id: uid('goal'),
    title: data.title || 'New goal',
    detail: data.detail || '',
    agentId: data.agentId || '',
    cadence: data.cadence || 'daily',
    active: true,
    createdAt: Date.now(),
    lastCheckIn: null,
    log: [],
  };
  state.data.goals.push(goal);
  persist();
  return goal;
}

export function updateGoal(id, patch) {
  const g = state.data.goals.find((x) => x.id === id);
  if (!g) return null;
  Object.assign(g, patch);
  persist();
  return g;
}

export function removeGoal(id) {
  state.data.goals = state.data.goals.filter((g) => g.id !== id);
  persist();
}

export function logCheckIn(id, text) {
  const g = state.data.goals.find((x) => x.id === id);
  if (!g) return;
  g.lastCheckIn = Date.now();
  g.log.unshift({ at: Date.now(), text });
  g.log = g.log.slice(0, 20);
  persist();
}

export const CADENCES = [
  { value: 'hourly', label: 'Every hour', ms: 3600e3 },
  { value: 'daily', label: 'Every day', ms: 86400e3 },
  { value: 'weekly', label: 'Every week', ms: 604800e3 },
  { value: 'manual', label: 'Only when I ask', ms: Infinity },
];

export function isDue(goal) {
  if (!goal.active) return false;
  const c = CADENCES.find((x) => x.value === goal.cadence);
  if (!c || c.ms === Infinity) return false;
  return Date.now() - (goal.lastCheckIn || goal.createdAt) >= c.ms;
}

/* The question put to the agent on a check-in. */
export function checkInPrompt(goal) {
  return `Ongoing goal: ${goal.title}.${goal.detail ? ' ' + goal.detail : ''}\n\nWhere does this stand right now, and is there anything you should do about it? Keep it to two sentences.`;
}

// ---------- reminders ----------
export function createReminder(data = {}) {
  const r = {
    id: uid('rem'),
    text: data.text || '',
    due: data.due || '',      // ISO local, "YYYY-MM-DDTHH:mm" or "YYYY-MM-DD"
    note: data.note || '',
    done: false,
    pushedTo: null,            // todo entity id, once Home Assistant has it
    createdAt: Date.now(),
    notified: false,
  };
  state.data.reminders.push(r);
  sortReminders();
  persist();
  return r;
}

export function updateReminder(id, patch) {
  const r = state.data.reminders.find((x) => x.id === id);
  if (!r) return null;
  Object.assign(r, patch);
  sortReminders();
  persist();
  return r;
}

export function removeReminder(id) {
  state.data.reminders = state.data.reminders.filter((r) => r.id !== id);
  persist();
}

function sortReminders() {
  state.data.reminders.sort((a, b) => {
    if (a.done !== b.done) return a.done ? 1 : -1;
    return String(a.due || '9999').localeCompare(String(b.due || '9999'));
  });
}

/* Hand a reminder to Home Assistant so it outlives this app being closed. */
export async function pushToHub(reminder, todoEntity) {
  if (!todoEntity) throw new Error('No to-do list chosen. Pick one in Settings first.');
  await addTodo(todoEntity, reminder.text, reminder.due || undefined, reminder.note || undefined);
  reminder.pushedTo = isDemo() ? 'demo' : todoEntity;
  persist();
  return reminder;
}

export function dueReminders(now = Date.now()) {
  return state.data.reminders.filter((r) => {
    if (r.done || r.notified || !r.due) return false;
    const t = Date.parse(r.due.length === 10 ? r.due + 'T09:00' : r.due);
    return Number.isFinite(t) && t <= now;
  });
}

export function markNotified(id) {
  const r = state.data.reminders.find((x) => x.id === id);
  if (r) { r.notified = true; persist(); }
}

// ---------- local alerts (only while the app is running) ----------
export async function requestAlerts() {
  if (!('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'granted') return 'granted';
  if (Notification.permission === 'denied') return 'denied';
  try { return await Notification.requestPermission(); }
  catch { return 'denied'; }
}

export function alertsState() {
  if (!('Notification' in window)) return 'unsupported';
  return Notification.permission;
}

export function fireAlert(title, body) {
  try {
    if (!('Notification' in window) || Notification.permission !== 'granted') return false;
    new Notification(title, { body, icon: './icons/icon-192.png', tag: 'jarvis-reminder' });
    return true;
  } catch { return false; }
}

export function exportAll() { return structuredClone(state.data); }

export function importAll(data) {
  if (!data || typeof data !== 'object') return 0;
  const g = Array.isArray(data.goals) ? data.goals : [];
  const r = Array.isArray(data.reminders) ? data.reminders : [];
  state.data.goals = g.filter((x) => x && typeof x.title === 'string');
  state.data.reminders = r.filter((x) => x && typeof x.text === 'string');
  sortReminders();
  persist();
  return state.data.goals.length + state.data.reminders.length;
}
