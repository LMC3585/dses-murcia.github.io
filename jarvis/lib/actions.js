/* Actions: the things Jarvis can do on the phone that are not Home Assistant.
 *
 * What a web app is allowed to do, and what it is not:
 *  - It CAN hand a URL to the operating system, which opens the matching app.
 *    https links open the native app when that app claims them; mailto:, tel:,
 *    sms:, shortcuts:// and ms-word: are handled by the OS the same way.
 *  - It CAN hand text and files to any app through the system share sheet.
 *  - It CANNOT see or control an app once it opens, read the screen, tap buttons
 *    for you, or do any of it while the phone is locked. No website can; the OS
 *    sandbox forbids it. Anything that must happen unattended goes to the hub.
 *
 * So "open Gmail" and "draft this email" are real here. "Send this without me"
 * is real only through the hub. Those are different buttons, labelled as such.
 */
import { load, save, uid } from './store.js';
import { callService } from './ha.js';
import { buildDocx, safeFilename } from './docx.js';

const APPS_KEY = 'jarvis.apps.v1';
const PEOPLE_KEY = 'jarvis.people.v1';

export function platform() {
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return 'other';
}

/* https links are deliberate: a universal link opens the installed app and
 * falls back to the website when it is missing, where a custom scheme just
 * fails silently. Custom schemes are used only where there is no web target. */
export const APP_CATALOG = [
  { id: 'gmail', name: 'Gmail', emoji: '\u{1F4E7}', url: 'https://mail.google.com/' },
  { id: 'outlook', name: 'Outlook', emoji: '\u{1F4E8}', url: 'https://outlook.com/' },
  { id: 'gcal', name: 'Calendar', emoji: '\u{1F4C5}', url: 'https://calendar.google.com/' },
  { id: 'drive', name: 'Drive', emoji: '\u{1F4C1}', url: 'https://drive.google.com/' },
  { id: 'gdocs', name: 'Docs', emoji: '\u{1F4C4}', url: 'https://docs.google.com/document/' },
  { id: 'word', name: 'Word', emoji: '\u{1F4DD}', url: 'https://www.office.com/launch/word' },
  { id: 'excel', name: 'Excel', emoji: '\u{1F4CA}', url: 'https://www.office.com/launch/excel' },
  { id: 'maps', name: 'Maps', emoji: '\u{1F5FA}', url: 'https://maps.google.com/' },
  { id: 'youtube', name: 'YouTube', emoji: '\u{1F4FA}', url: 'https://www.youtube.com/' },
  { id: 'spotify', name: 'Spotify', emoji: '\u{1F3B5}', url: 'https://open.spotify.com/' },
  { id: 'whatsapp', name: 'WhatsApp', emoji: '\u{1F4AC}', url: 'https://web.whatsapp.com/' },
  { id: 'photos', name: 'Photos', emoji: '\u{1F5BC}', url: 'https://photos.google.com/' },
  { id: 'phone', name: 'Phone', emoji: '\u{1F4DE}', url: 'tel:' },
  { id: 'messages', name: 'Messages', emoji: '\u{1F4F1}', url: 'sms:' },
  { id: 'mail', name: 'Mail', emoji: '✉️', url: 'mailto:' },
  // iOS only. Shortcuts is the bridge to on-device automation this app cannot do itself.
  { id: 'shortcuts', name: 'Shortcuts', emoji: '⚙️', url: 'shortcuts://', ios: true },
];

const DEFAULT_APP_IDS = ['gmail', 'gcal', 'maps', 'whatsapp', 'word', 'spotify'];

const state = {
  apps: load(APPS_KEY, null),
  people: load(PEOPLE_KEY, []),
};

if (!Array.isArray(state.apps)) {
  const ios = platform() === 'ios';
  state.apps = APP_CATALOG
    .filter((a) => DEFAULT_APP_IDS.includes(a.id) && (!a.ios || ios))
    .map((a) => ({ ...a }));
  save(APPS_KEY, state.apps);
}

// ---------- apps ----------
export function apps() { return state.apps; }

export function addApp(app) {
  const entry = {
    id: app.id || uid('app'),
    name: app.name || 'App',
    emoji: app.emoji || '\u{1F4F2}',
    url: app.url || '',
  };
  if (state.apps.some((a) => a.id === entry.id)) entry.id = uid('app');
  state.apps.push(entry);
  save(APPS_KEY, state.apps);
  return entry;
}

export function removeApp(id) {
  state.apps = state.apps.filter((a) => a.id !== id);
  save(APPS_KEY, state.apps);
}

export function findApp(name) {
  const n = String(name || '').toLowerCase().trim();
  if (!n) return null;
  return state.apps.find((a) => a.name.toLowerCase() === n)
    || state.apps.find((a) => a.name.toLowerCase().startsWith(n))
    || APP_CATALOG.find((a) => a.name.toLowerCase() === n)
    || APP_CATALOG.find((a) => a.name.toLowerCase().startsWith(n))
    || null;
}

// ---------- people ----------
export function people() { return state.people; }

export function addPerson(p) {
  const entry = { id: uid('person'), name: p.name || '', email: p.email || '', phone: p.phone || '' };
  state.people.push(entry);
  save(PEOPLE_KEY, state.people);
  return entry;
}

export function updatePerson(id, patch) {
  const p = state.people.find((x) => x.id === id);
  if (!p) return null;
  Object.assign(p, patch);
  save(PEOPLE_KEY, state.people);
  return p;
}

export function removePerson(id) {
  state.people = state.people.filter((p) => p.id !== id);
  save(PEOPLE_KEY, state.people);
}

export function findPerson(name) {
  const n = String(name || '').toLowerCase().trim();
  if (!n) return null;
  return state.people.find((p) => p.name.toLowerCase() === n)
    || state.people.find((p) => p.name.toLowerCase().split(' ')[0] === n)
    || state.people.find((p) => p.name.toLowerCase().includes(n))
    || null;
}

/* Phone numbers for tel:/sms: keep a leading +; wa.me wants digits only. */
function telNumber(s) { return String(s || '').replace(/[^\d+]/g, ''); }
function waNumber(s) { return String(s || '').replace(/\D/g, ''); }

// ---------- opening things ----------
export function openUrl(url) {
  if (!url) throw new Error('Nothing to open.');
  // A plain assignment is what the OS hands to the app registered for the scheme.
  // There is no callback and no way to know whether an app took it.
  window.location.href = url;
}

export function mailtoUrl({ to = '', subject = '', body = '', cc = '' }) {
  const q = new URLSearchParams();
  if (subject) q.set('subject', subject);
  if (body) q.set('body', body);
  if (cc) q.set('cc', cc);
  const qs = q.toString().replace(/\+/g, '%20'); // mail apps read + literally
  return `mailto:${encodeURIComponent(to).replace(/%40/g, '@')}${qs ? '?' + qs : ''}`;
}

export function smsUrl(to, body) {
  // iOS wants &body= after a ; separator, Android uses ?body=. Both tolerate ?body=.
  const n = telNumber(to);
  return `sms:${n}${body ? `?body=${encodeURIComponent(body)}` : ''}`;
}

export function whatsappUrl(to, body) {
  const n = waNumber(to);
  const q = body ? `?text=${encodeURIComponent(body)}` : '';
  return n ? `https://wa.me/${n}${q}` : `https://wa.me/${q}`;
}

export function shortcutUrl(name, text) {
  const q = new URLSearchParams({ name });
  if (text) { q.set('input', 'text'); q.set('text', text); }
  return `shortcuts://run-shortcut?${q.toString()}`;
}

/* Word opens a document over http/https only, per Microsoft's URI scheme docs,
 * so this needs the file already hosted somewhere reachable. */
export function wordOpenUrl(httpsUrl) {
  if (!/^https?:\/\//i.test(httpsUrl)) throw new Error('Word can only open a document from an http or https address.');
  return `ms-word:ofe|u|${httpsUrl}`;
}

export function canShare(withFiles = false) {
  if (!navigator.share) return false;
  if (!withFiles) return true;
  return typeof navigator.canShare === 'function';
}

export async function shareText({ title, text, url }) {
  if (!navigator.share) throw new Error('This browser has no share sheet. Copy the text instead.');
  await navigator.share({ title, text, url });
}

export async function shareDoc({ title, body, filename }) {
  const blob = buildDocx({ title, body });
  const name = safeFilename(filename || title);
  const file = new File([blob], name, { type: blob.type });

  if (navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file], title: title || name });
    return { shared: true, name };
  }
  // No file sharing: download it, which lands in Files and opens in Word from there.
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return { shared: false, name };
}

// ---------- sending email for real, through the hub ----------
/* notify.send_message delivers to whatever recipient its notify entity is
 * configured for in Home Assistant. The recipient is NOT chosen per message:
 * that is set when you add the recipient to the SMTP integration. */
export async function sendViaHub({ entityId, subject, message }) {
  if (!entityId) throw new Error('No hub notify target chosen. Pick one in Settings.');
  if (entityId.startsWith('notify.')) {
    await callService('notify', 'send_message', { entity_id: entityId, title: subject || '', message });
    return entityId;
  }
  // A bare service name is the older style: notify.<service>.
  await callService('notify', entityId, { title: subject || '', message });
  return `notify.${entityId}`;
}

// ---------- spoken and typed commands ----------
const STOP = /\b(please|now|for me|jarvis)\b/gi;

/* Returns an action object, or null when nothing matches and the text should
 * go to the conversation agent instead. */
export function parseCommand(raw) {
  const text = String(raw || '').trim().replace(STOP, '').replace(/\s+/g, ' ').trim();
  if (!text) return null;

  // Matched case-insensitively against the original text, never a lower-cased
  // copy, so captured names, subjects and message bodies keep their capitals.
  let m = /^(?:open|launch|start|go to)\s+(?:the\s+)?(.+?)(?:\s+app)?$/i.exec(text);
  if (m) {
    const app = findApp(m[1]);
    if (app) return { kind: 'open', app };
  }

  m = /^(?:run|trigger)\s+shortcut\s+(.+)$/i.exec(text);
  if (m) return { kind: 'shortcut', name: m[1] };

  m = /^(?:email|mail|send (?:an? )?email to|write to)\s+(.+?)(?:\s+about\s+(.+?))?(?:\s+saying\s+(.+))?$/i.exec(text);
  if (m) {
    const person = findPerson(m[1]);
    const looksLikeEmail = /\S+@\S+\.\S+/.test(m[1]);
    if (person || looksLikeEmail) {
      return {
        kind: 'email',
        to: person?.email || m[1],
        name: person?.name || m[1],
        subject: sentence(m[2]),
        body: sentence(m[3]),
      };
    }
  }

  m = /^(?:text|message|sms)\s+(.+?)(?:\s+saying\s+(.+))?$/i.exec(text);
  if (m) {
    const person = findPerson(m[1]);
    if (person?.phone) return { kind: 'sms', to: person.phone, name: person.name, body: sentence(m[2]) };
  }

  m = /^(?:whatsapp|wa)\s+(.+?)(?:\s+saying\s+(.+))?$/i.exec(text);
  if (m) {
    const person = findPerson(m[1]);
    if (person?.phone) return { kind: 'whatsapp', to: person.phone, name: person.name, body: sentence(m[2]) };
  }

  m = /^(?:call|ring|phone)\s+(.+)$/i.exec(text);
  if (m) {
    const person = findPerson(m[1]);
    if (person?.phone) return { kind: 'call', to: person.phone, name: person.name };
  }

  m = /^(?:directions to|navigate to|take me to)\s+(.+)$/i.exec(text);
  if (m) return { kind: 'maps', query: m[1] };

  m = /^(?:new|draft|write|create)(?: an?)? (?:document|doc|letter|word document)(?:\s+(?:called|titled|about)\s+)?(.*)$/i.exec(text);
  if (m) return { kind: 'doc', title: sentence(m[1]) || 'Untitled' };

  return null;
}

/* Spoken text arrives lower-cased; give it back a capital so it reads properly. */
function sentence(s) {
  const v = String(s ?? '').trim();
  if (!v) return '';
  // Dictation arrives all lower case; a typed capital is left alone.
  return v[0].toUpperCase() + v.slice(1);
}

export function describeAction(a) {
  switch (a.kind) {
    case 'open': return `Open ${a.app.name}`;
    case 'email': return `Email ${a.name || a.to}`;
    case 'sms': return `Text ${a.name || a.to}`;
    case 'whatsapp': return `WhatsApp ${a.name || a.to}`;
    case 'call': return `Call ${a.name || a.to}`;
    case 'maps': return `Directions to ${a.query}`;
    case 'shortcut': return `Run shortcut "${a.name}"`;
    case 'doc': return `New document: ${a.title}`;
    case 'share': return 'Share';
    default: return a.kind;
  }
}
