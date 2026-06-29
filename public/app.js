const messagesEl = document.getElementById('messages');
const promptEl   = document.getElementById('prompt');
const composerEl = document.getElementById('composer');
const sendBtn    = document.getElementById('send');

const conversation = [];

// ── Quick-action buttons ──────────────────────────────────────────────────
document.querySelectorAll('[data-prompt]').forEach(btn => {
  btn.addEventListener('click', () => {
    promptEl.value = btn.dataset.prompt;
    promptEl.focus();
  });
});

// ── Composer ─────────────────────────────────────────────────────────────
promptEl.addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    composerEl.requestSubmit();
  }
});

composerEl.addEventListener('submit', async e => {
  e.preventDefault();
  const text = promptEl.value.trim();
  if (!text) return;

  promptEl.value = '';
  sendBtn.disabled = true;

  appendMsg('user', text);
  conversation.push({ role: 'user', content: text });

  const thinking = appendMsg('assistant', '…', 'msg--thinking');

  try {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: conversation })
    });

    if (!res.ok) {
      const err = await res.text();
      throw new Error(err || `HTTP ${res.status}`);
    }

    const data = await res.json();
    const reply = data.reply || data.choices?.[0]?.message?.content || '(no response)';

    thinking.remove();
    appendMsg('assistant', reply);
    conversation.push({ role: 'assistant', content: reply });
  } catch (err) {
    thinking.remove();
    appendMsg('error', `Error: ${err.message}`);
  } finally {
    sendBtn.disabled = false;
    promptEl.focus();
  }
});

function appendMsg(role, text, extraClass = '') {
  const div = document.createElement('div');
  div.className = `msg msg--${role}${extraClass ? ' ' + extraClass : ''}`;
  div.textContent = text;
  messagesEl.appendChild(div);
  messagesEl.scrollTop = messagesEl.scrollHeight;
  return div;
}
