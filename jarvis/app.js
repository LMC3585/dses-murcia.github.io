/* Jarvis: mobile control surface for Home Assistant.
 * No build step. ES modules, served straight from GitHub Pages.
 */
import { KEYS, SETTINGS_DEFAULTS, load, save, clearAll } from './lib/store.js';
import * as ha from './lib/ha.js';
import * as agents from './lib/agents.js';
import * as skills from './lib/skills.js';
import * as goals from './lib/goals.js';
import * as team from './lib/team.js';
import * as actions from './lib/actions.js';
import { $, $$, el, btn, toast, sheet, confirmSheet, emptyNote } from './lib/ui.js';

const POLL_MS = 5000;
const ALERT_MS = 30000;

const state = {
  settings: load(KEYS.settings, SETTINGS_DEFAULTS),
  favorites: new Set(load(KEYS.favorites, [])),
  entities: [],
  demo: true,
  online: false,
  view: 'devices',
  query: '',
  pollTimer: null,
  alertTimer: null,
};

// ---------- shared ----------
function syncClients() {
  state.demo = !state.settings.url;
  ha.configure({ settings: state.settings, demo: state.demo });
  team.configure(state.settings);
}

function friendly(e) { return e.attributes.friendly_name || e.entity_id; }
function isOn(e) { return ['on', 'open', 'unlocked', 'playing', 'heat', 'cool', 'heat_cool', 'auto'].includes(e.state); }

function setStatus() {
  $('#app-name').textContent = state.settings.name || 'Jarvis';
  const pill = $('#status-pill');
  pill.className = 'pill ' + (state.demo ? 'pill-demo' : state.online ? 'pill-online' : 'pill-offline');
  pill.textContent = state.demo ? 'Demo mode' : state.online ? 'Online' : 'Offline';
  const banner = $('#banner');
  banner.hidden = !state.demo;
  banner.textContent = 'Demo mode: these are sample devices. Add your Home Assistant URL and token in Settings to control real ones.';
}

// ---------- devices ----------
function renderDevices() {
  const list = $('#device-list');
  const agent = agents.active();
  const scoped = state.settings.scopeDevices && agent?.scope?.length;

  const note = $('#scope-note');
  note.hidden = !scoped;
  if (scoped) {
    note.replaceChildren(
      el('span', '', `Showing only ${agent.name}'s ${agent.scope.length} device${agent.scope.length === 1 ? '' : 's'}.`),
      btn('Show all', () => {
        state.settings.scopeDevices = false;
        save(KEYS.settings, state.settings);
        fillSettings();
        renderDevices();
      }, 'link-btn'),
    );
  }

  const q = state.query.trim().toLowerCase();
  const pool = agents.filterByScope(agent, state.entities, state.settings.scopeDevices);
  const visible = pool.filter((e) => !q || friendly(e).toLowerCase().includes(q) || e.entity_id.includes(q));
  $('#devices-empty').hidden = visible.length > 0;

  const groups = new Map();
  const favs = visible.filter((e) => state.favorites.has(e.entity_id));
  if (favs.length) groups.set('Favorites', favs);
  for (const domain of Object.keys(ha.DOMAINS)) {
    const items = visible.filter((e) => e.entity_id.startsWith(domain + '.'));
    if (items.length) groups.set(ha.DOMAINS[domain], items.sort((a, b) => friendly(a).localeCompare(friendly(b))));
  }

  const frag = document.createDocumentFragment();
  for (const [title, items] of groups) {
    frag.append(el('div', 'group-title', title));
    for (const e of items) frag.append(deviceCard(e));
  }
  list.replaceChildren(frag);
}

function deviceCard(e) {
  const domain = e.entity_id.split('.')[0];
  const c = el('div', 'card' + (isOn(e) ? ' on' : ''));
  c.dataset.id = e.entity_id;

  const name = el('div', 'name');
  const star = btn('★', () => toggleFav(e.entity_id), 'star' + (state.favorites.has(e.entity_id) ? ' active' : ''));
  star.title = 'Favorite';
  name.append(star, document.createTextNode(friendly(e)));

  const controls = el('div', 'controls');
  const left = el('div');
  left.append(name, el('div', 'state', stateText(e)));
  c.append(left, controls);

  const svc = (service, data = {}) => act(domain, service, { entity_id: e.entity_id, ...data });

  if (ha.TOGGLE_DOMAINS.has(domain)) {
    const t = btn('', () => svc('toggle'), 'toggle' + (e.state === 'on' ? ' on' : ''));
    t.setAttribute('aria-label', 'Toggle ' + friendly(e));
    controls.append(t);
    const modes = e.attributes.supported_color_modes || [];
    if (domain === 'light' && modes.some((m) => m !== 'onoff')) {
      const r = el('input', 'wide');
      r.type = 'range'; r.min = 1; r.max = 100;
      r.value = Math.round((e.attributes.brightness || 0) / 2.55) || 1;
      r.onchange = () => svc('turn_on', { brightness_pct: Number(r.value) });
      c.append(r);
    }
  } else if (domain === 'cover') {
    controls.append(btn('Open', () => svc('open_cover')), btn('Stop', () => svc('stop_cover')), btn('Close', () => svc('close_cover')));
  } else if (domain === 'lock') {
    controls.append(e.state === 'locked'
      ? btn('Unlock', () => svc('unlock'), 'btn accent')
      : btn('Lock', () => svc('lock'), 'btn accent'));
  } else if (domain === 'climate') {
    const target = Number(e.attributes.temperature ?? 24);
    const step = Number(e.attributes.target_temp_step || 1);
    controls.append(
      btn('−', () => svc('set_temperature', { temperature: target - step })),
      el('span', '', `${target}°`),
      btn('+', () => svc('set_temperature', { temperature: target + step })),
    );
  } else if (domain === 'media_player') {
    controls.append(btn(e.state === 'playing' ? 'Pause' : 'Play', () => svc('media_play_pause'), 'btn accent'));
    if (e.attributes.volume_level != null) {
      const r = el('input', 'wide');
      r.type = 'range'; r.min = 0; r.max = 100;
      r.value = Math.round(e.attributes.volume_level * 100);
      r.onchange = () => svc('volume_set', { volume_level: Number(r.value) / 100 });
      c.append(r);
    }
  } else if (domain === 'scene') {
    controls.append(btn('Activate', () => svc('turn_on'), 'btn accent'));
  } else if (domain === 'script') {
    controls.append(btn('Run', () => svc('turn_on'), 'btn accent'));
  }
  return c;
}

function stateText(e) {
  const unit = e.attributes.unit_of_measurement ? ' ' + e.attributes.unit_of_measurement : '';
  if (e.entity_id.startsWith('climate.')) return `${e.state}, now ${e.attributes.current_temperature ?? '?'}°`;
  if (e.entity_id.startsWith('media_player.') && e.attributes.media_title) return `${e.state}: ${e.attributes.media_title}`;
  if (e.entity_id.startsWith('scene.')) return 'scene';
  return e.state + unit;
}

async function act(domain, service, data) {
  try {
    await ha.callService(domain, service, data);
    skills.record(domain, service, data);
    if (skills.isRecording()) renderRecBar();
    await refresh();
  } catch (err) {
    toast(ha.explain(err), true);
  }
}

function toggleFav(id) {
  state.favorites.has(id) ? state.favorites.delete(id) : state.favorites.add(id);
  save(KEYS.favorites, [...state.favorites]);
  renderDevices();
}

async function refresh() {
  try {
    state.entities = await ha.fetchStates();
    state.online = true;
  } catch (err) {
    state.online = false;
    if (!state.demo) toast(ha.explain(err), true);
  }
  setStatus();
  renderDevices();
}

// ---------- recorder ----------
function renderRecBar() {
  const bar = $('#rec-bar');
  bar.hidden = !skills.isRecording();
  if (skills.isRecording()) {
    const n = skills.recordingSteps().length;
    $('#rec-count').textContent = `Recording — ${n} step${n === 1 ? '' : 's'}`;
  }
}

async function finishRecording() {
  const steps = skills.recordingSteps();
  if (!steps.length) {
    toast('Nothing recorded yet. Tap some devices first.', true);
    return;
  }
  const v = await sheet({
    title: `Save ${steps.length} step${steps.length === 1 ? '' : 's'} as a skill`,
    fields: [
      { name: 'name', label: 'Skill name', value: '', placeholder: 'Movie night', required: true },
      { name: 'emoji', label: 'Icon', value: '✨' },
      { name: 'triggers', label: 'Trigger phrases', type: 'textarea', value: '', hint: 'One per line or comma separated. Saying any of these in the Jarvis tab runs the skill.' },
    ],
  });
  if (!v) return;
  skills.create({ name: v.name, emoji: v.emoji, triggers: skills.parseTriggers(v.triggers), steps: skills.stopRecording() });
  renderRecBar();
  renderSkills();
  toast('Skill saved.');
  show('skills');
}

// ---------- chat ----------
function renderAgentStrip() {
  const wrap = $('#agent-chips');
  const activeAgent = agents.active();
  const frag = document.createDocumentFragment();
  for (const a of agents.all()) {
    const chip = btn(`${a.emoji} ${a.name}`, () => {
      agents.setActive(a.id);
      renderAgentStrip();
      renderMessages();
      renderDevices();
    }, 'chip' + (a.id === activeAgent?.id ? ' active' : ''));
    chip.setAttribute('role', 'tab');
    chip.setAttribute('aria-selected', String(a.id === activeAgent?.id));
    frag.append(chip);
  }
  frag.append(btn('+', () => editAgent(null), 'chip chip-add'));
  wrap.replaceChildren(frag);

  const role = $('#agent-role');
  role.hidden = !activeAgent?.role;
  if (activeAgent?.role) role.textContent = activeAgent.role;
}

function renderMessages() {
  const box = $('#messages');
  const agent = agents.active();
  if (!agent) {
    box.replaceChildren(emptyNote('No agents yet. Tap + above to make one.'));
    return;
  }
  const t = agents.thread(agent.id);
  const frag = document.createDocumentFragment();
  if (!t.messages.length) {
    frag.append(emptyNote(`${agent.name} is ready. Tap the mic or type a command.`));
  }
  for (const m of t.messages) {
    frag.append(el('div', `msg ${m.who}${m.error ? ' error' : ''}`, m.text));
  }
  box.replaceChildren(frag);
  scrollChatToEnd('auto');
}

function pushMessage(agentId, text, who, isError = false) {
  agents.addMessage(agentId, text, who, isError);
  const box = $('#messages');
  box.querySelector('.empty-note')?.remove();
  box.append(el('div', `msg ${who}${isError ? ' error' : ''}`, text));
  scrollChatToEnd('smooth');
}

/* The page itself scrolls, and the chat form is sticky above the tab bar, so
 * scrollIntoView on a message lands it under the form. Go to the end of the
 * document instead: .messages reserves the space the form sits over. */
function scrollChatToEnd(behavior) {
  requestAnimationFrame(() => {
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior });
  });
}

async function send(text) {
  text = text.trim();
  if (!text) return;
  const agent = agents.active();
  if (!agent) { toast('Make an agent first.', true); return; }

  $('#chat-input').value = '';
  pushMessage(agent.id, text, 'user');

  // A matching skill runs here, locally, instead of going to the agent.
  const skill = skills.match(text);
  if (skill) {
    pushMessage(agent.id, `Running ${skill.emoji} ${skill.name}…`, 'bot');
    try {
      const n = await skills.run(skill, { speak, runAction });
      pushMessage(agent.id, `${skill.name} done (${n} step${n === 1 ? '' : 's'}).`, 'bot');
      speak(`${skill.name} done.`);
      renderSkills();
      refresh();
    } catch (err) {
      pushMessage(agent.id, err.message, 'bot', true);
    }
    return;
  }

  // Phone commands ("open Gmail", "email Nassima") are handled here rather than
  // sent to the agent, which has no way to reach the phone.
  const action = actions.parseCommand(text);
  if (action) {
    try {
      const msg = await runAction(action);
      if (msg) { pushMessage(agent.id, msg, 'bot'); speak(msg); }
    } catch (err) {
      pushMessage(agent.id, err.message, 'bot', true);
    }
    return;
  }

  try {
    const reply = await agents.ask(agent, text, state.settings.language);
    pushMessage(agent.id, reply, 'bot');
    speak(reply);
    if (state.view === 'devices') refresh();
  } catch (err) {
    pushMessage(agent.id, ha.explain(err), 'bot', true);
  }
}

function speak(text) {
  if (!state.settings.speak || !text || !('speechSynthesis' in window)) return;
  try {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(String(text).replace(/\(demo\)/g, ''));
    u.lang = state.settings.language || 'en';
    speechSynthesis.speak(u);
  } catch { /* ignore */ }
}

function setupVoice() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const mic = $('#btn-mic');
  if (!SR) { mic.hidden = true; $('#mic-hint').hidden = false; return; }
  const rec = new SR();
  rec.lang = state.settings.language || 'en';
  rec.interimResults = false;
  rec.maxAlternatives = 1;
  let listening = false;
  rec.onresult = (ev) => { const t = ev.results[0][0].transcript; $('#chat-input').value = t; send(t); };
  rec.onerror = (ev) => { if (ev.error !== 'aborted') toast('Voice error: ' + ev.error, true); };
  rec.onend = () => { listening = false; mic.classList.remove('listening'); };
  mic.onclick = () => {
    if (listening) { rec.stop(); return; }
    speechSynthesis?.cancel?.();
    rec.lang = state.settings.language || 'en';
    try { rec.start(); listening = true; mic.classList.add('listening'); }
    catch (err) { toast('Could not start microphone: ' + err.message, true); }
  };
}

// ---------- agent management ----------
async function editAgent(id) {
  const existing = id ? agents.get(id) : null;
  const discovered = await agents.discover();
  const options = [{ value: '', label: 'Default Assist agent' }, ...discovered.map((d) => ({ value: d.id, label: d.name }))];
  if (existing?.agentId && !options.some((o) => o.value === existing.agentId)) {
    options.push({ value: existing.agentId, label: existing.agentId });
  }

  const fields = [
    { name: 'name', label: 'Name', value: existing?.name || '', placeholder: 'Kitchen', required: true },
    { name: 'emoji', label: 'Icon', value: existing?.emoji || '\u{1F916}' },
    { name: 'role', label: 'Role', type: 'textarea', rows: 3, value: existing?.role || '',
      hint: 'Sent as context at the start of each conversation. Home Assistant has no system-prompt field, so this is guidance, not a hard rule.' },
  ];
  if (options.length > 1) {
    fields.push({ name: 'agentId', label: 'Conversation agent', type: 'select', value: existing?.agentId || '', options });
  } else {
    fields.push({ name: 'agentId', label: 'Conversation agent id', value: existing?.agentId || '', placeholder: 'conversation.claude', hint: 'Connect Home Assistant to pick from a list.' });
  }

  const extra = el('div', 'sheet-extra');
  if (!existing) {
    extra.append(el('div', 'field-label', 'Start from a preset'));
    const row = el('div', 'chip-row');
    for (const p of agents.PRESETS) {
      row.append(btn(`${p.emoji} ${p.name}`, (ev) => {
        const form = ev.target.closest('form');
        form.elements.name.value = p.name;
        form.elements.emoji.value = p.emoji;
        form.elements.role.value = p.role;
      }, 'chip'));
    }
    extra.append(row);
  }

  const v = await sheet({ title: existing ? `Edit ${existing.name}` : 'New agent', fields, extra, submitLabel: existing ? 'Save' : 'Create' });
  if (!v) return;

  if (existing) agents.update(existing.id, { name: v.name, emoji: v.emoji, role: v.role, agentId: v.agentId });
  else agents.create({ name: v.name, emoji: v.emoji, role: v.role, agentId: v.agentId });

  renderAgentStrip();
  renderMessages();
  renderDevices();
}

async function manageAgents() {
  const agent = agents.active();
  if (!agent) { editAgent(null); return; }

  const extra = el('div', 'sheet-extra');
  const row = el('div', 'stack');
  row.append(
    btn(`Edit ${agent.name}`, () => { close(); editAgent(agent.id); }, 'btn'),
    btn(`Choose ${agent.name}'s devices (${agent.scope?.length || 'all'})`, () => { close(); editScope(agent.id); }, 'btn'),
    btn('Clear this conversation', async () => {
      close();
      if (await confirmSheet('Clear conversation', `Delete the message history for ${agent.name}? The agent itself stays.`, 'Clear')) {
        agents.clearThread(agent.id);
        renderMessages();
      }
    }, 'btn'),
    btn('New agent', () => { close(); editAgent(null); }, 'btn accent'),
    btn(`Delete ${agent.name}`, async () => {
      close();
      if (await confirmSheet('Delete agent', `Delete ${agent.name} and its conversation? Devices are not affected.`)) {
        agents.remove(agent.id);
        renderAgentStrip();
        renderMessages();
        renderDevices();
      }
    }, 'danger'),
  );
  extra.append(row);

  let close = () => {};
  const p = sheet({ title: 'Agents', fields: [], extra, submitLabel: 'Done' });
  close = () => document.querySelector('.sheet-backdrop')?.remove();
  await p;
}

async function editScope(id) {
  const agent = agents.get(id);
  if (!agent) return;
  if (!state.entities.length) await refresh();

  const chosen = new Set(agent.scope || []);
  const extra = el('div', 'sheet-extra');
  extra.append(el('p', 'muted small', 'Tick the devices this agent may see and control. Leave everything unticked to give it the whole house.'));

  const box = el('div', 'scope-list');
  for (const e of [...state.entities].sort((a, b) => friendly(a).localeCompare(friendly(b)))) {
    const row = el('label', 'scope-row');
    const cb = el('input');
    cb.type = 'checkbox';
    cb.checked = chosen.has(e.entity_id);
    cb.onchange = () => { cb.checked ? chosen.add(e.entity_id) : chosen.delete(e.entity_id); };
    row.append(cb, el('span', '', friendly(e)), el('span', 'muted small', e.entity_id));
    box.append(row);
  }
  extra.append(box);

  const v = await sheet({ title: `${agent.name}'s devices`, fields: [], extra, submitLabel: 'Save' });
  if (!v) return;
  agents.update(id, { scope: [...chosen] });
  renderDevices();
  toast(chosen.size ? `${agent.name} now sees ${chosen.size} device${chosen.size === 1 ? '' : 's'}.` : `${agent.name} now sees every device.`);
}

// ---------- skills ----------
function renderSkills() {
  const list = $('#skill-list');
  const items = skills.all();
  if (!items.length) {
    list.replaceChildren(emptyNote('No skills yet. Tap Record, use the Devices tab as normal, then save what you did as a skill.'));
    return;
  }
  const frag = document.createDocumentFragment();
  for (const s of items) {
    const card = el('div', 'card skill-card');
    const left = el('div');
    left.append(el('div', 'name', `${s.emoji} ${s.name}`));
    const bits = [`${s.steps.length} step${s.steps.length === 1 ? '' : 's'}`];
    if (s.triggers.length) bits.push(`"${s.triggers[0]}"`);
    if (s.runs) bits.push(`run ${s.runs}×`);
    left.append(el('div', 'state', bits.join(' · ')));
    const controls = el('div', 'controls');
    controls.append(
      btn('Run', () => runSkill(s.id), 'btn accent'),
      btn('⋯', () => skillMenu(s.id), 'btn'),
    );
    card.append(left, controls);
    frag.append(card);
  }
  list.replaceChildren(frag);
}

async function runSkill(id) {
  const s = skills.get(id);
  if (!s) return;
  toast(`Running ${s.name}…`);
  try {
    const n = await skills.run(s, { speak, runAction });
    toast(`${s.name} done (${n} step${n === 1 ? '' : 's'}).`);
    renderSkills();
    refresh();
  } catch (err) {
    toast(err.message, true);
  }
}

async function skillMenu(id) {
  const s = skills.get(id);
  if (!s) return;
  const extra = el('div', 'sheet-extra');
  const steps = el('div', 'step-list');
  s.steps.forEach((step, i) => {
    const row = el('div', 'step-row');
    row.append(el('span', 'step-num', String(i + 1)), el('span', '', skills.describeStep(step, actions.describeAction)));
    if (skills.leavesTheApp(step) && i < s.steps.length - 1) row.append(el('span', 'step-warn', 'leaves the app'));
    steps.append(row);
  });
  extra.append(el('div', 'field-label', 'Steps'), steps);

  const editList = el('div', 'stack');
  editList.append(
    btn('Add a wait', async () => {
      closeSheet();
      const v = await sheet({ title: 'Wait', fields: [{ name: 'seconds', label: 'Seconds', type: 'number', value: '5' }] });
      if (!v) return;
      s.steps.push({ kind: 'wait', seconds: Math.max(0, Math.min(300, Number(v.seconds) || 0)) });
      skills.update(id, { steps: s.steps });
      renderSkills();
    }, 'btn'),
    btn('Add something to say', async () => {
      closeSheet();
      const v = await sheet({ title: 'Say', fields: [{ name: 'text', label: 'Words', value: '', required: true }] });
      if (!v) return;
      s.steps.push({ kind: 'say', text: v.text });
      skills.update(id, { steps: s.steps });
      renderSkills();
    }, 'btn'),
    btn('Add a phone action', async () => {
      closeSheet();
      const v = await sheet({
        title: 'Phone action',
        fields: [{
          name: 'command', label: 'Command', value: '', placeholder: 'open Spotify',
          hint: 'Written the way you would say it: "open Spotify", "whatsapp Mum saying on my way", "directions to the office".',
        }],
        submitLabel: 'Add',
      });
      if (!v) return;
      const parsed = actions.parseCommand(v.command);
      if (!parsed) { toast('I could not turn that into an action.', true); return; }
      s.steps.push({ kind: 'action', action: parsed });
      skills.update(id, { steps: s.steps });
      renderSkills();
      toast('Added: ' + actions.describeAction(parsed));
    }, 'btn'),
    btn('Remove last step', () => {
      closeSheet();
      s.steps.pop();
      skills.update(id, { steps: s.steps });
      renderSkills();
    }, 'btn'),
    btn('Delete skill', async () => {
      closeSheet();
      if (await confirmSheet('Delete skill', `Delete ${s.name}? This cannot be undone.`)) {
        skills.remove(id);
        renderSkills();
      }
    }, 'danger'),
  );
  extra.append(el('div', 'field-label', 'Edit'), editList);

  function closeSheet() { document.querySelector('.sheet-backdrop')?.remove(); }

  const v = await sheet({
    title: `${s.emoji} ${s.name}`,
    fields: [
      { name: 'name', label: 'Name', value: s.name, required: true },
      { name: 'emoji', label: 'Icon', value: s.emoji },
      { name: 'triggers', label: 'Trigger phrases', type: 'textarea', value: s.triggers.join('\n'), hint: 'One per line or comma separated.' },
    ],
    extra,
    submitLabel: 'Save',
  });
  if (!v) return;
  skills.update(id, { name: v.name, emoji: v.emoji, triggers: skills.parseTriggers(v.triggers) });
  renderSkills();
}

async function newSkill() {
  const v = await sheet({
    title: 'New skill',
    fields: [
      { name: 'name', label: 'Name', value: '', placeholder: 'Good morning', required: true },
      { name: 'emoji', label: 'Icon', value: '✨' },
      { name: 'triggers', label: 'Trigger phrases', type: 'textarea', value: '', hint: 'One per line or comma separated.' },
    ],
    submitLabel: 'Create',
  });
  if (!v) return;
  skills.create({ name: v.name, emoji: v.emoji, triggers: skills.parseTriggers(v.triggers), steps: [] });
  renderSkills();
  toast('Skill created. Use Record on the Devices tab to fill in the steps.');
}

// ---------- goals & reminders ----------
function renderGoals() {
  renderReminders();
  const list = $('#goal-list');
  const items = goals.goals();
  if (!items.length) {
    list.replaceChildren(emptyNote('No goals yet. A goal is something Jarvis keeps an eye on over time.'));
    return;
  }
  const frag = document.createDocumentFragment();
  for (const g of items) {
    const card = el('div', 'card');
    const left = el('div');
    left.append(el('div', 'name', g.title));
    const cadence = goals.CADENCES.find((c) => c.value === g.cadence)?.label || g.cadence;
    const last = g.lastCheckIn ? `last checked ${timeAgo(g.lastCheckIn)}` : 'never checked';
    left.append(el('div', 'state', `${cadence} · ${last}${goals.isDue(g) ? ' · due now' : ''}`));
    const controls = el('div', 'controls');
    controls.append(
      btn('Check in', () => checkInGoal(g.id), 'btn accent'),
      btn('⋯', () => goalMenu(g.id), 'btn'),
    );
    card.append(left, controls);
    // Full width, below the buttons: check-in replies run long.
    if (g.log[0]) card.append(el('div', 'goal-log wide', g.log[0].text));
    if (goals.isDue(g)) card.classList.add('due');
    frag.append(card);
  }
  list.replaceChildren(frag);
}

async function checkInGoal(id) {
  const g = goals.goals().find((x) => x.id === id);
  if (!g) return;
  const agent = (g.agentId && agents.get(g.agentId)) || agents.active();
  if (!agent) { toast('Make an agent first.', true); return; }
  toast(`Asking ${agent.name}…`);
  try {
    const reply = await agents.ask(agent, goals.checkInPrompt(g), state.settings.language);
    goals.logCheckIn(id, reply);
    pushMessage(agent.id, `Goal check-in: ${g.title}`, 'user');
    pushMessage(agent.id, reply, 'bot');
    renderGoals();
    speak(reply);
  } catch (err) {
    toast(ha.explain(err), true);
  }
}

async function goalMenu(id) {
  const g = goals.goals().find((x) => x.id === id);
  if (!g) return;
  const agentOptions = [{ value: '', label: 'Active agent' }, ...agents.all().map((a) => ({ value: a.id, label: `${a.emoji} ${a.name}` }))];

  const extra = el('div', 'sheet-extra');
  if (g.log.length) {
    extra.append(el('div', 'field-label', 'Recent check-ins'));
    const logBox = el('div', 'step-list');
    for (const entry of g.log.slice(0, 5)) {
      const row = el('div', 'step-row');
      row.append(el('span', 'muted small', timeAgo(entry.at)), el('span', '', entry.text));
      logBox.append(row);
    }
    extra.append(logBox);
  }
  extra.append(btn('Delete goal', async () => {
    document.querySelector('.sheet-backdrop')?.remove();
    if (await confirmSheet('Delete goal', `Delete "${g.title}"?`)) { goals.removeGoal(id); renderGoals(); }
  }, 'danger'));

  const v = await sheet({
    title: 'Goal',
    fields: [
      { name: 'title', label: 'Goal', value: g.title, required: true },
      { name: 'detail', label: 'Detail', type: 'textarea', value: g.detail },
      { name: 'cadence', label: 'Check in', type: 'select', value: g.cadence, options: goals.CADENCES.map((c) => ({ value: c.value, label: c.label })) },
      { name: 'agentId', label: 'Agent', type: 'select', value: g.agentId, options: agentOptions },
      { name: 'active', label: 'Active', type: 'checkbox', value: g.active },
    ],
    extra,
  });
  if (!v) return;
  goals.updateGoal(id, { title: v.title, detail: v.detail, cadence: v.cadence, agentId: v.agentId, active: v.active });
  renderGoals();
}

async function newGoal() {
  const agentOptions = [{ value: '', label: 'Active agent' }, ...agents.all().map((a) => ({ value: a.id, label: `${a.emoji} ${a.name}` }))];
  const v = await sheet({
    title: 'New goal',
    fields: [
      { name: 'title', label: 'Goal', value: '', placeholder: 'Keep the aircon under 25°', required: true },
      { name: 'detail', label: 'Detail', type: 'textarea', value: '' },
      { name: 'cadence', label: 'Check in', type: 'select', value: 'daily', options: goals.CADENCES.map((c) => ({ value: c.value, label: c.label })) },
      { name: 'agentId', label: 'Agent', type: 'select', value: '', options: agentOptions },
    ],
    submitLabel: 'Create',
  });
  if (!v) return;
  goals.createGoal(v);
  renderGoals();
}

function renderReminders() {
  const where = $('#reminder-where');
  const hasList = Boolean(state.settings.todoEntity);
  where.replaceChildren(
    el('span', '', hasList
      ? `Reminders go to ${state.settings.todoEntity}, so Home Assistant holds them even when this app is closed.`
      : 'Kept on this phone only — they can alert just while the app is open. Set a to-do list in Settings for reminders that survive the phone being closed.'),
  );
  where.className = 'scope-note' + (hasList ? '' : ' warn');

  const list = $('#reminder-list');
  const items = goals.reminders();
  if (!items.length) {
    list.replaceChildren(emptyNote('No reminders.'));
    return;
  }
  const frag = document.createDocumentFragment();
  for (const r of items) {
    const card = el('div', 'card' + (r.done ? ' done' : ''));
    const left = el('div');
    const name = el('div', 'name');
    const cb = el('input');
    cb.type = 'checkbox';
    cb.checked = r.done;
    cb.onchange = () => { goals.updateReminder(r.id, { done: cb.checked }); renderReminders(); };
    name.append(cb, document.createTextNode(r.text));
    left.append(name);
    const bits = [];
    if (r.due) bits.push(formatDue(r.due));
    bits.push(r.pushedTo ? 'on the hub' : 'this phone');
    left.append(el('div', 'state', bits.join(' · ')));
    const controls = el('div', 'controls');
    if (!r.pushedTo && state.settings.todoEntity) {
      controls.append(btn('Send to hub', async () => {
        try {
          await goals.pushToHub(r, state.settings.todoEntity);
          toast('Sent to Home Assistant.');
          renderReminders();
        } catch (err) { toast(ha.explain(err), true); }
      }, 'btn accent'));
    }
    controls.append(btn('✕', async () => {
      if (await confirmSheet('Delete reminder', r.text)) { goals.removeReminder(r.id); renderReminders(); }
    }, 'btn'));
    card.append(left, controls);
    frag.append(card);
  }
  list.replaceChildren(frag);
}

async function newReminder() {
  const v = await sheet({
    title: 'New reminder',
    fields: [
      { name: 'text', label: 'Remind me to', value: '', placeholder: 'Call the landlord', required: true },
      { name: 'due', label: 'When', type: 'datetime-local', value: '' },
      { name: 'note', label: 'Note', type: 'textarea', value: '' },
    ],
    submitLabel: 'Add',
  });
  if (!v) return;
  const r = goals.createReminder(v);
  if (state.settings.todoEntity) {
    try { await goals.pushToHub(r, state.settings.todoEntity); }
    catch (err) { toast('Saved on this phone. ' + ha.explain(err), true); }
  } else {
    await goals.requestAlerts();
  }
  renderReminders();
}

function checkDueReminders() {
  for (const r of goals.dueReminders()) {
    goals.fireAlert(state.settings.name || 'Jarvis', r.text);
    goals.markNotified(r.id);
    toast(`Reminder: ${r.text}`);
  }
}

function formatDue(due) {
  const t = Date.parse(due.length === 10 ? due + 'T09:00' : due);
  if (!Number.isFinite(t)) return due;
  const d = new Date(t);
  return d.toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function timeAgo(ts) {
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}

// ---------- actions: apps, people, documents ----------
/* Everything that leaves the browser goes through here, so there is one place
 * that knows what the phone can and cannot be asked to do. */
async function runAction(a) {
  switch (a.kind) {
    case 'open':
      actions.openUrl(a.app.url);
      return `Opening ${a.app.name}.`;
    case 'email':
      return composeEmail(a);
    case 'sms':
      actions.openUrl(actions.smsUrl(a.to, a.body));
      return `Opening a message to ${a.name || a.to}.`;
    case 'whatsapp':
      actions.openUrl(actions.whatsappUrl(a.to, a.body));
      return `Opening WhatsApp for ${a.name || a.to}.`;
    case 'call':
      actions.openUrl(`tel:${a.to.replace(/[^\d+]/g, '')}`);
      return `Calling ${a.name || a.to}.`;
    case 'maps':
      actions.openUrl(`https://maps.google.com/?q=${encodeURIComponent(a.query)}`);
      return `Opening directions to ${a.query}.`;
    case 'shortcut':
      if (actions.platform() !== 'ios') throw new Error('Shortcuts is an iPhone app; this phone does not have it.');
      actions.openUrl(actions.shortcutUrl(a.name, a.text));
      return `Running the "${a.name}" shortcut.`;
    case 'doc':
      return newDocument(a.title, a.body);
    case 'share':
      await actions.shareText({ title: a.title, text: a.text, url: a.url });
      return 'Shared.';
    default:
      throw new Error(`I do not know how to "${a.kind}".`);
  }
}

/* Two ways to send, and they are genuinely different. Compose hands a filled-in
 * draft to the mail app and you tap send. Hub send goes out from Home Assistant
 * with the phone untouched, but only to the recipient the hub is set up for. */
async function composeEmail(a) {
  const canHub = Boolean(state.settings.notifyEntity);
  const v = await sheet({
    title: `Email ${a.name || a.to || ''}`.trim(),
    fields: [
      { name: 'to', label: 'To', type: 'email', value: a.to || '', required: !canHub },
      { name: 'subject', label: 'Subject', value: a.subject || '' },
      { name: 'body', label: 'Message', type: 'textarea', rows: 6, value: a.body || '' },
      ...(canHub ? [{
        name: 'viaHub', label: `Send now through the hub (${state.settings.notifyEntity})`,
        type: 'checkbox', value: false,
        hint: 'Leave unticked to open your mail app with this filled in. Ticked, Home Assistant sends it to its configured recipient and the To field above is ignored.',
      }] : []),
    ],
    submitLabel: canHub ? 'Go' : 'Open mail app',
  });
  if (!v) return null;

  if (v.viaHub) {
    const target = await actions.sendViaHub({
      entityId: state.settings.notifyEntity,
      subject: v.subject,
      message: v.body,
    });
    return `Sent through ${target}.`;
  }
  actions.openUrl(actions.mailtoUrl({ to: v.to, subject: v.subject, body: v.body }));
  return 'Opening your mail app with the draft.';
}

async function newDocument(title = '', body = '') {
  const v = await sheet({
    title: 'New document',
    fields: [
      { name: 'title', label: 'Title', value: title, required: true },
      { name: 'body', label: 'Text', type: 'textarea', rows: 8, value: body,
        hint: 'A line starting with # or ## becomes a bold heading.' },
    ],
    submitLabel: actions.canShare(true) ? 'Create & share' : 'Create & download',
  });
  if (!v) return null;
  try {
    const { shared, name } = await actions.shareDoc({ title: v.title, body: v.body, filename: v.title });
    return shared ? `${name} is ready — pick Word or Docs from the share sheet.` : `${name} downloaded. Open it from Files.`;
  } catch (err) {
    if (err?.name === 'AbortError') return null; // user dismissed the share sheet
    throw err;
  }
}

function renderApps() {
  const grid = $('#app-grid');
  const list = actions.apps();
  if (!list.length) {
    grid.replaceChildren(emptyNote('No apps yet. Tap Add.'));
  } else {
    const frag = document.createDocumentFragment();
    for (const a of list) {
      const tile = btn('', () => act_open(a), 'app-tile');
      tile.replaceChildren(el('span', 'app-emoji', a.emoji), el('span', 'app-name', a.name));
      tile.oncontextmenu = (ev) => { ev.preventDefault(); removeAppPrompt(a); };
      frag.append(tile);
    }
    grid.replaceChildren(frag);
  }

  const people = actions.people();
  const pl = $('#people-list');
  if (!people.length) {
    pl.replaceChildren(emptyNote('No people yet. Add someone and you can say "email Nassima" or "call Mum".'));
    return;
  }
  const frag = document.createDocumentFragment();
  for (const p of people) {
    const card = el('div', 'card');
    const left = el('div');
    left.append(el('div', 'name', p.name));
    left.append(el('div', 'state', [p.email, p.phone].filter(Boolean).join(' · ') || 'no details yet'));
    const controls = el('div', 'controls icon-row');
    if (p.email) controls.append(iconBtn('\u2709', 'Email ' + p.name, () => doAction({ kind: 'email', to: p.email, name: p.name })));
    if (p.phone) {
      controls.append(iconBtn('\u{1F4AC}', 'WhatsApp ' + p.name, () => doAction({ kind: 'whatsapp', to: p.phone, name: p.name })));
      controls.append(iconBtn('\u{1F4DE}', 'Call ' + p.name, () => doAction({ kind: 'call', to: p.phone, name: p.name })));
    }
    controls.append(iconBtn('\u22EF', 'Edit ' + p.name, () => editPerson(p)));
    card.append(left, controls);
    frag.append(card);
  }
  pl.replaceChildren(frag);
}

function act_open(a) { doAction({ kind: 'open', app: a }); }

function iconBtn(glyph, label, onClick) {
  const b = btn(glyph, onClick, 'btn btn-icon');
  b.setAttribute('aria-label', label);
  b.title = label;
  return b;
}

async function doAction(a) {
  try {
    const msg = await runAction(a);
    if (msg) toast(msg);
  } catch (err) {
    toast(err.message, true);
  }
}

async function removeAppPrompt(a) {
  if (await confirmSheet('Remove app', `Take ${a.name} off this list? It does not uninstall anything.`, 'Remove')) {
    actions.removeApp(a.id);
    renderApps();
  }
}

async function addApp() {
  const unused = actions.APP_CATALOG.filter((c) =>
    !actions.apps().some((a) => a.id === c.id) && (!c.ios || actions.platform() === 'ios'));

  const extra = el('div', 'sheet-extra');
  if (unused.length) {
    extra.append(el('div', 'field-label', 'Or pick a known one'));
    const row = el('div', 'chip-row');
    for (const c of unused) {
      row.append(btn(`${c.emoji} ${c.name}`, () => {
        document.querySelector('.sheet-backdrop')?.remove();
        actions.addApp(c);
        renderApps();
        toast(`${c.name} added.`);
      }, 'chip'));
    }
    extra.append(row);
  }
  extra.append(el('p', 'muted small',
    'A custom app needs its link. An https address opens the app when it claims that link; a scheme like spotify: or myapp:// works too. Long-press a tile to remove it.'));

  const v = await sheet({
    title: 'Add an app',
    fields: [
      { name: 'name', label: 'Name', value: '', placeholder: 'Telegram' },
      { name: 'emoji', label: 'Icon', value: '\u{1F4F2}' },
      { name: 'url', label: 'Link or scheme', value: '', placeholder: 'https://web.telegram.org/' },
    ],
    extra,
    submitLabel: 'Add',
  });
  if (!v || !v.name || !v.url) return;
  actions.addApp(v);
  renderApps();
}

async function editPerson(existing) {
  const v = await sheet({
    title: existing ? existing.name : 'Add someone',
    fields: [
      { name: 'name', label: 'Name', value: existing?.name || '', required: true },
      { name: 'email', label: 'Email', type: 'email', value: existing?.email || '' },
      { name: 'phone', label: 'Phone', type: 'tel', value: existing?.phone || '',
        hint: 'Include the country code, like +971 50 123 4567, so WhatsApp and calls work.' },
    ],
    extra: existing
      ? btn('Remove', async () => {
          document.querySelector('.sheet-backdrop')?.remove();
          if (await confirmSheet('Remove person', `Remove ${existing.name}?`, 'Remove')) {
            actions.removePerson(existing.id);
            renderApps();
          }
        }, 'danger')
      : undefined,
    submitLabel: 'Save',
  });
  if (!v) return;
  if (existing) actions.updatePerson(existing.id, v);
  else actions.addPerson(v);
  renderApps();
}

// ---------- settings ----------
function fillSettings() {
  const f = $('#settings-form');
  for (const [k, v] of Object.entries(state.settings)) {
    const input = f.elements[k];
    if (!input) continue;
    if (input.type === 'checkbox') input.checked = Boolean(v);
    else input.value = v ?? '';
  }
}

function readSettings() {
  const f = $('#settings-form');
  const next = { ...state.settings };
  for (const k of Object.keys(SETTINGS_DEFAULTS)) {
    const input = f.elements[k];
    if (!input) continue;
    next[k] = input.type === 'checkbox' ? input.checked : input.value.trim();
  }
  return next;
}

async function testConnection(s) {
  if (!s.url || !s.token) throw new Error('Enter both the URL and the token.');
  if (!/^https:\/\//i.test(s.url) && !/^http:\/\/(localhost|127\.|192\.168\.|10\.)/.test(s.url)) {
    throw new Error('This site runs on HTTPS, so the browser will block a plain http:// Home Assistant URL. Use Home Assistant Cloud or Tailscale HTTPS.');
  }
  const prev = state.settings;
  ha.configure({ settings: s, demo: false });
  try {
    const cfg = await ha.getConfig();
    return `Connected to "${cfg.location_name}" running Home Assistant ${cfg.version}.`;
  } finally {
    ha.configure({ settings: prev, demo: !prev.url });
  }
}

async function findNotifyTarget() {
  const out = $('#test-result');
  out.textContent = 'Looking...';
  const draft = readSettings();
  ha.configure({ settings: draft, demo: !draft.url });
  try {
    const targets = await ha.listNotifyTargets();
    if (!targets.length) {
      out.textContent = 'No notify entities found. Add the SMTP integration in Home Assistant and give it a recipient, then try again.';
      return;
    }
    ha.configure({ settings: state.settings, demo: !state.settings.url });
    const v = await sheet({
      title: 'Hub email target',
      fields: [{ name: 'notifyEntity', label: 'Notify entity', type: 'select', value: draft.notifyEntity, options: targets.map((t) => ({ value: t.id, label: t.name })) }],
    });
    if (!v) return;
    $('#settings-form').elements.notifyEntity.value = v.notifyEntity;
    out.textContent = 'Chosen. Tap Save to keep it.';
  } catch (err) {
    out.textContent = ha.explain(err);
  } finally {
    ha.configure({ settings: state.settings, demo: !state.settings.url });
  }
}

async function findTodoList() {
  const out = $('#test-result');
  out.textContent = 'Looking…';
  const prev = state.settings;
  const draft = readSettings();
  ha.configure({ settings: draft, demo: !draft.url });
  try {
    const lists = await ha.listTodoLists();
    if (!lists.length) {
      out.textContent = 'No to-do lists found. Add the "Local to-do" integration in Home Assistant, then try again.';
      return;
    }
    ha.configure({ settings: prev, demo: !prev.url });
    const v = await sheet({
      title: 'Reminder list',
      fields: [{ name: 'todoEntity', label: 'List', type: 'select', value: draft.todoEntity, options: lists.map((l) => ({ value: l.id, label: l.name })) }],
    });
    if (!v) return;
    $('#settings-form').elements.todoEntity.value = v.todoEntity;
    out.textContent = 'Chosen. Tap Save to keep it.';
  } catch (err) {
    out.textContent = ha.explain(err);
  } finally {
    ha.configure({ settings: state.settings, demo: !state.settings.url });
  }
}

function exportData() {
  const payload = {
    kind: 'jarvis-backup',
    version: 1,
    exportedAt: new Date().toISOString(),
    agents: agents.exportAll(),
    skills: skills.exportAll(),
    goals: goals.exportAll(),
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = el('a');
  a.href = url;
  a.download = `jarvis-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast('Backup downloaded. It has no token in it.');
}

async function importData(file) {
  try {
    const data = JSON.parse(await file.text());
    if (data?.kind !== 'jarvis-backup') throw new Error('That is not a Jarvis backup file.');
    const n = agents.importAll(data.agents || []) + skills.importAll(data.skills || []) + goals.importAll(data.goals || {});
    renderAgentStrip(); renderMessages(); renderSkills(); renderGoals(); renderDevices();
    toast(`Imported ${n} item${n === 1 ? '' : 's'}.`);
  } catch (err) {
    toast(err.message, true);
  }
}

async function teamAction(kind) {
  const out = $('#team-result');
  team.configure(readSettings());
  if (!team.enabled()) {
    out.textContent = 'Fill in all three fields first.';
    return;
  }
  out.textContent = 'Working…';
  try {
    if (kind === 'test') {
      const n = await team.test();
      out.textContent = `Connected. The workspace holds ${n} item${n === 1 ? '' : 's'}.`;
    } else if (kind === 'push') {
      const n = await team.push({ agents: agents.exportAll(), skills: skills.exportAll() });
      out.textContent = `Pushed ${n} item${n === 1 ? '' : 's'} to the workspace.`;
    } else {
      const { agents: a, skills: s } = await team.pull();
      const n = agents.importAll(a) + skills.importAll(s);
      renderAgentStrip(); renderMessages(); renderSkills(); renderDevices();
      out.textContent = `Pulled ${n} item${n === 1 ? '' : 's'} from the workspace.`;
    }
  } catch (err) {
    out.textContent = err.message;
  } finally {
    team.configure(state.settings);
  }
}

// ---------- navigation ----------
function show(view) {
  state.view = view;
  for (const v of $$('.view')) v.hidden = v.id !== `view-${view}`;
  for (const b of $$('.tabbar button')) b.classList.toggle('active', b.dataset.view === view);
  // The page is the scroller and it is shared by every tab, so a tall list left
  // behind would land the next tab halfway down itself.
  if (view !== 'chat') window.scrollTo(0, 0);
  if (view === 'devices') refresh();
  if (view === 'chat') { renderAgentStrip(); renderMessages(); }
  if (view === 'skills') renderSkills();
  if (view === 'goals') renderGoals();
  if (view === 'apps') renderApps();
}

function startTimers() {
  clearInterval(state.pollTimer);
  clearInterval(state.alertTimer);
  state.pollTimer = setInterval(() => {
    if (document.visibilityState === 'visible' && state.view === 'devices' && !state.demo) refresh();
  }, POLL_MS);
  state.alertTimer = setInterval(checkDueReminders, ALERT_MS);
}

// ---------- boot ----------
function boot() {
  syncClients();
  agents.ensureSeeded(state.settings);
  setStatus();
  fillSettings();
  setupVoice();

  $$('.tabbar button').forEach((b) => { b.onclick = () => show(b.dataset.view); });
  $('#btn-refresh').onclick = refresh;
  $('#search').oninput = (ev) => { state.query = ev.target.value; renderDevices(); };

  $('#chat-form').onsubmit = (ev) => { ev.preventDefault(); send($('#chat-input').value); };
  $('#btn-agents').onclick = manageAgents;

  $('#btn-record').onclick = () => {
    if (skills.isRecording()) { finishRecording(); return; }
    skills.startRecording();
    renderRecBar();
    toast('Recording. Use the Devices tab, then tap Save as skill.');
    show('devices');
  };
  $('#rec-save').onclick = finishRecording;
  $('#rec-cancel').onclick = () => { skills.cancelRecording(); renderRecBar(); };
  $('#btn-skill-add').onclick = newSkill;

  $('#btn-app-add').onclick = addApp;
  $('#btn-person-add').onclick = () => editPerson(null);
  $('#btn-doc-new').onclick = () => doAction({ kind: 'doc', title: '' });

  $('#btn-goal-add').onclick = newGoal;
  $('#btn-reminder-add').onclick = newReminder;

  $('#settings-form').onsubmit = (ev) => {
    ev.preventDefault();
    state.settings = readSettings();
    save(KEYS.settings, state.settings);
    syncClients();
    toast('Saved.');
    setStatus();
    show('devices');
  };
  $('#btn-test').onclick = async () => {
    const out = $('#test-result');
    out.textContent = 'Testing…';
    try { out.textContent = await testConnection(readSettings()); }
    catch (err) { out.textContent = ha.explain(err); }
  };
  $('#btn-find-todo').onclick = findTodoList;
  $('#btn-find-notify').onclick = findNotifyTarget;
  $('#btn-ws-new').onclick = () => {
    $('#settings-form').elements.workspace.value = team.newWorkspaceKey();
    $('#team-result').textContent = 'New key generated. Tap Save, then share it with the people you want in this workspace.';
  };
  $('#btn-ws-show').onclick = () => {
    const i = $('#settings-form').elements.workspace;
    i.type = i.type === 'password' ? 'text' : 'password';
  };
  $('#btn-team-test').onclick = () => teamAction('test');
  $('#btn-team-push').onclick = () => teamAction('push');
  $('#btn-team-pull').onclick = () => teamAction('pull');

  $('#btn-export').onclick = exportData;
  $('#btn-import').onclick = () => $('#import-file').click();
  $('#import-file').onchange = (ev) => {
    const f = ev.target.files?.[0];
    if (f) importData(f);
    ev.target.value = '';
  };

  $('#btn-reset').onclick = async () => {
    if (!await confirmSheet('Forget everything', 'Remove the saved URL, token, agents, skills, goals and reminders from this phone?', 'Forget')) return;
    clearAll();
    location.reload();
  };

  renderAgentStrip();
  renderMessages();
  renderRecBar();
  refresh();
  startTimers();
  checkDueReminders();

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    refresh();
    checkDueReminders();
  });

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
}

boot();
