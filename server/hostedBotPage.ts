import { escapeXml } from './androidBuilder.ts';

export interface HostedBotRecord {
  slug: string;
  name: string;
  description: string;
  systemPrompt: string;
  commands: string[];
  welcomeMessage: string;
  ownerKey: string;
  createdAt: string;
  messagesHandled: number;
  telegramEnvVar?: string;
  telegramUsername?: string;
}

export function renderHostedBotPage(bot: HostedBotRecord): string {
  const safeName = escapeXml(bot.name);
  const safeDesc = escapeXml(bot.description);
  const safeWelcome = escapeXml(
    bot.welcomeMessage || `أهلاً بك في ${bot.name}. كيف يمكنني مساعدتك اليوم؟`
  );
  const commandsJson = JSON.stringify(bot.commands.slice(0, 6));
  const slugJson = JSON.stringify(bot.slug);

  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeName} · Md cyber Studio</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&display=swap" rel="stylesheet" />
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: 'IBM Plex Sans Arabic', system-ui, sans-serif;
      background: #090E17;
      color: #F1F5F9;
      display: flex;
      flex-direction: column;
      height: 100dvh;
    }
    header {
      padding: 16px 20px;
      background: #0D1320;
      border-bottom: 1px solid #1E293B;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    header h1 { margin: 0; font-size: 16px; font-weight: 700; color: #FFFFFF; }
    header p { margin: 4px 0 0; font-size: 12px; color: #94A3B8; }
    .tag {
      font-size: 11px;
      color: #6EE7B7;
      border: 1px solid rgba(16, 185, 129, 0.35);
      padding: 4px 10px;
      border-radius: 6px;
      white-space: nowrap;
    }
    #messages {
      flex: 1;
      overflow-y: auto;
      padding: 20px;
      display: flex;
      flex-direction: column;
      gap: 12px;
      max-width: 860px;
      width: 100%;
      margin: 0 auto;
    }
    .msg {
      padding: 12px 14px;
      border-radius: 12px;
      font-size: 14px;
      line-height: 1.7;
      white-space: pre-wrap;
      word-break: break-word;
      max-width: 85%;
    }
    .msg.assistant {
      align-self: flex-start;
      background: #111827;
      border: 1px solid #1E293B;
      color: #E2E8F0;
    }
    .msg.user {
      align-self: flex-end;
      background: #2563EB;
      color: #FFFFFF;
    }
    #cmds {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      padding: 0 20px 10px;
      max-width: 860px;
      width: 100%;
      margin: 0 auto;
    }
    #cmds button {
      background: #111827;
      color: #93C5FD;
      border: 1px solid #1E293B;
      border-radius: 6px;
      padding: 5px 10px;
      font-size: 12px;
      font-family: inherit;
      cursor: pointer;
    }
    #cmds button:hover { background: #1E293B; }
    form {
      border-top: 1px solid #1E293B;
      background: #0D1320;
      padding: 12px 20px;
    }
    .form-inner {
      max-width: 860px;
      margin: 0 auto;
      display: flex;
      gap: 10px;
    }
    input[type="text"] {
      flex: 1;
      background: #090E17;
      border: 1px solid #334155;
      color: #F8FAFC;
      padding: 11px 14px;
      border-radius: 10px;
      font-size: 14px;
      font-family: inherit;
      outline: none;
    }
    input[type="text"]:focus { border-color: #3B82F6; }
    button[type="submit"] {
      background: #2563EB;
      color: #FFFFFF;
      border: none;
      border-radius: 10px;
      padding: 0 20px;
      font-size: 14px;
      font-weight: 600;
      font-family: inherit;
      cursor: pointer;
    }
    button[type="submit"]:disabled { opacity: 0.6; cursor: not-allowed; }
  </style>
</head>
<body>
  <header>
    <div>
      <h1>${safeName}</h1>
      <p>${safeDesc}</p>
    </div>
    <span class="tag">بوت مستضاف · آمن</span>
  </header>
  <main id="messages">
    <div class="msg assistant">${safeWelcome}</div>
  </main>
  <div id="cmds"></div>
  <form id="chat-form">
    <div class="form-inner">
      <input id="prompt" type="text" placeholder="اكتب رسالتك هنا..." autocomplete="off" required />
      <button id="send-btn" type="submit">إرسال</button>
    </div>
  </form>
  <script>
    const SLUG = ${slugJson};
    const COMMANDS = ${commandsJson};
    const messagesEl = document.getElementById('messages');
    const form = document.getElementById('chat-form');
    const input = document.getElementById('prompt');
    const sendBtn = document.getElementById('send-btn');
    const cmdsEl = document.getElementById('cmds');
    const history = [];

    function appendMessage(role, text) {
      const div = document.createElement('div');
      div.className = 'msg ' + role;
      div.textContent = text;
      messagesEl.appendChild(div);
      messagesEl.scrollTop = messagesEl.scrollHeight;
      return div;
    }

    COMMANDS.forEach((cmd) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = cmd;
      btn.addEventListener('click', () => {
        input.value = cmd;
        input.focus();
      });
      cmdsEl.appendChild(btn);
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text || sendBtn.disabled) return;
      input.value = '';
      sendBtn.disabled = true;
      appendMessage('user', text);
      history.push({ role: 'user', content: text });
      const pending = appendMessage('assistant', 'جاري التفكير...');
      try {
        const res = await fetch('/api/hosted-bots/' + encodeURIComponent(SLUG) + '/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ messages: history.slice(-12) }),
        });
        const data = await res.json();
        if (!res.ok) {
          pending.textContent = data.error || 'حدث خطأ أثناء الاتصال بالبوت.';
        } else {
          const reply = data.output || 'لم أتمكن من الرد حالياً.';
          pending.textContent = reply;
          history.push({ role: 'assistant', content: reply });
        }
      } catch {
        pending.textContent = 'تعذّر الاتصال بالخادم حالياً.';
      } finally {
        sendBtn.disabled = false;
        input.focus();
      }
    });
  </script>
</body>
</html>`;
}
