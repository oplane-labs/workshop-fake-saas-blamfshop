(() => {
  const btn = document.getElementById('chat-toggle');
  const panel = document.getElementById('chat-panel');
  const log = document.getElementById('chat-log');
  const form = document.getElementById('chat-form');
  const input = document.getElementById('chat-input');
  const KEY = 'blomp';
  const state = JSON.parse(sessionStorage.getItem(KEY) || '{"open":false,"messages":[]}');
  const save = () => sessionStorage.setItem(KEY, JSON.stringify(state));

  const TABLE = /^\s*\|/;
  const LIST = /^\s*([-*]|\d+\.)\s/;
  const HEADING = /^#{1,6}\s/;
  const isBlock = (l) => TABLE.test(l) || LIST.test(l) || HEADING.test(l);
  const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const inline = (s) => esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>');
  const cells = (row, tag) => row.trim().replace(/^\||\|$/g, '').split('|').map((c) => `<${tag}>${inline(c.trim())}</${tag}>`).join('');

  // Model output is untrusted (prompt injection), so every text fragment goes through esc() before becoming HTML.
  function markdown(text) {
    const lines = text.split('\n');
    const out = [];
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      if (TABLE.test(line)) {
        const rows = [];
        while (i < lines.length && TABLE.test(lines[i])) rows.push(lines[i++]);
        const [head, ...body] = rows.filter((r) => !/^[\s|:-]+$/.test(r));
        out.push(`<table><thead><tr>${cells(head, 'th')}</tr></thead><tbody>${body.map((r) => `<tr>${cells(r, 'td')}</tr>`).join('')}</tbody></table>`);
      } else if (LIST.test(line)) {
        const ordered = (l) => /^\s*\d/.test(l);
        const tag = ordered(line) ? 'ol' : 'ul';
        const items = [];
        while (i < lines.length && LIST.test(lines[i]) && ordered(lines[i]) === ordered(line)) items.push(`<li>${inline(lines[i++].replace(LIST, ''))}</li>`);
        out.push(`<${tag}>${items.join('')}</${tag}>`);
      } else if (HEADING.test(line)) {
        out.push(`<p><strong>${inline(line.replace(HEADING, ''))}</strong></p>`);
        i++;
      } else if (line.trim()) {
        const para = [inline(lines[i++])];
        while (i < lines.length && lines[i].trim() && !isBlock(lines[i])) para.push(inline(lines[i++]));
        out.push(`<p>${para.join('<br>')}</p>`);
      } else {
        i++;
      }
    }
    return out.join('');
  }

  function render(el, role, text) {
    if (role === 'assistant') el.innerHTML = markdown(text);
    else el.textContent = text;
  }
  function add(role, text) {
    const el = document.createElement('div');
    el.className = 'chat-msg ' + role;
    render(el, role, text);
    log.appendChild(el);
    log.scrollTop = log.scrollHeight;
    return el;
  }

  state.messages.forEach((m) => add(m.role, m.content));
  panel.hidden = !state.open;
  btn.addEventListener('click', () => {
    panel.hidden = !panel.hidden;
    state.open = !panel.hidden;
    save();
    if (!panel.hidden) input.focus();
  });
  document.getElementById('chat-new').addEventListener('click', () => {
    state.messages = [];
    save();
    log.replaceChildren(log.firstElementChild);
    input.focus();
  });
  document.querySelector('form[action="/logout"]')?.addEventListener('submit', () => sessionStorage.removeItem(KEY));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    add('user', text);
    const turns = [...state.messages, { role: 'user', content: text }];
    input.disabled = true;
    const pending = add('assistant', '…');
    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ messages: turns }),
      });
      const data = await res.json();
      render(pending, 'assistant', data.reply || data.error || 'Something went wrong.');
      log.scrollTop = log.scrollHeight;
      if (data.reply) {
        state.messages = [...turns, { role: 'assistant', content: data.reply }];
        save();
      }
    } catch {
      pending.textContent = 'Could not reach support chat.';
    } finally {
      input.disabled = false;
      input.focus();
    }
  });
})();
