/* Shared DOM helpers. Everything builds nodes and sets textContent:
 * no innerHTML anywhere, so device names, agent replies and synced
 * workspace rows can never inject markup into the page.
 */
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

export function el(tag, cls = '', text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

export function btn(label, onClick, cls = 'btn') {
  const b = el('button', cls, label);
  b.type = 'button';
  b.onclick = onClick;
  return b;
}

let toastTimer;
export function toast(text, isError = false) {
  const t = $('#toast');
  if (!t) return;
  t.textContent = text;
  t.className = 'toast' + (isError ? ' error' : '');
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, isError ? 6000 : 3500);
}

export function emptyNote(text) {
  return el('p', 'muted small empty-note', text);
}

/* A bottom sheet built from a field spec. Resolves with the values, or null if
 * dismissed. Fields: {name, label, type, value, options, hint, rows, required}. */
export function sheet({ title, fields = [], submitLabel = 'Save', extra }) {
  return new Promise((resolve) => {
    const back = el('div', 'sheet-backdrop');
    const panel = el('form', 'sheet');
    panel.append(el('h2', 'sheet-title', title));

    const body = el('div', 'sheet-body');
    const inputs = new Map();

    for (const f of fields) {
      const wrap = el('label', 'field');
      wrap.append(el('span', 'field-label', f.label));
      let input;
      if (f.type === 'select') {
        input = el('select');
        for (const o of f.options || []) {
          const opt = el('option', '', o.label);
          opt.value = o.value;
          input.append(opt);
        }
        input.value = f.value ?? '';
      } else if (f.type === 'textarea') {
        input = el('textarea');
        input.rows = f.rows || 3;
        input.value = f.value ?? '';
      } else if (f.type === 'checkbox') {
        wrap.className = 'field row';
        input = el('input');
        input.type = 'checkbox';
        input.checked = Boolean(f.value);
        wrap.prepend(input);
      } else {
        input = el('input');
        input.type = f.type || 'text';
        input.value = f.value ?? '';
        if (f.placeholder) input.placeholder = f.placeholder;
        if (f.inputmode) input.inputMode = f.inputmode;
      }
      input.name = f.name;
      if (f.required) input.required = true;
      if (f.type !== 'checkbox') wrap.append(input);
      if (f.hint) wrap.append(el('small', 'muted', f.hint));
      inputs.set(f.name, input);
      body.append(wrap);
    }

    if (extra) body.append(extra);
    panel.append(body);

    const actions = el('div', 'sheet-actions');
    const cancel = btn('Cancel', () => close(null), 'secondary');
    const submit = el('button', 'primary', submitLabel);
    submit.type = 'submit';
    actions.append(cancel, submit);
    panel.append(actions);

    panel.onsubmit = (ev) => {
      ev.preventDefault();
      const out = {};
      for (const [name, input] of inputs) {
        out[name] = input.type === 'checkbox' ? input.checked : input.value.trim();
      }
      close(out);
    };
    back.onclick = (ev) => { if (ev.target === back) close(null); };

    function close(value) {
      document.removeEventListener('keydown', onKey);
      back.remove();
      resolve(value);
    }
    function onKey(ev) { if (ev.key === 'Escape') close(null); }
    document.addEventListener('keydown', onKey);

    back.append(panel);
    document.body.append(back);
    const first = [...inputs.values()][0];
    if (first && first.type !== 'checkbox') setTimeout(() => first.focus(), 50);
  });
}

export function confirmSheet(title, message, danger = 'Delete') {
  return new Promise((resolve) => {
    const back = el('div', 'sheet-backdrop');
    const panel = el('div', 'sheet');
    panel.append(el('h2', 'sheet-title', title), el('p', 'muted', message));
    const actions = el('div', 'sheet-actions');
    actions.append(
      btn('Cancel', () => close(false), 'secondary'),
      btn(danger, () => close(true), 'danger'),
    );
    panel.append(actions);
    back.onclick = (ev) => { if (ev.target === back) close(false); };
    function close(v) { back.remove(); resolve(v); }
    back.append(panel);
    document.body.append(back);
  });
}
