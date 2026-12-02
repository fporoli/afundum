// The website's chatbot (src/layout.mjs adds it when the site has the API's address, SITE_CONTACT_URL): a button that
// opens a small chat. Questions go to the API's public/chat, which answers from this website's texts only (an AI on
// Azure OpenAI in Switzerland); "Talk to a person" sends name, e-mail, message and the conversation to public/chat/handover
// (a mail to Apensum, and a support conversation the operators answer in the app). Its answers come into this chat:
// the API hands out a token (kept in this tab only), with which the chat asks public/chat/support for answers while the
// tab is visible (a static site has no socket) and writes on through public/chat/support/message. Messages are put in
// as text, never as HTML. The conversation stays in this tab (sessionStorage) so it survives a page change; the API
// keeps nothing of a conversation with the chatbot alone.
(() => {
  const script = document.currentScript;
  if (!script || !script.dataset.api) return;
  const api = script.dataset.api;
  const lang = script.dataset.lang || 'de';
  let t = {};
  try {
    t = JSON.parse(script.dataset.texts || '{}');
  } catch {
    return;
  }
  const KEY = 'apensum-chat';
  const load = () => {
    try {
      const v = JSON.parse(sessionStorage.getItem(KEY) || 'null');
      return v && Array.isArray(v.messages) ? v : null;
    } catch {
      return null;
    }
  };
  // `support`: the conversation with a person ({ token, toPerson: whether the input goes to them, seen: answer ids }).
  const state = load() || { open: false, messages: [] };
  const save = () => {
    try {
      sessionStorage.setItem(KEY, JSON.stringify(state));
    } catch {
      /* private window: the chat just starts over on the next page */
    }
  };

  const el = (tag, props = {}, ...children) => {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v);
    }
    for (const c of children) if (c != null) node.append(c);
    return node;
  };

  const launcher = el('button', { class: 'chat-launcher', type: 'button', 'aria-expanded': 'false', 'aria-controls': 'chat-panel' },
    el('span', { class: 'chat-launcher-dot', 'aria-hidden': 'true' }), el('span', { text: t.open }));
  const log = el('div', { class: 'chat-log', 'aria-live': 'polite' });
  const input = el('textarea', { class: 'chat-input', rows: '2', maxlength: '800', placeholder: t.placeholder, 'aria-label': t.placeholder });
  const sendBtn = el('button', { class: 'btn btn-primary btn-sm', type: 'submit', text: t.send });
  const form = el('form', { class: 'chat-form' }, input, sendBtn);
  const personBtn = el('button', { class: 'chat-link', type: 'button', text: t.person });
  const handover = el('form', { class: 'chat-handover', hidden: '' });
  const panel = el('section', { class: 'chat-panel', id: 'chat-panel', role: 'dialog', 'aria-label': t.title, hidden: '' },
    el('header', { class: 'chat-head' },
      el('div', {}, el('strong', { text: t.title }), el('p', { class: 'chat-sub', text: t.subtitle })),
      el('button', { class: 'chat-close', type: 'button', 'aria-label': t.close, text: '×', onclick: () => toggle(false) })),
    log, handover, form,
    el('footer', { class: 'chat-foot' }, personBtn, el('a', { href: script.dataset.about || '#', text: t.about })));
  document.body.append(launcher, panel);

  const bubble = (role, text, by) => {
    if (role !== 'operator') return el('p', { class: `chat-msg chat-${role}`, text });
    return el('div', { class: 'chat-msg chat-operator' }, el('strong', { class: 'chat-by', text: by ? `${by}, ${t.operator}` : t.operator }), el('span', { text }));
  };
  // What the chatbot gets: its own conversation, without what went to a person and their answers.
  const botHistory = () => state.messages.filter((m) => (m.role === 'user' || m.role === 'assistant') && !m.toPerson).slice(-10);
  const render = () => {
    log.replaceChildren(bubble('assistant', t.greeting), ...state.messages.map((m) => bubble(m.role, m.content, m.by)));
    log.scrollTop = log.scrollHeight;
    const toPerson = !!(state.support && state.support.toPerson);
    input.placeholder = toPerson ? t.personPlaceholder : t.placeholder;
    input.setAttribute('aria-label', input.placeholder);
    personBtn.textContent = !state.support ? t.person : toPerson ? t.toBot : t.toPerson;
    launcher.classList.toggle('chat-launcher-new', !!state.unread);
    launcher.lastChild.textContent = state.unread ? t.newAnswer : t.open;
  };
  const toggle = (open) => {
    state.open = open;
    save();
    panel.hidden = !open;
    launcher.setAttribute('aria-expanded', String(open));
    launcher.hidden = open;
    if (open) {
      state.unread = false;
      save();
      render();
      input.focus();
    } else launcher.focus();
  };
  launcher.addEventListener('click', () => toggle(true));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !panel.hidden) toggle(false);
  });

  const post = async (path, body) => {
    const res = await fetch(`${api}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) });
    return res.json();
  };
  const errorText = (code) => t[`error_${code}`] || t.error_failed;

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const question = input.value.trim();
    if (!question || sendBtn.disabled) return;
    state.messages.push({ role: 'user', content: question });
    input.value = '';
    sendBtn.disabled = true;
    render();
    const thinking = bubble('assistant', t.thinking);
    thinking.classList.add('chat-thinking');
    log.append(thinking);
    log.scrollTop = log.scrollHeight;
    if (state.support && state.support.toPerson) {
      state.messages[state.messages.length - 1].toPerson = true;
      try {
        const data = await post('/support/message', { token: state.support.token, body: question });
        if (!data || !data.ok) {
          if (data && data.error === 'not-found') state.support = null;
          state.messages.push({ role: 'assistant', content: errorText(data && data.error) });
        }
      } catch {
        state.messages.push({ role: 'assistant', content: t.error_failed });
      }
      sendBtn.disabled = false;
      thinking.remove();
      save();
      render();
      input.focus();
      return;
    }
    try {
      const data = await post('', { lang, messages: botHistory() });
      if (data && data.ok && data.answer) state.messages.push({ role: 'assistant', content: data.answer });
      else state.messages.push({ role: 'assistant', content: errorText(data && data.error) });
    } catch {
      state.messages.push({ role: 'assistant', content: t.error_failed });
    }
    sendBtn.disabled = false;
    save();
    render();
    input.focus();
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      form.requestSubmit();
    }
  });

  // Talk to a person: name, e-mail and the message (the last question as a start), with the conversation. Once a
  // conversation with a person runs, the button switches the input between them and the chatbot.
  personBtn.addEventListener('click', () => {
    if (state.support) {
      state.support.toPerson = !state.support.toPerson;
      save();
      render();
      input.focus();
      return;
    }
    const last = [...state.messages].reverse().find((m) => m.role === 'user');
    const field = (name, label, { tag = 'input', ...attrs }) => el('label', { class: 'chat-field' }, el('span', { text: label }), el(tag, { name, ...attrs }));
    handover.replaceChildren(
      el('p', { text: t.personIntro }),
      field('name', t.name, { required: '', maxlength: '120', autocomplete: 'name' }),
      field('email', t.email, { type: 'email', required: '', maxlength: '200', autocomplete: 'email' }),
      field('phone', t.phone, { type: 'tel', maxlength: '30', autocomplete: 'tel' }),
      field('message', t.message, { tag: 'textarea', rows: '3', required: '', maxlength: '3000' }),
      // A field people don't see: a bot that fills it in sends nothing.
      el('input', { name: 'website', class: 'chat-hp', tabindex: '-1', autocomplete: 'off', 'aria-hidden': 'true' }),
      el('div', { class: 'chat-actions' },
        el('button', { class: 'btn btn-primary btn-sm', type: 'submit', text: t.submit }),
        el('button', { class: 'chat-link', type: 'button', text: t.back, onclick: () => { handover.hidden = true; form.hidden = false; } })),
    );
    if (last) handover.querySelector('[name="message"]').value = last.content;
    handover.hidden = false;
    form.hidden = true;
    handover.querySelector('[name="name"]').focus();
  });
  handover.addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(handover));
    const button = handover.querySelector('button[type="submit"]');
    button.disabled = true;
    let result;
    try {
      result = await post('/handover', { lang, ...data, messages: botHistory() });
    } catch {
      result = { ok: false, error: 'failed' };
    }
    button.disabled = false;
    if (result && result.ok) {
      state.messages.push({ role: 'user', content: data.message, toPerson: true });
      state.messages.push({ role: 'assistant', content: t.handed });
      if (typeof result.token === 'string') {
        state.support = { token: result.token, toPerson: true, seen: [] };
        schedule();
      }
      save();
      handover.hidden = true;
      form.hidden = false;
      render();
    } else {
      const old = handover.querySelector('.chat-error');
      if (old) old.remove();
      handover.prepend(el('p', { class: 'chat-error', role: 'alert', text: errorText(result && result.error) }));
    }
  });

  // The answers of a person: asked for while the tab is visible (every 20 s, at once when it shows again).
  let timer = null;
  const poll = async () => {
    timer = null;
    if (!state.support || document.hidden) return;
    try {
      const data = await post('/support', { token: state.support.token });
      if (data && data.ok && Array.isArray(data.messages)) {
        const seen = new Set(state.support.seen);
        const fresh = data.messages.filter((m) => m.author === 'operator' && !seen.has(m.id));
        if (fresh.length) {
          for (const m of fresh) {
            state.messages.push({ role: 'operator', content: String(m.body), by: m.by ? String(m.by) : '' });
            state.support.seen.push(m.id);
          }
          if (panel.hidden) state.unread = true;
          save();
          render();
        }
      } else if (data && data.error === 'not-found') {
        // Deleted (30 days after the last message): the chat goes on with the chatbot.
        state.support = null;
        save();
        render();
      }
    } catch {
      /* offline for a moment: the next round asks again */
    }
    schedule();
  };
  function schedule() {
    if (timer || !state.support || document.hidden) return;
    timer = setTimeout(poll, 20000);
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !state.support) return;
    if (timer) clearTimeout(timer);
    timer = null;
    void poll();
  });

  render();
  if (state.open) toggle(true);
  if (state.support) void poll();
})();
