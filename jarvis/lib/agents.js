/* Agents: several named bots, each with its own role, its own conversation
 * thread and its own set of devices it is allowed to touch.
 *
 * Home Assistant's /api/conversation/process takes an agent_id, so each agent
 * here maps to one real conversation.* entity. The role text is NOT a system
 * prompt - the REST API has no such field - it is sent once, as context, at the
 * start of each thread. Scope is enforced in this app, not by the agent.
 */
import { KEYS, load, save, uid } from './store.js';
import { converse, listAgents } from './ha.js';

const MAX_MESSAGES = 120; // per agent, keeps localStorage small

export const PRESETS = [
  { name: 'Home', emoji: '\u{1F3E0}', role: 'You look after the whole house. Be brief and confirm what you changed.' },
  { name: 'Kitchen', emoji: '\u{1F373}', role: 'You handle kitchen devices, timers and the shopping list.' },
  { name: 'Security', emoji: '\u{1F512}', role: 'You handle locks, doors, cameras and motion. Always confirm before unlocking anything.' },
  { name: 'Media', emoji: '\u{1F3AC}', role: 'You run the TV, speakers and lighting scenes for watching things.' },
  { name: 'Work', emoji: '\u{1F4BB}', role: 'You handle the desk, office lights and focus routines.' },
];

const ACTIVE_KEY = 'jarvis.activeAgent.v1';

const state = {
  agents: load(KEYS.agents, []),
  threads: load(KEYS.threads, {}),
  activeId: load(ACTIVE_KEY, ''),
};

export function all() { return state.agents; }
export function count() { return state.agents.length; }

export function active() {
  return state.agents.find((a) => a.id === state.activeId) || state.agents[0] || null;
}

export function setActive(id) {
  state.activeId = id;
  save(ACTIVE_KEY, id);
  return active();
}

export function get(id) { return state.agents.find((a) => a.id === id) || null; }

export function create(data = {}) {
  const agent = {
    id: uid('agent'),
    name: data.name || 'New agent',
    emoji: data.emoji || '\u{1F916}',
    agentId: data.agentId || '',
    role: data.role || '',
    scope: Array.isArray(data.scope) ? data.scope : [],
  };
  state.agents.push(agent);
  persist();
  setActive(agent.id);
  return agent;
}

export function update(id, patch) {
  const a = get(id);
  if (!a) return null;
  Object.assign(a, patch);
  persist();
  return a;
}

export function remove(id) {
  state.agents = state.agents.filter((a) => a.id !== id);
  delete state.threads[id];
  if (state.activeId === id) setActive(state.agents[0]?.id || '');
  persist();
}

function persist() {
  save(KEYS.agents, state.agents);
  save(KEYS.threads, state.threads);
}

/* On first run, turn the old single-agent setting into one agent so nothing is lost. */
export function ensureSeeded(settings) {
  if (state.agents.length) {
    if (!get(state.activeId)) setActive(state.agents[0].id);
    return;
  }
  create({
    name: settings.name || 'Jarvis',
    emoji: '\u{1FA7B}',
    agentId: settings.agentId || '',
    role: 'You are the main assistant for this home. Be brief and confirm what you changed.',
  });
}

// ---------- threads ----------
export function thread(agentId) {
  if (!state.threads[agentId]) state.threads[agentId] = { conversationId: null, messages: [] };
  return state.threads[agentId];
}

export function addMessage(agentId, text, who, isError = false) {
  const t = thread(agentId);
  t.messages.push({ text, who, at: Date.now(), error: isError });
  if (t.messages.length > MAX_MESSAGES) t.messages = t.messages.slice(-MAX_MESSAGES);
  persist();
}

export function clearThread(agentId) {
  state.threads[agentId] = { conversationId: null, messages: [] };
  persist();
}

/* Send to the agent's own conversation. The role rides along on the first turn
 * of a thread, because that is the only place the REST API lets it go. */
export async function ask(agent, text, language) {
  const t = thread(agent.id);
  const first = !t.conversationId;
  const payload = first && agent.role ? `${agent.role}\n\n${text}` : text;
  const r = await converse(payload, {
    agentId: agent.agentId || undefined,
    conversationId: t.conversationId,
    language,
  });
  t.conversationId = r.conversationId;
  persist();
  return r.reply;
}

/* Which entities this agent may show and control. Empty scope means everything. */
export function inScope(agent, entityId) {
  if (!agent || !agent.scope?.length) return true;
  return agent.scope.includes(entityId);
}

export function filterByScope(agent, entities, enabled) {
  if (!enabled || !agent || !agent.scope?.length) return entities;
  return entities.filter((e) => agent.scope.includes(e.entity_id));
}

/* Best-effort list of real conversation agents on the hub, for the picker. */
export async function discover() {
  try { return await listAgents(); } catch { return []; }
}

export function exportAll() { return structuredClone(state.agents); }

export function importAll(rows, { replace = false } = {}) {
  if (!Array.isArray(rows)) return 0;
  const clean = rows
    .filter((r) => r && typeof r.name === 'string')
    .map((r) => ({
      id: typeof r.id === 'string' ? r.id : uid('agent'),
      name: String(r.name).slice(0, 60),
      emoji: String(r.emoji || '\u{1F916}').slice(0, 4),
      agentId: String(r.agentId || '').slice(0, 120),
      role: String(r.role || '').slice(0, 2000),
      scope: Array.isArray(r.scope) ? r.scope.filter((s) => typeof s === 'string').slice(0, 300) : [],
    }));
  if (replace) state.agents = clean;
  else for (const a of clean) {
    const existing = get(a.id);
    if (existing) Object.assign(existing, a);
    else state.agents.push(a);
  }
  if (!get(state.activeId)) setActive(state.agents[0]?.id || '');
  persist();
  return clean.length;
}
