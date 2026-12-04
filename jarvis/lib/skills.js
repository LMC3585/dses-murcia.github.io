/* Skills: named sequences of real device actions that Jarvis can run on command.
 *
 * A skill is built either by hand or by recording: switch recording on, use the
 * Devices tab as normal, switch it off, and every service call you made becomes
 * a step. Skills run locally against Home Assistant, so they work even when the
 * conversation agent does not understand the phrase.
 */
import { KEYS, load, save, uid } from './store.js';
import { callService } from './ha.js';

const MAX_STEPS = 60;

const state = {
  skills: load(KEYS.skills, []),
  recording: null, // { name, steps: [] }
};

export function all() { return state.skills; }
export function get(id) { return state.skills.find((s) => s.id === id) || null; }

export function create(data = {}) {
  const skill = {
    id: uid('skill'),
    name: data.name || 'New skill',
    emoji: data.emoji || '\u{2728}',
    triggers: data.triggers || [],
    steps: data.steps || [],
    runs: 0,
    lastRun: null,
  };
  state.skills.push(skill);
  persist();
  return skill;
}

export function update(id, patch) {
  const s = get(id);
  if (!s) return null;
  Object.assign(s, patch);
  persist();
  return s;
}

export function remove(id) {
  state.skills = state.skills.filter((s) => s.id !== id);
  persist();
}

function persist() { save(KEYS.skills, state.skills); }

export function parseTriggers(text) {
  return String(text || '')
    .split(/[,\n]/)
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean)
    .slice(0, 12);
}

/* Match typed or spoken text against a skill's trigger phrases. Exact-ish:
 * the phrase must appear in the text, so "run movie night please" matches
 * "movie night" but a stray word never fires the wrong skill. */
export function match(text) {
  const t = String(text || '').toLowerCase().trim();
  if (!t) return null;
  let best = null;
  for (const s of state.skills) {
    for (const trig of s.triggers) {
      if (!trig) continue;
      if (t === trig || t.includes(trig)) {
        if (!best || trig.length > best.trigger.length) best = { skill: s, trigger: trig };
      }
    }
  }
  return best?.skill || null;
}

export function describeStep(step, describeAction) {
  if (step.kind === 'wait') return `Wait ${step.seconds}s`;
  if (step.kind === 'say') return `Say "${step.text}"`;
  if (step.kind === 'action') return describeAction ? describeAction(step.action) : step.action?.kind || 'action';
  const target = Array.isArray(step.entity_id) ? step.entity_id.join(', ') : step.entity_id || '';
  const extras = Object.entries(step.data || {})
    .map(([k, v]) => `${k}=${v}`)
    .join(' ');
  return `${step.domain}.${step.service} ${target}${extras ? ' ' + extras : ''}`.trim();
}

/* Run the steps in order. onProgress(index, step) lets the UI show where it is;
 * speak(text) handles "say" steps. A failing step stops the run and reports which one. */
export async function run(skill, { onProgress, speak, runAction } = {}) {
  let i = 0;
  for (const step of skill.steps) {
    onProgress?.(i, step);
    try {
      if (step.kind === 'wait') {
        await new Promise((r) => setTimeout(r, Math.min(Number(step.seconds) || 0, 300) * 1000));
      } else if (step.kind === 'say') {
        speak?.(step.text);
      } else if (step.kind === 'action') {
        if (!runAction) throw new Error('no action runner available');
        await runAction(step.action);
      } else {
        await callService(step.domain, step.service, { entity_id: step.entity_id, ...(step.data || {}) });
      }
    } catch (err) {
      throw new Error(`Step ${i + 1} (${describeStep(step)}) failed: ${err.message}`);
    }
    i += 1;
  }
  skill.runs = (skill.runs || 0) + 1;
  skill.lastRun = Date.now();
  persist();
  return i;
}

// ---------- recorder ----------
export function isRecording() { return state.recording != null; }
export function recordingSteps() { return state.recording?.steps || []; }

export function startRecording() {
  state.recording = { steps: [] };
  return state.recording;
}

export function cancelRecording() { state.recording = null; }

/* Called by the Devices tab on every service call while recording is on. */
export function record(domain, service, data = {}) {
  if (!state.recording) return;
  if (state.recording.steps.length >= MAX_STEPS) return;
  const { entity_id, ...rest } = data;
  state.recording.steps.push({ kind: 'service', domain, service, entity_id, data: rest });
}

export function stopRecording() {
  const steps = state.recording?.steps || [];
  state.recording = null;
  return steps;
}

export function exportAll() { return structuredClone(state.skills); }

export function importAll(rows, { replace = false } = {}) {
  if (!Array.isArray(rows)) return 0;
  const clean = rows
    .filter((r) => r && typeof r.name === 'string' && Array.isArray(r.steps))
    .map((r) => ({
      id: typeof r.id === 'string' ? r.id : uid('skill'),
      name: String(r.name).slice(0, 60),
      emoji: String(r.emoji || '\u{2728}').slice(0, 4),
      triggers: Array.isArray(r.triggers) ? r.triggers.filter((t) => typeof t === 'string').slice(0, 12) : [],
      steps: r.steps.filter(isStep).slice(0, MAX_STEPS),
      runs: Number(r.runs) || 0,
      lastRun: Number(r.lastRun) || null,
    }));
  if (replace) state.skills = clean;
  else for (const s of clean) {
    const existing = get(s.id);
    if (existing) Object.assign(existing, s);
    else state.skills.push(s);
  }
  persist();
  return clean.length;
}

function isStep(s) {
  if (!s || typeof s !== 'object') return false;
  if (s.kind === 'wait') return Number.isFinite(Number(s.seconds));
  if (s.kind === 'say') return typeof s.text === 'string';
  if (s.kind === 'action') return Boolean(s.action && typeof s.action.kind === 'string');
  return typeof s.domain === 'string' && typeof s.service === 'string';
}

/* Opening an app sends the phone to that app, so anything after it in a skill
 * may never run. The editor warns when such a step is not last. */
export function leavesTheApp(step) {
  return step?.kind === 'action'
    && ['open', 'email', 'sms', 'whatsapp', 'call', 'maps', 'shortcut'].includes(step.action?.kind);
}
