/* Team workspace: share agents and skills with other people through Supabase.
 *
 * Off by default. Until a workspace is configured nothing leaves the phone.
 *
 * Security shape, so it is not a surprise later:
 *  - The anon key is public by design; it is not what protects the data.
 *  - Direct table access is denied to anon by row level security. All reads and
 *    writes go through SECURITY DEFINER functions that demand the workspace key.
 *  - That key is therefore a shared password. Anyone holding it can read and
 *    write everything in the workspace. It is stored in this phone's
 *    localStorage and sent to Supabase on every call. Rotate it by making a new
 *    workspace; there is no per-person revoke without Supabase Auth.
 *  - Run supabase/schema.sql in the project's SQL editor before switching this on.
 */
import { uid } from './store.js';

let cfg = { url: '', key: '', workspace: '' };

export function configure({ supabaseUrl, supabaseKey, workspace }) {
  cfg = {
    url: (supabaseUrl || '').replace(/\/+$/, ''),
    key: supabaseKey || '',
    workspace: workspace || '',
  };
}

export function enabled() { return Boolean(cfg.url && cfg.key && cfg.workspace); }

export function newWorkspaceKey() {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function rpc(fn, args, timeout = 15000) {
  if (!enabled()) throw new Error('Team workspace is not configured.');
  const res = await fetch(`${cfg.url}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: {
      apikey: cfg.key,
      Authorization: `Bearer ${cfg.key}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ p_key: cfg.workspace, ...args }),
    signal: AbortSignal.timeout(timeout),
  });
  if (res.status === 404) {
    throw new Error('Supabase does not have the Jarvis functions yet. Run supabase/schema.sql in the SQL editor.');
  }
  if (res.status === 401 || res.status === 403) {
    throw new Error('Supabase rejected the key. Check the project URL and anon key in Settings.');
  }
  if (!res.ok) {
    let detail = '';
    try { detail = (await res.json())?.message || ''; } catch { /* body may be empty */ }
    throw new Error(`Supabase returned HTTP ${res.status}${detail ? ': ' + detail : ''}.`);
  }
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

export async function test() {
  const rows = await rpc('jarvis_ws_list', {});
  return Array.isArray(rows) ? rows.length : 0;
}

export async function pull() {
  const rows = await rpc('jarvis_ws_list', {});
  const agents = [];
  const skills = [];
  for (const row of rows || []) {
    const payload = row.payload || {};
    if (row.kind === 'agent') agents.push(payload);
    else if (row.kind === 'skill') skills.push(payload);
  }
  return { agents, skills, count: (rows || []).length };
}

export async function push({ agents = [], skills = [] }, device) {
  const items = [
    ...agents.map((a) => ({ id: a.id, kind: 'agent', name: a.name, payload: a })),
    ...skills.map((s) => ({ id: s.id, kind: 'skill', name: s.name, payload: s })),
  ];
  if (!items.length) return 0;
  await rpc('jarvis_ws_upsert', { p_items: items, p_device: device || deviceName() });
  return items.length;
}

export async function removeRemote(id) {
  await rpc('jarvis_ws_delete', { p_id: id });
}

/* A label so a workspace row shows which phone last changed it. Not an identity. */
export function deviceName() {
  const KEY = 'jarvis.device.v1';
  try {
    let n = localStorage.getItem(KEY);
    if (!n) { n = uid('device'); localStorage.setItem(KEY, n); }
    return n;
  } catch { return 'unknown-device'; }
}
