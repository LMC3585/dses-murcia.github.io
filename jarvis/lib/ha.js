/* Home Assistant client. Talks to the REST API straight from the phone.
 * Docs: https://developers.home-assistant.io/docs/api/rest/
 */
import { demoStates, demoService, demoConverse, demoAgents } from './demo.js';

export const DOMAINS = {
  light: 'Lights', switch: 'Switches', fan: 'Fans', cover: 'Covers & doors', lock: 'Locks',
  climate: 'Climate', media_player: 'Media', scene: 'Scenes', script: 'Scripts',
  automation: 'Automations', input_boolean: 'Toggles', sensor: 'Sensors', binary_sensor: 'Binary sensors',
};
export const TOGGLE_DOMAINS = new Set(['light', 'switch', 'fan', 'input_boolean', 'automation']);

/* The live settings object, injected by app.js so every module sees one source of truth. */
let ctx = { settings: null, demo: true };
export function configure(next) { ctx = { ...ctx, ...next }; }
export function isDemo() { return ctx.demo; }

function baseUrl() { return (ctx.settings?.url || '').replace(/\/+$/, ''); }

export async function ha(path, { method = 'GET', body, timeout = 15000 } = {}) {
  const res = await fetch(baseUrl() + path, {
    method,
    headers: { Authorization: `Bearer ${ctx.settings.token}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(timeout),
  });
  if (res.status === 401) throw new Error('Unauthorized: check the access token.');
  if (res.status === 404) throw new Error('Home Assistant does not know that path (HTTP 404).');
  if (!res.ok) throw new Error(`Home Assistant returned HTTP ${res.status}.`);
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

export function explain(err) {
  if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
    return 'Home Assistant did not answer within 15 seconds. Is the URL reachable from this phone?';
  }
  if (err instanceof TypeError && /fetch|network/i.test(err.message)) {
    return 'Could not reach Home Assistant. Check the URL uses HTTPS, and that this site is listed in http.cors_allowed_origins.';
  }
  return err?.message || String(err);
}

export async function fetchStates() {
  if (ctx.demo) return demoStates();
  const all = await ha('/api/states');
  return all.filter((e) => DOMAINS[e.entity_id.split('.')[0]]);
}

export async function callService(domain, service, data) {
  if (ctx.demo) return demoService(domain, service, data);
  return ha(`/api/services/${domain}/${service}`, { method: 'POST', body: data });
}

export async function getConfig() { return ha('/api/config'); }

/* Home Assistant exposes one conversation.* entity per installed agent, so the
 * states list doubles as the agent list. Falls back to an empty list quietly:
 * agents can always be typed in by hand. */
export async function listAgents() {
  if (ctx.demo) return demoAgents();
  try {
    const all = await ha('/api/states');
    return all
      .filter((e) => e.entity_id.startsWith('conversation.'))
      .map((e) => ({ id: e.entity_id, name: e.attributes.friendly_name || e.entity_id }));
  } catch { return []; }
}

/* Todo lists are how a reminder survives the phone being closed: Home Assistant
 * holds the item and notifies. Needs a todo.* entity (Local To-do, Google Tasks...). */
export async function listTodoLists() {
  if (ctx.demo) return [{ id: 'todo.demo_list', name: 'Demo list' }];
  try {
    const all = await ha('/api/states');
    return all
      .filter((e) => e.entity_id.startsWith('todo.'))
      .map((e) => ({ id: e.entity_id, name: e.attributes.friendly_name || e.entity_id }));
  } catch { return []; }
}

export async function addTodo(entityId, item, dueISO, description) {
  const data = { entity_id: entityId, item };
  if (dueISO) {
    // Date-only values use due_date; a point in time uses due_datetime.
    if (/^\d{4}-\d{2}-\d{2}$/.test(dueISO)) data.due_date = dueISO;
    else data.due_datetime = dueISO;
  }
  if (description) data.description = description;
  return callService('todo', 'add_item', data);
}

/* Home Assistant's SMTP integration creates one notify entity per recipient
 * (YAML recipients were removed), so this is the list of places the hub can
 * actually send to. */
export async function listNotifyTargets() {
  if (ctx.demo) return [{ id: 'notify.demo_email', name: 'Demo email (demo)' }];
  try {
    const all = await ha('/api/states');
    return all
      .filter((e) => e.entity_id.startsWith('notify.'))
      .map((e) => ({ id: e.entity_id, name: e.attributes.friendly_name || e.entity_id }));
  } catch { return []; }
}

export async function converse(text, { agentId, conversationId, language } = {}) {
  if (ctx.demo) return { reply: demoConverse(text), conversationId: conversationId || 'demo' };
  const body = { text, language: language || ctx.settings.language || 'en' };
  if (conversationId) body.conversation_id = conversationId;
  if (agentId) body.agent_id = agentId;
  const r = await ha('/api/conversation/process', { method: 'POST', body });
  return {
    reply: r?.response?.speech?.plain?.speech || '(no reply)',
    conversationId: r?.conversation_id || conversationId || null,
  };
}
