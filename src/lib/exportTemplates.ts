import type { BotRecord } from '../types/app';

export interface ExportFile {
  filename: string;
  language: string;
  content: string;
}

export function generateBotExportFiles(bot: BotRecord): ExportFile[] {
  const safeSlug =
    bot.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'md-cyber-bot';

  const engineModel =
    bot.modelType === 'ollama'
      ? bot.ollamaModel || 'llama3.2'
      : bot.modelType === 'gemini-3.5-flash-lite'
        ? 'gemini-3.5-flash-lite'
        : 'gemini-helium';

  const isOllama = bot.modelType === 'ollama';

  const packageJson = JSON.stringify(
    {
      name: safeSlug,
      version: '1.0.0',
      private: true,
      type: 'module',
      scripts: {
        start: 'node index.js',
      },
      dependencies: isOllama
        ? { dotenv: '^17.2.3', express: '^4.21.2' }
        : { '@google/genai': '^2.4.0', dotenv: '^17.2.3', express: '^4.21.2' },
    },
    null,
    2
  );

  const envExample = isOllama
    ? [
        'PORT=3000',
        `OLLAMA_BASE_URL=${bot.webhookUrl || 'https://your-ollama-server.example.com'}`,
        `OLLAMA_MODEL=${engineModel}`,
        ...(bot.platform === 'telegram' ? ['TELEGRAM_BOT_TOKEN=YOUR_TELEGRAM_TOKEN'] : []),
        ...(bot.platform === 'discord' ? ['DISCORD_BOT_TOKEN=YOUR_DISCORD_TOKEN'] : []),
      ].join('\n')
    : [
        'PORT=3000',
        'GEMINI_API_KEY=YOUR_GEMINI_API_KEY',
        `MODEL_NAME=${engineModel}`,
        ...(bot.platform === 'telegram' ? ['TELEGRAM_BOT_TOKEN=YOUR_TELEGRAM_TOKEN'] : []),
        ...(bot.platform === 'discord' ? ['DISCORD_BOT_TOKEN=YOUR_DISCORD_TOKEN'] : []),
      ].join('\n');

  const safeSystemPrompt = JSON.stringify(
    bot.systemPrompt ||
      'أنت بوت ذكاء اصطناعي آمن وملتزم بضوابط السلامة، تجيب باللغة العربية بوضوح واحترافية.'
  );

  const aiCallSnippet = isOllama
    ? `async function generateReply(userText) {
  const baseUrl = process.env.OLLAMA_BASE_URL;
  const model = process.env.OLLAMA_MODEL || '${engineModel}';
  const res = await fetch(\`\${baseUrl}/api/chat\`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      stream: false,
      messages: [
        { role: 'system', content: SYSTEM_INSTRUCTION },
        { role: 'user', content: userText },
      ],
    }),
  });
  if (!res.ok) throw new Error(\`Ollama error: \${res.status}\`);
  const data = await res.json();
  return data.message?.content ?? '';
}`
    : `const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

async function generateReply(userText) {
  const interaction = await ai.interactions.create({
    model: process.env.MODEL_NAME || '${engineModel}',
    system_instruction: SYSTEM_INSTRUCTION,
    input: userText,
    store: false,
  });
  return interaction.output_text ?? '';
}`;

  const telegramSnippet =
    bot.platform === 'telegram'
      ? `
// نقطة استقبال Webhook لتيليجرام
app.post('/webhook/telegram', async (req, res) => {
  res.sendStatus(200);
  const message = req.body?.message;
  const chatId = message?.chat?.id;
  const text = message?.text;
  if (!chatId || !text || !process.env.TELEGRAM_BOT_TOKEN) return;

  try {
    const reply = await generateReply(text);
    await fetch(\`https://api.telegram.org/bot\${process.env.TELEGRAM_BOT_TOKEN}/sendMessage\`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: reply.slice(0, 4000) }),
    });
  } catch (err) {
    console.error('Telegram handler error:', err);
  }
});`
      : '';

  const indexJs = `${isOllama ? '' : "import { GoogleGenAI } from '@google/genai';\n"}import 'dotenv/config';
import express from 'express';

const app = express();
app.use(express.json({ limit: '1mb' }));

const PORT = Number(process.env.PORT) || 3000;
const SAFETY_RULE =
  'التزم بضوابط السلامة وارفض أي طلبات للاختراق أو البرمجيات الخبيثة أو المحتوى الضار.';
const SYSTEM_INSTRUCTION = SAFETY_RULE + '\\n\\n' + ${safeSystemPrompt};

${aiCallSnippet}

app.get('/health', (_req, res) => {
  res.json({ ok: true, bot: ${JSON.stringify(bot.name)}, platform: ${JSON.stringify(bot.platform)} });
});

app.post('/webhook', async (req, res) => {
  const prompt = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  if (!prompt) {
    res.status(400).json({ error: 'message is required' });
    return;
  }
  try {
    const reply = await generateReply(prompt);
    res.json({ reply });
  } catch (err) {
    console.error('Bot error:', err);
    res.status(500).json({ error: 'Failed to generate reply' });
  }
});
${telegramSnippet}

app.listen(PORT, '0.0.0.0', () => {
  console.log(\`${bot.name} running on port \${PORT}\`);
});
`;

  const dockerfile = `FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm install --omit=dev
COPY . .
EXPOSE 3000
CMD ["npm", "start"]
`;

  const readmeMd = `# ${bot.name}

${bot.description || 'بوت ذكاء اصطناعي مُصدّر من منصة Md cyber Studio.'}

- المنصة المستهدفة: ${bot.platform}
- النموذج المستخدم: ${isOllama ? `Ollama (${engineModel})` : engineModel}

## التشغيل الدائم 24/7 على سيرفر حقيقي

### 1) عبر Docker (VPS أو أي مزود سحابي)
\`\`\`bash
cp .env.example .env
# عدّل القيم داخل .env
docker build -t ${safeSlug} .
docker run -d --restart unless-stopped --env-file .env -p 3000:3000 ${safeSlug}
\`\`\`

### 2) عبر PM2 على خادم Ubuntu Linux
\`\`\`bash
npm install --omit=dev
cp .env.example .env
npm install -g pm2
pm2 start index.js --name ${safeSlug}
pm2 save
pm2 startup
\`\`\`

### 3) عبر Google Cloud Run
\`\`\`bash
gcloud run deploy ${safeSlug} --source . --region europe-west1 --allow-unauthenticated
\`\`\`

${
  bot.platform === 'telegram'
    ? `### ربط Telegram Webhook\n\`\`\`bash\ncurl "https://api.telegram.org/bot<TELEGRAM_BOT_TOKEN>/setWebhook?url=https://YOUR_DOMAIN/webhook/telegram"\n\`\`\`\n`
    : ''
}
`;

  return [
    { filename: 'index.js', language: 'javascript', content: indexJs },
    { filename: 'package.json', language: 'json', content: packageJson },
    { filename: 'Dockerfile', language: 'dockerfile', content: dockerfile },
    { filename: '.env.example', language: 'bash', content: envExample },
    { filename: 'README.md', language: 'markdown', content: readmeMd },
  ];
}

export function downloadTextFile(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
