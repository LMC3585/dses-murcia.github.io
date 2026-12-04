/* Persistence for Jarvis. Everything lives in this phone's localStorage.
 * Nothing here ever leaves the device unless the Team workspace is switched on.
 */

export const KEYS = {
  settings: 'jarvis.settings.v1',
  favorites: 'jarvis.favorites.v1',
  agents: 'jarvis.agents.v1',
  skills: 'jarvis.skills.v1',
  goals: 'jarvis.goals.v1',
  threads: 'jarvis.threads.v1',
};

export const SETTINGS_DEFAULTS = {
  name: 'Jarvis', url: '', token: '', agentId: '', language: 'en', speak: true,
  scopeDevices: true, todoEntity: '', notifyEntity: '',
  supabaseUrl: '', supabaseKey: '', workspace: '',
};

/* Read JSON. Objects are merged over the fallback so new settings keys appear
 * on upgrade; arrays and primitives are returned as stored. Merging an array
 * into an object fallback (or the reverse) would corrupt it, so shapes must match. */
export function load(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (raw == null) return structuredClone(fallback);
    const parsed = JSON.parse(raw);
    if (Array.isArray(fallback)) return Array.isArray(parsed) ? parsed : structuredClone(fallback);
    if (isPlainObject(fallback)) return isPlainObject(parsed) ? { ...structuredClone(fallback), ...parsed } : structuredClone(fallback);
    return parsed ?? structuredClone(fallback);
  } catch {
    return structuredClone(fallback);
  }
}

export function save(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; }
  catch { return false; } // private mode, or quota
}

export function remove(key) {
  try { localStorage.removeItem(key); } catch { /* ignore */ }
}

export function clearAll() {
  for (const k of Object.values(KEYS)) remove(k);
  for (const k of ['jarvis.activeAgent.v1', 'jarvis.device.v1']) remove(k);
}

function isPlainObject(v) {
  return v != null && typeof v === 'object' && !Array.isArray(v);
}

export function uid(prefix = 'id') {
  const rnd = crypto?.randomUUID ? crypto.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}${rnd}`;
}
