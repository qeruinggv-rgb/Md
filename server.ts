import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import express, { type Request, type Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import {
  createNativeAndroidProjectFiles,
  getGitHubApkConfig,
  isValidSlug,
  pushAndCompileApkOnGitHub,
  type AndroidProjectFiles,
  type GeneratedAppMeta,
} from './server/androidBuilder.ts';
import type { HostedBotRecord } from './server/hostedBotPage.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const SAFETY_GUARDRAIL_PREFIX =
  'أنت مساعد ذكاء اصطناعي آمن وملتزم بضوابط السلامة والأخلاق. ارفض بوضوح أي طلب يتعلق بإنشاء برمجيات خبيثة، استغلال الثغرات، الاختراق غير المصرح به، الهجمات السيبرانية، أو تجاوز القيود الأمنية، واقترح بدلاً من ذلك بدائل دفاعية أو تعليمية آمنة.';

const MD_CYBER_SYSTEM_INSTRUCTION = `${SAFETY_GUARDRAIL_PREFIX}

اسمك هو "Md cyber"، مساعد تقني متقدم باللغة العربية (وتدعم الإنجليزية عند الحاجة) متخصص في:
- هندسة وتطوير بوتات الذكاء الاصطناعي (Telegram, Discord, Webhook, Web).
- إعداد بيئات النشر الحقيقية على الخوادم الدائمة 24/7 (Docker, Cloud Run, VPS Linux, systemd, PM2).
- الأمن السيبراني الدفاعي، أفضل ممارسات الحماية، مراجعة الكود الآمن، وتحليل المخاطر المسموح به.
- تصميم وتوثيق واجهات API لنماذج Gemini وOllama.

قواعد الأسلوب:
- أجب بدقة ووضوح وبأسلوب عملي مباشر دون مبالغة.
- عند كتابة كود، استخدم تنسيق Markdown واضح مع توضيح متغيرات البيئة اللازمة بدون أي مفاتيح سرية مكتوبة داخل الكود.
- لا تدّعِ أنك "بدون قيود" أو خارج سياسات الأمان.`;

interface ChatMessageInput {
  role: 'user' | 'assistant';
  content: string;
}

const MODEL_CATALOG = [
  {
    id: 'md-cyber',
    name: 'Md cyber',
    provider: 'md-cyber',
    engine: 'gemini-3.5-flash-lite',
    description:
      'مساعد تقني عربي متخصص في بناء البوتات، الأمن السيبراني الدفاعي، وتجهيز ملفات النشر للخوادم الدائمة 24/7 مع التزام كامل بضوابط السلامة.',
    endpoint: '/api/chat',
    requiresExternalUrl: false,
    recommendedUse: 'الدردشة التقنية وتصميم وهندسة البوتات',
  },
  {
    id: 'gemini-helium',
    name: 'Gemini Helium',
    provider: 'gemini',
    engine: 'gemini-helium',
    description:
      'نموذج Google Gemini السريع والمتوازن للمحادثات العامة، البرمجة، والتلخيص عبر خادم التطبيق الآمن.',
    endpoint: '/api/chat',
    requiresExternalUrl: false,
    recommendedUse: 'المحادثات اليومية، الكتابة، والبرمجة',
  },
  {
    id: 'gemini-3.5-flash-lite',
    name: 'Gemini Flash Lite',
    provider: 'gemini',
    engine: 'gemini-3.5-flash-lite',
    description:
      'نسخة خفيفة وسريعة الاستجابة للمهام البسيطة، الردود الفورية، وتكامل البوتات ذات الحجم الكبير.',
    endpoint: '/api/chat',
    requiresExternalUrl: false,
    recommendedUse: 'الردود السريعة وبوتات خدمة العملاء',
  },
  {
    id: 'ollama',
    name: 'Ollama (سيرفر خارجي)',
    provider: 'ollama',
    engine: 'ollama',
    description:
      'اتصال مباشر بنسخة Ollama عامة مستضافة على سيرفرك الخاص (مثل Llama 3.2 أو Qwen أو Mistral) عبر HTTPS.',
    endpoint: '/api/chat',
    requiresExternalUrl: true,
    recommendedUse: 'تشغيل النماذج مفتوحة المصدر على خادمك المستقل',
  },
] as const;

function sanitizeMessages(raw: unknown): ChatMessageInput[] {
  if (!Array.isArray(raw)) return [];
  const cleaned = raw
    .slice(-24)
    .map((item) => {
      if (!item || typeof item !== 'object') return null;
      const role = (item as { role?: unknown }).role === 'assistant' ? 'assistant' : 'user';
      const content = typeof (item as { content?: unknown }).content === 'string'
        ? (item as { content: string }).content.trim().slice(0, 12000)
        : '';
      if (!content) return null;
      return { role, content } as ChatMessageInput;
    })
    .filter((m): m is ChatMessageInput => m !== null);

  // Drop leading assistant messages and merge consecutive same-role turns
  const normalized: ChatMessageInput[] = [];
  for (const msg of cleaned) {
    if (normalized.length === 0 && msg.role === 'assistant') continue;
    const prev = normalized[normalized.length - 1];
    if (prev && prev.role === msg.role) {
      prev.content = `${prev.content}\n\n${msg.content}`.slice(0, 12000);
    } else {
      normalized.push({ role: msg.role, content: msg.content });
    }
  }
  return normalized;
}

function validateOllamaUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    const host = parsed.hostname.toLowerCase();
    // Block loopback, private RFC1918, link-local, and cloud metadata endpoints (SSRF guard)
    if (
      host === 'localhost' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host === 'metadata.google.internal' ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function parseSdkErrorDetails(err: unknown): {
  statusCode: number;
  errorStatus: string;
  errorMessage: string;
} {
  const anyErr = err as {
    name?: string;
    statusCode?: number;
    status?: number;
    message?: string;
    error?: { code?: number; status?: string; message?: string };
    data$?: {
      httpMeta?: { response?: { status?: number } };
      error?: { code?: number; status?: string; message?: string };
    };
  };
  const statusCode = Number(
    anyErr?.data$?.error?.code ??
      anyErr?.data$?.httpMeta?.response?.status ??
      anyErr?.error?.code ??
      anyErr?.statusCode ??
      anyErr?.status ??
      0
  );
  const errorStatus = String(
    anyErr?.data$?.error?.status ??
      anyErr?.error?.status ??
      (anyErr?.name === 'GeminiTimeoutError' ? 'DEADLINE_EXCEEDED' : '')
  );
  const errorMessage = String(
    anyErr?.data$?.error?.message ??
      anyErr?.error?.message ??
      anyErr?.message ??
      'Unknown Gemini API error'
  );
  return { statusCode, errorStatus, errorMessage };
}

function isRetryableGeminiError(err: unknown): boolean {
  const { statusCode, errorStatus } = parseSdkErrorDetails(err);
  if ((err as { name?: string })?.name === 'GeminiTimeoutError') return false;
  return (
    statusCode === 429 ||
    statusCode === 500 ||
    statusCode === 502 ||
    statusCode === 503 ||
    statusCode === 504 ||
    errorStatus === 'UNAVAILABLE' ||
    errorStatus === 'INTERNAL' ||
    errorStatus === 'DEADLINE_EXCEEDED'
  );
}

function isTransientUpstreamUnavailable(err: unknown): boolean {
  const { statusCode, errorStatus } = parseSdkErrorDetails(err);
  return (
    (err as { name?: string })?.name === 'GeminiTimeoutError' ||
    statusCode === 500 ||
    statusCode === 502 ||
    statusCode === 503 ||
    statusCode === 504 ||
    errorStatus === 'UNAVAILABLE' ||
    errorStatus === 'INTERNAL' ||
    errorStatus === 'DEADLINE_EXCEEDED'
  );
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          const timeoutErr = new Error(`${label} timed out after ${timeoutMs}ms`);
          timeoutErr.name = 'GeminiTimeoutError';
          reject(timeoutErr);
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function callGeminiWithRetry<T>(fn: () => Promise<T>, maxAttempts = 2): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (attempt < maxAttempts && isRetryableGeminiError(err)) {
        await new Promise((r) => setTimeout(r, 700 * attempt));
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

function logGeminiError(scope: string, err: unknown): void {
  const { statusCode, errorStatus, errorMessage } = parseSdkErrorDetails(err);
  console.error(
    `${scope}: status=${statusCode || 'unknown'} code=${errorStatus || 'unknown'} msg=${errorMessage.slice(0, 240)}`
  );
}

function extractGeminiError(err: unknown): { status: number; message: string } {
  const { statusCode, errorStatus, errorMessage } = parseSdkErrorDetails(err);
  const combined = `${statusCode} ${errorStatus} ${errorMessage}`;
  if (
    statusCode === 401 ||
    statusCode === 403 ||
    combined.includes('API_KEY_INVALID') ||
    combined.includes('PERMISSION_DENIED')
  ) {
    return {
      status: 403,
      message:
        'تعذّر التحقق من مفتاح Gemini API على الخادم. يرجى التحقق من إعداد المفتاح في لوحة Settings > Secrets.',
    };
  }
  if (statusCode === 429 || combined.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      message:
        'تم تجاوز حصة الاستخدام الحالية لنموذج Gemini. يرجى المحاولة لاحقاً أو الترقية إلى خطة مدفوعة في Settings > Secrets.',
    };
  }
  if (statusCode === 404 || combined.includes('NOT_FOUND')) {
    return {
      status: 404,
      message: 'النموذج المحدد غير متوفر حالياً. يرجى تجربة نموذج Gemini Helium.',
    };
  }
  if (statusCode === 400 || combined.includes('INVALID_ARGUMENT')) {
    return {
      status: 400,
      message: 'تعذّر معالجة الطلب بسبب صيغة الرسالة أو طولها. يرجى بدء محادثة جديدة والمحاولة مرة أخرى.',
    };
  }
  if (statusCode >= 500 || errorStatus === 'UNAVAILABLE' || errorStatus === 'DEADLINE_EXCEEDED') {
    return {
      status: 503,
      message: 'خدمة النموذج مشغولة مؤقتاً أو تأخرت الاستجابة. يرجى المحاولة مرة أخرى بعد لحظات.',
    };
  }
  return {
    status: 500,
    message: 'حدث خطأ أثناء الاتصال بالنموذج. يرجى المحاولة مرة أخرى.',
  };
}

function buildInteractionInput(messages: ChatMessageInput[]) {
  if (messages.length === 1 && messages[0].role === 'user') {
    return messages[0].content;
  }
  return messages.map((msg) => {
    if (msg.role === 'user') {
      return {
        type: 'user_input' as const,
        content: [{ type: 'text' as const, text: msg.content }],
      };
    }
    return {
      type: 'model_output' as const,
      content: [{ type: 'text' as const, text: msg.content }],
    };
  });
}

const ADMIN_EMAIL = 'qeruinggv@gmail.com';
let cachedFirebaseApiKey: string | null = null;

function getFirebaseWebApiKey(): string {
  if (cachedFirebaseApiKey !== null) return cachedFirebaseApiKey;
  try {
    const raw = fs.readFileSync(path.resolve(__dirname, 'firebase-applet-config.json'), 'utf8');
    const parsed = JSON.parse(raw) as { apiKey?: string };
    cachedFirebaseApiKey = typeof parsed.apiKey === 'string' ? parsed.apiKey : '';
  } catch {
    cachedFirebaseApiKey = '';
  }
  return cachedFirebaseApiKey;
}

async function verifyAdminRequest(req: Request): Promise<boolean> {
  const authHeader = req.headers.authorization;
  if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) return false;
  const idToken = authHeader.slice(7).trim();
  const apiKey = getFirebaseWebApiKey();
  if (!idToken || !apiKey) return false;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
        signal: controller.signal,
      }
    );
    if (!res.ok) return false;
    const data = (await res.json()) as {
      users?: Array<{ email?: string; emailVerified?: boolean }>;
    };
    const user = data.users?.[0];
    return (
      Boolean(user?.emailVerified) &&
      user?.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase()
    );
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

function getTelegramToken(): string {
  return process.env.TELEGRAM_BOT_TOKEN?.trim() ?? '';
}

function getTelegramWebhookSecret(): string {
  const explicit = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  if (explicit) return explicit;
  const token = getTelegramToken();
  if (!token) return '';
  return crypto
    .createHmac('sha256', token)
    .update('md-cyber-telegram-webhook-v1')
    .digest('hex')
    .slice(0, 48);
}

function isValidTelegramSecret(headerValue: unknown): boolean {
  const expected = getTelegramWebhookSecret();
  if (!expected || typeof headerValue !== 'string' || !headerValue) return false;
  const a = Buffer.from(headerValue, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

const telegramRateLimitMap = new Map<string, number[]>();
const TELEGRAM_RATE_LIMIT_WINDOW_MS = 60_000;
const TELEGRAM_RATE_LIMIT_MAX = 10;

function checkTelegramRateLimit(chatKey: string): boolean {
  const now = Date.now();
  const timestamps = (telegramRateLimitMap.get(chatKey) ?? []).filter(
    (t) => now - t < TELEGRAM_RATE_LIMIT_WINDOW_MS
  );
  if (timestamps.length >= TELEGRAM_RATE_LIMIT_MAX) {
    telegramRateLimitMap.set(chatKey, timestamps);
    return false;
  }
  timestamps.push(now);
  telegramRateLimitMap.set(chatKey, timestamps);
  if (telegramRateLimitMap.size > 500) {
    for (const [key, list] of telegramRateLimitMap.entries()) {
      const fresh = list.filter((t) => now - t < TELEGRAM_RATE_LIMIT_WINDOW_MS);
      if (fresh.length === 0) telegramRateLimitMap.delete(key);
      else telegramRateLimitMap.set(key, fresh);
    }
  }
  return true;
}

async function callTelegramApi<T>(
  method: string,
  payload?: Record<string, unknown>,
  timeoutMs = 15000
): Promise<{ ok: boolean; result?: T; description?: string; error_code?: number }> {
  const token = getTelegramToken();
  if (!token) return { ok: false, description: 'TELEGRAM_BOT_TOKEN not configured' };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: payload ? 'POST' : 'GET',
      headers: payload ? { 'Content-Type': 'application/json' } : undefined,
      body: payload ? JSON.stringify(payload) : undefined,
      signal: controller.signal,
    });
    return (await res.json()) as {
      ok: boolean;
      result?: T;
      description?: string;
      error_code?: number;
    };
  } finally {
    clearTimeout(timer);
  }
}

async function sendTelegramDocument(
  chatId: number | string,
  filePath: string,
  filename: string,
  caption: string
): Promise<boolean> {
  const token = getTelegramToken();
  if (!token || !fs.existsSync(filePath)) return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 60000);
  try {
    const fileBuf = fs.readFileSync(filePath);
    const form = new FormData();
    form.append('chat_id', String(chatId));
    form.append('caption', caption.slice(0, 950));
    form.append(
      'document',
      new Blob([fileBuf], { type: 'application/vnd.android.package-archive' }),
      filename
    );
    const res = await fetch(`https://api.telegram.org/bot${token}/sendDocument`, {
      method: 'POST',
      body: form,
      signal: controller.signal,
    });
    const data = (await res.json()) as { ok?: boolean };
    return Boolean(data.ok);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

const TELEGRAM_MENU_COMMANDS = [
  { command: 'start', description: 'بدء المحادثة مع البوت' },
  { command: 'newbot', description: 'إنشاء بوت تيليجرام ذكاء اصطناعي وتشغيله' },
  { command: 'bots', description: 'عرض بوتات تيليجرام المنشأة وحالة استضافتها' },
  { command: 'usebot', description: 'تبديل الدردشة داخل تيليجرام إلى بوت أنشأته' },
  { command: 'apk', description: 'برمجة تطبيق أندرويد Kotlin أصلي وبناء APK' },
  { command: 'model', description: 'عرض النموذج النشط (Ollama أو Md cyber)' },
  { command: 'ollama', description: 'طريقة ربط خادم Ollama الخاص بك' },
  { command: 'help', description: 'عرض جميع الأوامر المتاحة' },
];

const HOSTED_SITES_DIR = path.resolve(__dirname, 'data', 'hosted-sites');
const HOSTED_SITES_INDEX_FILE = path.join(HOSTED_SITES_DIR, '_index.json');
const MAX_HOSTED_SITES = 60;
const MAX_SITE_HTML_BYTES = 120 * 1024;
const SAFE_SLUG_REGEX = /^[a-z0-9-]+$/;

interface HostedSiteMeta {
  slug: string;
  title: string;
  ownerChatKey: string;
  createdAt: string;
}

const hostedSitesIndex: HostedSiteMeta[] = [];

function loadHostedSitesIndex(): void {
  try {
    fs.mkdirSync(HOSTED_SITES_DIR, { recursive: true });
    if (fs.existsSync(HOSTED_SITES_INDEX_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(HOSTED_SITES_INDEX_FILE, 'utf8'));
      if (Array.isArray(parsed)) {
        for (const item of parsed.slice(-MAX_HOSTED_SITES)) {
          if (
            item &&
            typeof item.slug === 'string' &&
            SAFE_SLUG_REGEX.test(item.slug) &&
            typeof item.title === 'string' &&
            typeof item.ownerChatKey === 'string' &&
            typeof item.createdAt === 'string'
          ) {
            hostedSitesIndex.push(item as HostedSiteMeta);
          }
        }
      }
    }
  } catch {
    // Non-fatal startup directory initialization
  }
}

function saveHostedSite(ownerChatKey: string, title: string, html: string): HostedSiteMeta | null {
  try {
    fs.mkdirSync(HOSTED_SITES_DIR, { recursive: true });
    const slug = `site-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
    if (!SAFE_SLUG_REGEX.test(slug)) return null;
    const trimmedHtml = html.slice(0, MAX_SITE_HTML_BYTES);
    const targetPath = path.resolve(HOSTED_SITES_DIR, `${slug}.html`);
    if (!targetPath.startsWith(HOSTED_SITES_DIR + path.sep)) return null;

    fs.writeFileSync(targetPath, trimmedHtml, 'utf8');
    const meta: HostedSiteMeta = {
      slug,
      title: title.trim().slice(0, 80) || 'موقع جديد',
      ownerChatKey,
      createdAt: new Date().toISOString(),
    };
    hostedSitesIndex.push(meta);

    while (hostedSitesIndex.length > MAX_HOSTED_SITES) {
      const removed = hostedSitesIndex.shift();
      if (removed && SAFE_SLUG_REGEX.test(removed.slug)) {
        const oldPath = path.resolve(HOSTED_SITES_DIR, `${removed.slug}.html`);
        if (oldPath.startsWith(HOSTED_SITES_DIR + path.sep) && fs.existsSync(oldPath)) {
          fs.unlinkSync(oldPath);
        }
      }
    }

    fs.writeFileSync(HOSTED_SITES_INDEX_FILE, JSON.stringify(hostedSitesIndex, null, 2), 'utf8');
    return meta;
  } catch (err) {
    console.error('Failed to save hosted site:', err);
    return null;
  }
}

function readHostedSiteHtml(slug: string): string | null {
  if (!SAFE_SLUG_REGEX.test(slug) || slug.length > 64) return null;
  const targetPath = path.resolve(HOSTED_SITES_DIR, `${slug}.html`);
  if (!targetPath.startsWith(HOSTED_SITES_DIR + path.sep)) return null;
  if (!fs.existsSync(targetPath)) return null;
  try {
    return fs.readFileSync(targetPath, 'utf8');
  } catch {
    return null;
  }
}

const HOSTED_BOTS_DIR = path.resolve(__dirname, 'data', 'hosted-bots');
const HOSTED_BOTS_INDEX_FILE = path.join(HOSTED_BOTS_DIR, '_index.json');
const MAX_HOSTED_BOTS = 60;
const hostedBotsIndex: HostedBotRecord[] = [];

function loadHostedBotsIndex(): void {
  try {
    fs.mkdirSync(HOSTED_BOTS_DIR, { recursive: true });
    if (fs.existsSync(HOSTED_BOTS_INDEX_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(HOSTED_BOTS_INDEX_FILE, 'utf8'));
      if (Array.isArray(parsed)) {
        for (const item of parsed.slice(-MAX_HOSTED_BOTS)) {
          if (
            item &&
            typeof item.slug === 'string' &&
            isValidSlug(item.slug) &&
            typeof item.name === 'string' &&
            typeof item.systemPrompt === 'string'
          ) {
            hostedBotsIndex.push({
              slug: item.slug,
              name: item.name,
              description: typeof item.description === 'string' ? item.description : '',
              systemPrompt: item.systemPrompt,
              commands: Array.isArray(item.commands) ? item.commands.map(String).slice(0, 6) : [],
              welcomeMessage: typeof item.welcomeMessage === 'string' ? item.welcomeMessage : '',
              ownerKey: typeof item.ownerKey === 'string' ? item.ownerKey : 'studio',
              createdAt:
                typeof item.createdAt === 'string' ? item.createdAt : new Date().toISOString(),
              messagesHandled:
                typeof item.messagesHandled === 'number' ? item.messagesHandled : 0,
              telegramEnvVar:
                typeof item.telegramEnvVar === 'string' &&
                /^TELEGRAM_BOT_[A-Z0-9_]+_TOKEN$/.test(item.telegramEnvVar)
                  ? item.telegramEnvVar
                  : undefined,
              telegramUsername:
                typeof item.telegramUsername === 'string' ? item.telegramUsername : undefined,
            });
          }
        }
      }
    }
  } catch {
    // Non-fatal startup initialization
  }
}

function saveHostedBotsIndex(): void {
  try {
    fs.mkdirSync(HOSTED_BOTS_DIR, { recursive: true });
    fs.writeFileSync(HOSTED_BOTS_INDEX_FILE, JSON.stringify(hostedBotsIndex, null, 2), 'utf8');
  } catch (err) {
    console.error('Failed to persist hosted bots index:', err);
  }
}

async function createHostedBotFromIdea(
  ownerKey: string,
  idea: string
): Promise<HostedBotRecord> {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('NO_MODEL_CONFIGURED');
  }
  const interaction = await callGeminiWithRetry(() =>
    withTimeout(
      ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        system_instruction: `${MD_CYBER_SYSTEM_INSTRUCTION}
مهمتك هي ابتكار وتصميم بوت ذكاء اصطناعي آمن وقانوني وجاهز للاستضافة المباشرة بصيغة JSON مطابقة للمخطط. ارفض أي فكرة تتعلق بالاختراق أو السبام أو التصيد أو تجاوز القيود.`,
        input: `صمم بوت ذكاء اصطناعي متكامل ومفيد بناءً على الفكرة:\n${idea.slice(0, 1500)}`,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              name: { type: 'string', description: 'اسم قصير وجذاب للبوت.' },
              description: { type: 'string', description: 'وصف واضح ومختصر لوظيفة البوت.' },
              systemPrompt: {
                type: 'string',
                description: 'تعليمات النظام الدقيقة والآمنة التي سيتبعها البوت عند محادثة المستخدمين.',
              },
              welcomeMessage: {
                type: 'string',
                description: 'رسالة ترحيب قصيرة عند فتح دردشة البوت.',
              },
              commands: {
                type: 'array',
                items: { type: 'string' },
                description: 'قائمة من 3 إلى 5 أوامر أو اقتراحات بداية للمستخدم.',
              },
            },
            required: ['name', 'description', 'systemPrompt', 'welcomeMessage', 'commands'],
          },
        },
      }),
      25000,
      'Create hosted bot'
    )
  );

  const rawOutput = interaction.output_text?.trim() ?? '{}';
  const cleaned = rawOutput.replace(/^```(?:json)?\s*/i, '').replace(/```$/i, '').trim();
  const parsed = JSON.parse(cleaned || '{}') as Partial<HostedBotRecord>;

  const slug = `bot-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
  const bot: HostedBotRecord = {
    slug,
    name: String(parsed.name || 'بوت Md cyber').trim().slice(0, 60),
    description: String(parsed.description || idea.slice(0, 200)).trim().slice(0, 280),
    systemPrompt: String(
      parsed.systemPrompt || 'أنت مساعد ذكي ومفيد باللغة العربية وتلتزم بضوابط السلامة.'
    )
      .trim()
      .slice(0, 3500),
    welcomeMessage: String(parsed.welcomeMessage || 'أهلاً بك! كيف يمكنني مساعدتك اليوم؟')
      .trim()
      .slice(0, 400),
    commands: Array.isArray(parsed.commands)
      ? parsed.commands.map((c) => String(c).trim().slice(0, 60)).filter(Boolean).slice(0, 6)
      : ['/start', '/help'],
    ownerKey,
    createdAt: new Date().toISOString(),
    messagesHandled: 0,
  };

  hostedBotsIndex.push(bot);
  while (hostedBotsIndex.length > MAX_HOSTED_BOTS) {
    hostedBotsIndex.shift();
  }
  saveHostedBotsIndex();
  return bot;
}

const GENERATED_APPS_DIR = path.resolve(__dirname, 'data', 'generated-apps');
const GENERATED_APPS_INDEX_FILE = path.join(GENERATED_APPS_DIR, '_index.json');
const MAX_GENERATED_APPS = 40;
const generatedAppsIndex: GeneratedAppMeta[] = [];

function loadGeneratedAppsIndex(): void {
  try {
    fs.mkdirSync(GENERATED_APPS_DIR, { recursive: true });
    if (fs.existsSync(GENERATED_APPS_INDEX_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(GENERATED_APPS_INDEX_FILE, 'utf8'));
      if (Array.isArray(parsed)) {
        for (const item of parsed.slice(-MAX_GENERATED_APPS)) {
          if (item && typeof item.slug === 'string' && isValidSlug(item.slug)) {
            generatedAppsIndex.push({
              slug: item.slug,
              appName: typeof item.appName === 'string' ? item.appName : 'تطبيق أندرويد',
              packageName:
                typeof item.packageName === 'string' ? item.packageName : 'com.mdcyber.app',
              description: typeof item.description === 'string' ? item.description : '',
              ownerKey: typeof item.ownerKey === 'string' ? item.ownerKey : 'studio',
              createdAt:
                typeof item.createdAt === 'string' ? item.createdAt : new Date().toISOString(),
              apkStatus:
                item.apkStatus === 'ready' ||
                item.apkStatus === 'building' ||
                item.apkStatus === 'failed'
                  ? item.apkStatus
                  : 'not_built',
              apkFilename: typeof item.apkFilename === 'string' ? item.apkFilename : undefined,
              apkSizeBytes:
                typeof item.apkSizeBytes === 'number' ? item.apkSizeBytes : undefined,
              buildRunUrl: typeof item.buildRunUrl === 'string' ? item.buildRunUrl : undefined,
              buildError: typeof item.buildError === 'string' ? item.buildError : undefined,
              sourceFilesCount:
                typeof item.sourceFilesCount === 'number' ? item.sourceFilesCount : 0,
              isNativeKotlin: Boolean(item.isNativeKotlin),
            });
          }
        }
      }
    }

    // Recover any generated app project files not yet listed in _index.json
    const existingSlugs = new Set(generatedAppsIndex.map((a) => a.slug));
    let recovered = false;
    for (const fileName of fs.readdirSync(GENERATED_APPS_DIR)) {
      if (!fileName.endsWith('.files.json')) continue;
      const slug = fileName.slice(0, -'.files.json'.length);
      if (!isValidSlug(slug) || existingSlugs.has(slug)) continue;
      const fullPath = path.resolve(GENERATED_APPS_DIR, fileName);
      if (!fullPath.startsWith(GENERATED_APPS_DIR + path.sep)) continue;
      try {
        const files = JSON.parse(fs.readFileSync(fullPath, 'utf8')) as AndroidProjectFiles;
        const keys = Object.keys(files);
        const stringsXml = files['app/src/main/res/values/strings.xml'] || '';
        const nameMatch = stringsXml.match(/<string[^>]*name="app_name"[^>]*>([^<]+)<\/string>/i);
        const gradleKts = files['app/build.gradle.kts'] || '';
        const pkgMatch = gradleKts.match(/applicationId\s*=\s*"([^"]+)"/);
        const hasKt = keys.some((k) => k.endsWith('MainActivity.kt'));
        const hasHtml = keys.some((k) => k.endsWith('.html'));
        const stat = fs.statSync(fullPath);
        const apkPath = path.resolve(GENERATED_APPS_DIR, `${slug}.apk`);
        const hasApk = apkPath.startsWith(GENERATED_APPS_DIR + path.sep) && fs.existsSync(apkPath);

        generatedAppsIndex.push({
          slug,
          appName: nameMatch ? nameMatch[1].trim() : slug,
          packageName: pkgMatch ? pkgMatch[1].trim() : `com.mdcyber.${slug.replace(/[^a-z0-9]/g, '')}`,
          description: hasKt && !hasHtml ? 'تطبيق أندرويد Kotlin أصلي' : 'مشروع أندرويد',
          ownerKey: 'studio',
          createdAt: stat.mtime.toISOString(),
          apkStatus: hasApk ? 'ready' : 'not_built',
          apkFilename: hasApk ? `${slug}.apk` : undefined,
          apkSizeBytes: hasApk ? fs.statSync(apkPath).size : undefined,
          sourceFilesCount: keys.length,
          isNativeKotlin: hasKt && !hasHtml,
        });
        existingSlugs.add(slug);
        recovered = true;
      } catch {
        // Skip unreadable orphan file
      }
    }
    if (recovered) {
      saveGeneratedAppsIndex();
    }
  } catch {
    // Non-fatal startup initialization
  }
}

function saveGeneratedAppsIndex(): void {
  try {
    fs.mkdirSync(GENERATED_APPS_DIR, { recursive: true });
    fs.writeFileSync(
      GENERATED_APPS_INDEX_FILE,
      JSON.stringify(generatedAppsIndex, null, 2),
      'utf8'
    );
  } catch (err) {
    console.error('Failed to persist generated apps index:', err);
  }
}

function readGeneratedAppFiles(slug: string): AndroidProjectFiles | null {
  if (!isValidSlug(slug)) return null;
  const targetPath = path.resolve(GENERATED_APPS_DIR, `${slug}.files.json`);
  if (!targetPath.startsWith(GENERATED_APPS_DIR + path.sep)) return null;
  if (!fs.existsSync(targetPath)) return null;
  try {
    return JSON.parse(fs.readFileSync(targetPath, 'utf8')) as AndroidProjectFiles;
  } catch {
    return null;
  }
}

async function generateAndroidAppRecord(
  ownerKey: string,
  appPrompt: string
): Promise<{ meta: GeneratedAppMeta; files: AndroidProjectFiles }> {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('NO_MODEL_CONFIGURED');
  }

  const appSystem = `${SAFETY_GUARDRAIL_PREFIX}
مهمتك برمجة تطبيق أندرويد أصلي 100% (Native Android Kotlin + XML Layouts) — ممنوع منعاً باتاً استخدام WebView أو HTML أو JavaScript أو صفحات ويب!
استخدم فقط مكونات أندرويد الأصلية في Kotlin وAndroidX/Material Components (AppCompatActivity, LinearLayout, ScrollView, TextView, EditText, Button, SharedPreferences, Toast, AlertDialog).
صمم واجهة داكنة RTL أنيقة (خلفية #090E17، بطاقات #111827، أزرار #2563EB، نصوص واضحة بيضاء).
اجعل الكود نظيفاً وقابلاً للتجميع المباشر باستخدام Gradle 8.7 و compileSdk 34 بدون استيراد مكتبات غير قياسية أو ملفات drawable مفقودة.
ارفض برمجة تطبيقات التجسس أو الاختراق أو التصيد الاحتيالي أو سرقة البيانات أو أي محتوى ضار.
أعد النتيجة بصيغة JSON مطابقة للمخطط فقط.`;

  const interaction = await callGeminiWithRetry(() =>
    withTimeout(
      ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        system_instruction: appSystem,
        input: `صمم وبرمج تطبيق أندرويد أصلي بلغة Kotlin وملف layout XML حقيقي (بدون WebView) بناءً على الفكرة التالية:\n${appPrompt.slice(0, 1500)}`,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              appName: { type: 'string', description: 'اسم تطبيق الأندرويد (أقل من 40 حرف).' },
              mainActivityKt: {
                type: 'string',
                description:
                  'كود MainActivity.kt الكامل والأصلي بلغة Kotlin (AppCompatActivity + View lookups + منطق التطبيق الحقيقي بدون WebView).',
              },
              activityMainXml: {
                type: 'string',
                description:
                  'ملف res/layout/activity_main.xml الكامل بعناصر أندرويد الأصلية (LinearLayout/ScrollView/TextView/EditText/Button) بدون WebView وبمعرفات تطابق MainActivity.kt.',
              },
              needsInternet: {
                type: 'boolean',
                description: 'هل يحتاج التطبيق إلى صلاحية INTERNET في AndroidManifest؟',
              },
            },
            required: ['appName', 'mainActivityKt', 'activityMainXml', 'needsInternet'],
          },
        },
      }),
      35000,
      'Generate native Android Kotlin app'
    )
  );

  const rawText = (interaction.output_text ?? '{}').trim();
  const cleanedJson = rawText.replace(/^```(?:json)?\s*/i, '').replace(/```$/i, '').trim();
  const parsed = JSON.parse(cleanedJson || '{}') as {
    appName?: string;
    mainActivityKt?: string;
    activityMainXml?: string;
    needsInternet?: boolean;
  };

  const appName = String(parsed.appName || appPrompt.slice(0, 36)).trim().slice(0, 48);
  const slug = `app-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;

  const { packageName, files } = createNativeAndroidProjectFiles({
    slug,
    appName,
    description: appPrompt.slice(0, 260),
    mainActivityKt: String(parsed.mainActivityKt || ''),
    activityMainXml: String(parsed.activityMainXml || ''),
    needsInternet: Boolean(parsed.needsInternet),
  });

  fs.mkdirSync(GENERATED_APPS_DIR, { recursive: true });
  const filesPath = path.resolve(GENERATED_APPS_DIR, `${slug}.files.json`);
  if (!filesPath.startsWith(GENERATED_APPS_DIR + path.sep)) {
    throw new Error('INVALID_APP_PATH');
  }

  fs.writeFileSync(filesPath, JSON.stringify(files, null, 2), 'utf8');

  const meta: GeneratedAppMeta = {
    slug,
    appName,
    packageName,
    description: appPrompt.slice(0, 260),
    ownerKey,
    createdAt: new Date().toISOString(),
    apkStatus: 'not_built',
    sourceFilesCount: Object.keys(files).length,
    isNativeKotlin: true,
  };

  generatedAppsIndex.push(meta);
  while (generatedAppsIndex.length > MAX_GENERATED_APPS) {
    const removed = generatedAppsIndex.shift();
    if (removed && isValidSlug(removed.slug)) {
      for (const ext of ['.html', '.files.json', '.apk']) {
        const oldPath = path.resolve(GENERATED_APPS_DIR, `${removed.slug}${ext}`);
        if (oldPath.startsWith(GENERATED_APPS_DIR + path.sep) && fs.existsSync(oldPath)) {
          try {
            fs.unlinkSync(oldPath);
          } catch {
            // Non-fatal cleanup
          }
        }
      }
    }
  }
  saveGeneratedAppsIndex();

  return { meta, files };
}

async function triggerApkCloudBuild(
  meta: GeneratedAppMeta,
  files: AndroidProjectFiles,
  onStatus?: (message: string) => Promise<void>
): Promise<{ ok: boolean; apkPath?: string; runUrl?: string; error?: string }> {
  const outputApkPath = path.resolve(GENERATED_APPS_DIR, `${meta.slug}.apk`);
  meta.apkStatus = 'building';
  meta.buildError = undefined;
  saveGeneratedAppsIndex();

  const result = await pushAndCompileApkOnGitHub({
    slug: meta.slug,
    appName: meta.appName,
    files,
    outputApkPath,
    onStatus,
  });

  if (result.ok && result.apkPath) {
    meta.apkStatus = 'ready';
    meta.apkFilename = `${meta.slug}.apk`;
    meta.apkSizeBytes = result.apkSizeBytes;
    meta.buildRunUrl = result.runUrl;
    meta.buildError = undefined;
  } else {
    meta.apkStatus = 'failed';
    meta.buildRunUrl = result.runUrl;
    meta.buildError = result.error;
  }
  saveGeneratedAppsIndex();
  return result;
}

function getActiveOllamaConfig(): { url: URL; model: string } | null {
  const raw = process.env.OLLAMA_BASE_URL?.trim() || '';
  if (!raw) return null;
  const parsed = validateOllamaUrl(raw);
  if (!parsed) return null;
  const model = process.env.OLLAMA_MODEL?.trim().slice(0, 100) || 'llama3.2';
  return { url: parsed, model };
}

function getCurrentMonthKey(): string {
  return new Date().toISOString().slice(0, 7);
}

const monthlyActiveUsers = new Map<string, Set<string>>();

function recordMonthlyUser(chatKey: string): void {
  const key = getCurrentMonthKey();
  let set = monthlyActiveUsers.get(key);
  if (!set) {
    set = new Set<string>();
    monthlyActiveUsers.set(key, set);
  }
  if (set.size < 50000) {
    set.add(chatKey);
  }
}

function getMonthlyUsersCount(): number {
  return monthlyActiveUsers.get(getCurrentMonthKey())?.size ?? 0;
}

async function generateSafeBotText(
  userPrompt: string,
  systemInstruction: string
): Promise<{ text: string; engine: string }> {
  const ollama = getActiveOllamaConfig();
  if (ollama) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 35000);
    try {
      const target = new URL('/api/chat', ollama.url.origin);
      const upstream = await fetch(target.toString(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          model: ollama.model,
          stream: false,
          messages: [
            { role: 'system', content: systemInstruction },
            { role: 'user', content: userPrompt.slice(0, 4000) },
          ],
        }),
      });
      if (!upstream.ok) {
        throw new Error(`Ollama status ${upstream.status}`);
      }
      const data = (await upstream.json()) as {
        message?: { content?: string };
        response?: string;
      };
      return {
        text: (data.message?.content ?? data.response ?? '').trim(),
        engine: `ollama:${ollama.model}`,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  if (!process.env.GEMINI_API_KEY) {
    throw new Error('NO_MODEL_CONFIGURED');
  }

  const interaction = await callGeminiWithRetry(() =>
    withTimeout(
      ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        system_instruction: systemInstruction,
        input: userPrompt.slice(0, 4000),
        store: false,
      }),
      25000,
      'Telegram Gemini reply'
    )
  );

  return {
    text: (interaction.output_text ?? '').trim(),
    engine: 'gemini-3.5-flash-lite',
  };
}

function extractHtmlFromOutput(raw: string): string {
  const fenced = raw.match(/```(?:html)?\s*([\s\S]*?)```/i);
  const candidate = (fenced ? fenced[1] : raw).trim();
  if (/<html[\s>]/i.test(candidate) || /<!doctype html>/i.test(candidate)) {
    return candidate;
  }
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>موقع مُنشأ عبر Md cyber</title>
  <style>
    body { font-family: system-ui, sans-serif; background: #0f172a; color: #f1f5f9; padding: 2rem; line-height: 1.7; max-width: 900px; margin: 0 auto; }
  </style>
</head>
<body>${candidate}</body>
</html>`;
}

async function syncTelegramMenuCommands(): Promise<boolean> {
  if (!getTelegramToken()) return false;
  try {
    const [cmdRes, btnRes] = await Promise.all([
      callTelegramApi<boolean>('setMyCommands', { commands: TELEGRAM_MENU_COMMANDS }),
      callTelegramApi<boolean>('setChatMenuButton', { menu_button: { type: 'commands' } }),
    ]);
    return Boolean(cmdRes.ok && btnRes.ok);
  } catch {
    return false;
  }
}

interface TelegramIncomingMessage {
  chat?: { id?: number | string };
  text?: string;
}

const telegramRuntime = {
  pollingActive: false,
  pollingLoopRunning: false,
  stopRequested: false,
  offset: 0,
  messagesHandled: 0,
  lastPollError: '',
  botUsername: '',
  botFirstName: '',
  commandsSynced: false,
};

const activeBotSelectionByChat = new Map<string, string>();

interface HostedBotRunnerState {
  envVarName: string;
  botSlug: string;
  pollingActive: boolean;
  stopRequested: boolean;
  offset: number;
  username: string;
  lastError: string;
}

const hostedBotRunners = new Map<string, HostedBotRunnerState>();
const BOT_SLOT_ENV_REGEX = /^TELEGRAM_BOT_[A-Z0-9_]+_TOKEN$/;

async function callTelegramApiWithToken<T>(
  token: string,
  method: string,
  payload?: Record<string, unknown>,
  timeoutMs = 15000
): Promise<{ ok: boolean; result?: T; description?: string; error_code?: number }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: payload ? 'POST' : 'GET',
      headers: payload ? { 'Content-Type': 'application/json' } : undefined,
      body: payload ? JSON.stringify(payload) : undefined,
      signal: controller.signal,
    });
    return (await res.json()) as {
      ok: boolean;
      result?: T;
      description?: string;
      error_code?: number;
    };
  } finally {
    clearTimeout(timer);
  }
}

function getConfiguredTelegramBotSlots(): Array<{
  envVarName: string;
  boundBotSlug: string | null;
  username: string | null;
  pollingActive: boolean;
  lastError: string | null;
}> {
  const slots: Array<{
    envVarName: string;
    boundBotSlug: string | null;
    username: string | null;
    pollingActive: boolean;
    lastError: string | null;
  }> = [];

  for (const [key, value] of Object.entries(process.env)) {
    if (!BOT_SLOT_ENV_REGEX.test(key)) continue;
    if (key === 'TELEGRAM_BOT_TOKEN') continue;
    if (!value || !value.trim()) continue;
    const boundBot = hostedBotsIndex.find((b) => b.telegramEnvVar === key);
    const runner = hostedBotRunners.get(key);
    slots.push({
      envVarName: key,
      boundBotSlug: boundBot?.slug ?? null,
      username: runner?.username || boundBot?.telegramUsername || null,
      pollingActive: Boolean(runner?.pollingActive),
      lastError: runner?.lastError || null,
    });
  }
  return slots.sort((a, b) => a.envVarName.localeCompare(b.envVarName));
}

function stopHostedBotRunner(envVarName: string): void {
  const existing = hostedBotRunners.get(envVarName);
  if (existing) {
    existing.stopRequested = true;
    existing.pollingActive = false;
    hostedBotRunners.delete(envVarName);
  }
}

async function runHostedBotPollingLoop(
  bot: HostedBotRecord,
  token: string,
  state: HostedBotRunnerState
): Promise<void> {
  try {
    while (!state.stopRequested && process.env[state.envVarName]?.trim() === token) {
      try {
        const res = await callTelegramApiWithToken<
          Array<{ update_id: number; message?: TelegramIncomingMessage }>
        >(
          token,
          'getUpdates',
          {
            offset: state.offset,
            timeout: 20,
            allowed_updates: ['message'],
          },
          30000
        );
        if (!res.ok) {
          state.lastError =
            res.error_code === 401
              ? 'التوكن غير صالح لدى تيليجرام.'
              : res.description || 'خطأ مؤقت من تيليجرام.';
          if (res.error_code === 401 || res.error_code === 409) break;
          await new Promise((r) => setTimeout(r, 4000));
          continue;
        }
        state.lastError = '';
        for (const update of Array.isArray(res.result) ? res.result : []) {
          if (typeof update.update_id === 'number' && update.update_id >= state.offset) {
            state.offset = update.update_id + 1;
          }
          const msg = update.message;
          const chatId = msg?.chat?.id;
          const text = typeof msg?.text === 'string' ? msg.text.trim() : '';
          if ((typeof chatId !== 'number' && typeof chatId !== 'string') || !text) continue;
          const rateKey = `hosted:${bot.slug}:${chatId}`;
          if (!checkTelegramRateLimit(rateKey)) continue;

          if (text.startsWith('/start')) {
            await callTelegramApiWithToken(token, 'sendMessage', {
              chat_id: chatId,
              text: bot.welcomeMessage || `أهلاً بك في ${bot.name}.`,
            }).catch(() => {});
            bot.messagesHandled += 1;
            saveHostedBotsIndex();
            continue;
          }

          void (async () => {
            try {
              const reply = await generateSafeBotText(
                text,
                `${SAFETY_GUARDRAIL_PREFIX}\n\nأنت بوت تيليجرام باسم "${bot.name}".\n${bot.systemPrompt}`
              );
              await callTelegramApiWithToken(token, 'sendMessage', {
                chat_id: chatId,
                text: (reply.text || 'لم أتمكن من الرد حالياً.').slice(0, 4000),
              });
              bot.messagesHandled += 1;
              saveHostedBotsIndex();
            } catch (err) {
              logGeminiError(`Hosted Telegram bot ${bot.slug} reply error`, err);
            }
          })();
        }
      } catch {
        if (state.stopRequested) break;
        await new Promise((r) => setTimeout(r, 4000));
      }
    }
  } finally {
    state.pollingActive = false;
  }
}

async function startHostedBotRunner(
  bot: HostedBotRecord,
  envVarName: string
): Promise<boolean> {
  const token = process.env[envVarName]?.trim() || '';
  if (!token || !BOT_SLOT_ENV_REGEX.test(envVarName)) return false;
  stopHostedBotRunner(envVarName);

  const state: HostedBotRunnerState = {
    envVarName,
    botSlug: bot.slug,
    pollingActive: false,
    stopRequested: false,
    offset: 0,
    username: bot.telegramUsername || '',
    lastError: '',
  };
  hostedBotRunners.set(envVarName, state);

  try {
    const me = await callTelegramApiWithToken<{ username?: string }>(token, 'getMe');
    if (!me.ok || !me.result) {
      state.lastError = 'تعذّر التحقق من التوكن لدى تيليجرام.';
      return false;
    }
    state.username = me.result.username ?? '';
    bot.telegramUsername = state.username;
    saveHostedBotsIndex();

    const commands = [
      { command: 'start', description: 'بدء المحادثة' },
      ...bot.commands
        .map((c) => c.replace(/^\/+/, '').split(/\s+/)[0].toLowerCase().replace(/[^a-z0-9_]/g, ''))
        .filter((c) => c.length >= 2 && c.length <= 24 && c !== 'start')
        .slice(0, 5)
        .map((c) => ({ command: c, description: bot.name.slice(0, 32) })),
    ];
    await Promise.all([
      callTelegramApiWithToken(token, 'setMyCommands', { commands }).catch(() => {}),
      callTelegramApiWithToken(token, 'setChatMenuButton', {
        menu_button: { type: 'commands' },
      }).catch(() => {}),
      callTelegramApiWithToken(token, 'deleteWebhook', { drop_pending_updates: false }).catch(
        () => {}
      ),
    ]);

    state.pollingActive = true;
    void runHostedBotPollingLoop(bot, token, state);
    return true;
  } catch {
    state.lastError = 'تعذّر الاتصال بتيليجرام.';
    return false;
  }
}

async function syncAllHostedBotRunners(): Promise<void> {
  for (const bot of hostedBotsIndex) {
    if (bot.telegramEnvVar && process.env[bot.telegramEnvVar]?.trim()) {
      await startHostedBotRunner(bot, bot.telegramEnvVar);
    }
  }
}

async function processIncomingTelegramMessage(message?: TelegramIncomingMessage): Promise<void> {
  const chatId = message?.chat?.id;
  const rawText = typeof message?.text === 'string' ? message.text.trim() : '';
  if ((typeof chatId !== 'number' && typeof chatId !== 'string') || !rawText) {
    return;
  }

  const chatKey = String(chatId);
  recordMonthlyUser(chatKey);

  if (!checkTelegramRateLimit(chatKey)) {
    await callTelegramApi('sendMessage', {
      chat_id: chatId,
      text: 'تم تجاوز الحد المسموح من الرسائل في الدقيقة. يرجى الانتظار قليلاً ثم المحاولة مرة أخرى.',
    }).catch(() => {});
    return;
  }

  const appUrl = process.env.APP_URL?.trim().replace(/\/$/, '') || '';
  const ollama = getActiveOllamaConfig();
  const cmdPart = rawText.split(/\s+/)[0].toLowerCase().split('@')[0];

  if (cmdPart === '/start' || cmdPart === '/help') {
    const modelLabel = ollama ? `Ollama (${ollama.model})` : 'Md cyber (Gemini)';
    await callTelegramApi('sendMessage', {
      chat_id: chatId,
      text: [
        'أهلاً بك في بوت Md cyber لتشغيل بوتات تيليجرام وبناء تطبيقات أندرويد APK الأصلية.',
        `النموذج النشط حالياً: ${modelLabel}`,
        '',
        'الأوامر المتاحة داخل زر القائمة (☰):',
        '/newbot <فكرة البوت> — إنشاء بوت تيليجرام ذكاء اصطناعي جديد',
        '/bots — عرض بوتات تيليجرام المنشأة وحالة تشغيلها',
        '/usebot <رقم البوت> — تشغيل وتجربة أحد بوتاتك داخل تيليجرام فوراً (أو /usebot 0 للعودة)',
        '/apk <وصف التطبيق> — برمجة تطبيق أندرويد Kotlin أصلي (بدون WebView) وتجميع ملف .apk حقيقي',
        '/model — عرض النموذج النشط حالياً',
        '/ollama — طريقة ربط خادم Ollama الخاص بك',
        '/help — عرض هذه القائمة',
      ].join('\n'),
    }).catch(() => {});
    telegramRuntime.messagesHandled += 1;
    return;
  }

  if (cmdPart === '/usebot') {
    const arg = rawText.replace(/^\/usebot(@\S+)?/i, '').trim();
    if (!arg || arg === '0' || arg === 'reset') {
      activeBotSelectionByChat.delete(chatKey);
      await callTelegramApi('sendMessage', {
        chat_id: chatId,
        text: 'تم الرجوع إلى البوت الرئيسي Md cyber.',
      }).catch(() => {});
      telegramRuntime.messagesHandled += 1;
      return;
    }
    const mine = hostedBotsIndex.filter((b) => b.ownerKey === `tg:${chatKey}` || b.ownerKey === 'studio');
    const idx = Number.parseInt(arg, 10) - 1;
    const chosen = Number.isInteger(idx) && idx >= 0 && idx < mine.length ? mine[idx] : undefined;
    if (!chosen) {
      await callTelegramApi('sendMessage', {
        chat_id: chatId,
        text: 'رقم البوت غير صحيح. أرسل /bots لعرض الأرقام المتاحة أو /usebot 0 للعودة.',
      }).catch(() => {});
      return;
    }
    activeBotSelectionByChat.set(chatKey, chosen.slug);
    await callTelegramApi('sendMessage', {
      chat_id: chatId,
      text: `تم تفعيل بوت "${chosen.name}" داخل هذه المحادثة!\n${chosen.welcomeMessage}\n\n(أرسل /usebot 0 للعودة إلى Md cyber).`,
    }).catch(() => {});
    telegramRuntime.messagesHandled += 1;
    return;
  }

  if (cmdPart === '/bots') {
    const mine = hostedBotsIndex.filter((b) => b.ownerKey === `tg:${chatKey}` || b.ownerKey === 'studio');
    if (mine.length === 0) {
      await callTelegramApi('sendMessage', {
        chat_id: chatId,
        text: 'لا توجد بوتات تيليجرام منشأة بعد. أرسل:\n/newbot بوت خدمة عملاء لمتجر إلكتروني',
      }).catch(() => {});
    } else {
      const lines = mine.slice(-10).map((b, i) => {
        const status =
          b.telegramEnvVar && hostedBotRunners.get(b.telegramEnvVar)?.pollingActive
            ? `يعمل حياً على @${hostedBotRunners.get(b.telegramEnvVar)?.username || b.telegramUsername || 'bot'}`
            : b.telegramEnvVar
              ? `مربوط بـ ${b.telegramEnvVar} (بانتظار التوكن أو إعادة التشغيل)`
              : 'جاهز للتشغيل داخل تيليجرام عبر /usebot ' + (i + 1) + ' أو ربط توكن @BotFather';
        return `${i + 1}) ${b.name}\n   الحالة: ${status}`;
      });
      await callTelegramApi('sendMessage', {
        chat_id: chatId,
        text: [
          'بوتات تيليجرام المنشأة:',
          '',
          lines.join('\n\n'),
          '',
          'لتشغيل بوت جديد كتوكين مستقل 24/7:',
          'أنشئ البوت في @BotFather، ثم أضف التوكن في Settings > Secrets باسم TELEGRAM_BOT_2_TOKEN (أو 3/4...) واربطه من قسم تطبيقات APK والاستضافة في اللوحة.',
        ].join('\n'),
      }).catch(() => {});
    }
    telegramRuntime.messagesHandled += 1;
    return;
  }

  if (cmdPart === '/newbot') {
    const botIdea = rawText.replace(/^\/newbot(@\S+)?/i, '').trim();
    if (!botIdea) {
      await callTelegramApi('sendMessage', {
        chat_id: chatId,
        text: 'أرسل فكرة بوت تيليجرام بعد الأمر، مثال:\n/newbot بوت مساعد تعليمي لشرح الرياضيات للطلاب بالعربية',
      }).catch(() => {});
      return;
    }

    await callTelegramApi('sendMessage', {
      chat_id: chatId,
      text: 'جاري برمجة وتجهيز بوت تيليجرام جديد... انتظر لحظات.',
    }).catch(() => {});

    try {
      const bot = await createHostedBotFromIdea(`tg:${chatKey}`, botIdea);
      const allMine = hostedBotsIndex.filter(
        (b) => b.ownerKey === `tg:${chatKey}` || b.ownerKey === 'studio'
      );
      const orderNum = allMine.length;
      const nextSlotNum = Math.max(2, orderNum + 1);
      const freeSlot = getConfiguredTelegramBotSlots().find((s) => !s.boundBotSlug);

      if (freeSlot) {
        bot.telegramEnvVar = freeSlot.envVarName;
        saveHostedBotsIndex();
        void startHostedBotRunner(bot, freeSlot.envVarName);
        await callTelegramApi('sendMessage', {
          chat_id: chatId,
          text: [
            `تم إنشاء وتشغيل بوت تيليجرام جديد فعلياً: ${bot.name}`,
            bot.description,
            '',
            `تم ربطه تلقائياً بـ ${freeSlot.envVarName} وبدأ الاستماع لرسائل تيليجرام الآن!`,
            bot.commands.length ? `الأوامر: ${bot.commands.join(' · ')}` : '',
          ]
            .filter(Boolean)
            .join('\n'),
        });
      } else {
        activeBotSelectionByChat.set(chatKey, bot.slug);
        await callTelegramApi('sendMessage', {
          chat_id: chatId,
          text: [
            `تم إنشاء بوت تيليجرام جديد وتفعيله الآن داخل هذه المحادثة لتجربته فوراً: ${bot.name}`,
            bot.description,
            bot.commands.length ? `\nالأوامر: ${bot.commands.join(' · ')}` : '',
            '',
            'لإعطائه يوزر تيليجرام مستقل يعمل 24/7:',
            '1) أنشئ بوت في @BotFather وخذ التوكن.',
            `2) أضفه في Settings > Secrets باسم TELEGRAM_BOT_${nextSlotNum}_TOKEN`,
            '3) اربطه من لوحة Md cyber Studio وسيعمل كبوت تيليجرام مستقل تلقائياً (دون الحاجة لموقع ويب).',
            '',
            '(أرسل /usebot 0 في أي وقت للعودة إلى Md cyber).',
          ]
            .filter(Boolean)
            .join('\n'),
        });
      }
      telegramRuntime.messagesHandled += 1;
    } catch (err) {
      logGeminiError('Telegram /newbot error', err);
      await callTelegramApi('sendMessage', {
        chat_id: chatId,
        text: 'تعذّر إنشاء البوت لهذا الطلب. حاول وصف فكرة واضحة وآمنة وأعد المحاولة.',
      }).catch(() => {});
    }
    return;
  }

  if (cmdPart === '/apk') {
    const appPrompt = rawText.replace(/^\/apk(@\S+)?/i, '').trim();
    if (!appPrompt) {
      await callTelegramApi('sendMessage', {
        chat_id: chatId,
        text: 'أرسل وصف تطبيق الأندرويد بعد الأمر، مثال:\n/apk تطبيق عداد تسبيح أندرويد أصلي بواجهة داكنة وزر تصفير وحفظ العداد',
      }).catch(() => {});
      return;
    }

    await callTelegramApi('sendMessage', {
      chat_id: chatId,
      text: 'جاري برمجة تطبيق أندرويد أصلي 100% بلغة Kotlin وملفات XML (بدون WebView)... انتظر لحظات.',
    }).catch(() => {});

    try {
      const ghConfigured = Boolean(getGitHubApkConfig());
      const { meta, files } = await generateAndroidAppRecord(`tg:${chatKey}`, appPrompt);

      if (!ghConfigured) {
        await callTelegramApi('sendMessage', {
          chat_id: chatId,
          text: [
            `تمت برمجة تطبيق أندرويد أصلي (Kotlin + XML — بدون موقع ويب): ${meta.appName}`,
            `الحزمة: ${meta.packageName}`,
            `عدد ملفات مشروع Gradle/Kotlin: ${meta.sourceFilesCount}`,
            '',
            'لا يمكن إنتاج ملف .apk هنا بدون محرك Android SDK/Gradle.',
            'ولن أرسل لك موقع ويب أو ملف zip مغيّر الامتداد!',
            '',
            'لتجميع وإرسال ملف .apk الحقيقي القابل للتثبيت هنا مباشرة:',
            '1) أضف GITHUB_TOKEN و GITHUB_APK_REPO في Settings > Secrets.',
            '2) أعد تشغيل الخادم ثم أرسل /apk من جديد ليتم البناء عبر GitHub Actions وإرسال ملف .apk الحقيقي إليك مباشرة.',
          ].join('\n'),
        });
        telegramRuntime.messagesHandled += 1;
        return;
      }

      await callTelegramApi('sendMessage', {
        chat_id: chatId,
        text: `تمت برمجة ${meta.appName} (Kotlin + Gradle).\nجاري الآن تجميع ملف .apk الحقيقي عبر GitHub Actions (حوالي دقيقتين)...`,
      }).catch(() => {});

      const buildRes = await triggerApkCloudBuild(meta, files, async (msg) => {
        await callTelegramApi('sendMessage', { chat_id: chatId, text: msg }).catch(() => {});
      });

      if (buildRes.ok && buildRes.apkPath) {
        const sent = await sendTelegramDocument(
          chatId,
          buildRes.apkPath,
          `${meta.slug}.apk`,
          `${meta.appName} (${meta.packageName}) — ملف APK حقيقي مبرمج بـ Kotlin.`
        );
        if (!sent) {
          await callTelegramApi('sendMessage', {
            chat_id: chatId,
            text: `اكتمل بناء ملف .apk الحقيقي! حمله مباشرة من:\n${appUrl}/api/apps/${meta.slug}/download.apk`,
          }).catch(() => {});
        }
      } else {
        await callTelegramApi('sendMessage', {
          chat_id: chatId,
          text: [
            `تعذّر إكمال تجميع APK تلقائياً: ${buildRes.error || 'خطأ غير معروف'}`,
            buildRes.runUrl ? `سجل البناء: ${buildRes.runUrl}` : '',
          ]
            .filter(Boolean)
            .join('\n'),
        }).catch(() => {});
      }
      telegramRuntime.messagesHandled += 1;
    } catch (err) {
      logGeminiError('Telegram /apk error', err);
      await callTelegramApi('sendMessage', {
        chat_id: chatId,
        text: 'حدث خطأ أثناء برمجة تطبيق Kotlin. تأكد من وضوح الوصف وأعد المحاولة.',
      }).catch(() => {});
    }
    return;
  }

  if (cmdPart === '/model') {
    await callTelegramApi('sendMessage', {
      chat_id: chatId,
      text: ollama
        ? `النموذج النشط: Ollama (${ollama.model})\nالخادم متصل عبر OLLAMA_BASE_URL.`
        : 'النموذج النشط حالياً: Md cyber (Gemini Flash Lite السريع).\nللتبديل إلى Ollama، أضف OLLAMA_BASE_URL وOLLAMA_MODEL في Settings > Secrets.',
    }).catch(() => {});
    telegramRuntime.messagesHandled += 1;
    return;
  }

  if (cmdPart === '/ollama') {
    await callTelegramApi('sendMessage', {
      chat_id: chatId,
      text: [
        'لربط البوت مباشرة بنموذج Ollama الخاص بك:',
        '1) استضف Ollama على خادم عام يدعم HTTPS (أو نفق HTTPS آمن).',
        '2) افتح Settings > Secrets في AI Studio وأضف:',
        '   OLLAMA_BASE_URL = رابط خادمك العام',
        '   OLLAMA_MODEL = اسم النموذج (مثل llama3.2 أو qwen2.5)',
        '3) أعد تشغيل الخادم، وسيتحوّل البوت تلقائياً لاستخدام Ollama مع إبقاء ضوابط السلامة مفعّلة.',
      ].join('\n'),
    }).catch(() => {});
    telegramRuntime.messagesHandled += 1;
    return;
  }

  if (cmdPart === '/sites') {
    const mine = hostedSitesIndex.filter((s) => s.ownerChatKey === chatKey).slice(-10).reverse();
    if (mine.length === 0) {
      await callTelegramApi('sendMessage', {
        chat_id: chatId,
        text: 'لم تنشئ أي مواقع بعد. استخدم:\n/site صفحة هبوط لتطبيق توصيل طلبات',
      }).catch(() => {});
    } else {
      const lines = mine.map((s) => {
        const url = appUrl ? `${appUrl}/sites/${s.slug}` : `/sites/${s.slug}`;
        return `- ${s.title}\n  ${url}`;
      });
      await callTelegramApi('sendMessage', {
        chat_id: chatId,
        text: `مواقعك المستضافة:\n\n${lines.join('\n\n')}`,
      }).catch(() => {});
    }
    telegramRuntime.messagesHandled += 1;
    return;
  }

  if (cmdPart === '/site') {
    const sitePrompt = rawText.replace(/^\/site(@\S+)?/i, '').trim();
    if (!sitePrompt) {
      await callTelegramApi('sendMessage', {
        chat_id: chatId,
        text: 'أرسل وصف الموقع بعد الأمر، مثال:\n/site صفحة هبوط حديثة لمتجر قهوة مختصة بالعربية',
      }).catch(() => {});
      return;
    }

    await callTelegramApi('sendMessage', {
      chat_id: chatId,
      text: 'جاري إنشاء الموقع وتجهيز رابط الاستضافة... انتظر لحظات.',
    }).catch(() => {});

    try {
      const siteSystem = `${SAFETY_GUARDRAIL_PREFIX}
مهمتك توليد موقع ويب متكامل داخل ملف HTML واحد (مع CSS مضمن أنيق وتصميم متجاوب يدعم العربية RTL عند الحاجة).
ارفض إنشاء صفحات التصيد الاحتيالي أو سرقة البيانات أو انتحال الجهات أو أي محتوى ضار.
إذا كان الطلب آمناً، أعد كود HTML الكامل فقط داخل كتلة \`\`\`html ... \`\`\` بدون شرح إضافي.`;

      const result = await generateSafeBotText(
        `صمم موقع ويب احترافي وجذاب بناءً على الوصف التالي:\n${sitePrompt}`,
        siteSystem
      );

      if (!/<html|<body|<section|<div|<main/i.test(result.text)) {
        await callTelegramApi('sendMessage', {
          chat_id: chatId,
          text: result.text.slice(0, 3500) || 'تعذّر إنشاء الموقع لهذا الطلب.',
        }).catch(() => {});
        return;
      }

      const html = extractHtmlFromOutput(result.text);
      const titleMatch = html.match(/<title[^>]*>([^<]{1,80})<\/title>/i);
      const title = titleMatch ? titleMatch[1].trim() : sitePrompt.slice(0, 60);
      const saved = saveHostedSite(chatKey, title, html);
      if (!saved) {
        await callTelegramApi('sendMessage', {
          chat_id: chatId,
          text: 'تعذّر حفظ الموقع على الخادم حالياً.',
        }).catch(() => {});
        return;
      }

      const liveUrl = appUrl ? `${appUrl}/sites/${saved.slug}` : `/sites/${saved.slug}`;
      await callTelegramApi('sendMessage', {
        chat_id: chatId,
        text: [
          `تم إنشاء واستضافة الموقع بنجاح عبر (${result.engine}):`,
          title,
          '',
          `الرابط المباشر:\n${liveUrl}`,
          '',
          'ملاحظة: يعمل الموقع داخل بيئة معزولة آمنة ويبقى متاحاً طالما خادم التطبيق يعمل.',
        ].join('\n'),
      });
      telegramRuntime.messagesHandled += 1;
    } catch (err) {
      logGeminiError('Telegram /site error', err);
      await callTelegramApi('sendMessage', {
        chat_id: chatId,
        text: 'حدث خطأ أثناء إنشاء الموقع. تأكد من إعداد Ollama أو Gemini وحاول مرة أخرى.',
      }).catch(() => {});
    }
    return;
  }

  try {
    const selectedSlug = activeBotSelectionByChat.get(chatKey);
    const activeHostedBot = selectedSlug
      ? hostedBotsIndex.find((b) => b.slug === selectedSlug)
      : undefined;
    const systemPrompt = activeHostedBot
      ? `${SAFETY_GUARDRAIL_PREFIX}\n\nأنت بوت تيليجرام باسم "${activeHostedBot.name}".\n${activeHostedBot.systemPrompt}`
      : MD_CYBER_SYSTEM_INSTRUCTION;

    const result = await generateSafeBotText(rawText, systemPrompt);
    if (activeHostedBot) {
      activeHostedBot.messagesHandled += 1;
      saveHostedBotsIndex();
    }
    const replyText = (result.text || 'لم أتمكن من صياغة رد حالياً.').slice(0, 4000);
    await callTelegramApi('sendMessage', {
      chat_id: chatId,
      text: replyText,
    });
    telegramRuntime.messagesHandled += 1;
  } catch (err) {
    logGeminiError('Telegram reply error', err);
    await callTelegramApi('sendMessage', {
      chat_id: chatId,
      text:
        err instanceof Error && err.message === 'NO_MODEL_CONFIGURED'
          ? 'لا يوجد نموذج مضبوط على الخادم (GEMINI_API_KEY أو OLLAMA_BASE_URL).'
          : 'حدث خطأ مؤقت أثناء توليد الرد. يرجى المحاولة بعد قليل.',
    }).catch(() => {});
  }
}

function stopTelegramPolling(): void {
  telegramRuntime.stopRequested = true;
  telegramRuntime.pollingActive = false;
}

async function runTelegramPollingLoop(): Promise<void> {
  if (telegramRuntime.pollingLoopRunning) return;
  telegramRuntime.pollingLoopRunning = true;
  telegramRuntime.stopRequested = false;
  telegramRuntime.pollingActive = true;
  telegramRuntime.lastPollError = '';

  try {
    while (!telegramRuntime.stopRequested && getTelegramToken()) {
      try {
        const res = await callTelegramApi<
          Array<{ update_id: number; message?: TelegramIncomingMessage }>
        >(
          'getUpdates',
          {
            offset: telegramRuntime.offset,
            timeout: 20,
            allowed_updates: ['message'],
          },
          30000
        );

        if (!res.ok) {
          if (res.error_code === 409) {
            telegramRuntime.lastPollError =
              'تعارض: يوجد Webhook أو جلسة أخرى تستخدم نفس التوكن حالياً.';
            break;
          }
          if (res.error_code === 401) {
            telegramRuntime.lastPollError =
              'التوكن غير صالح لدى تيليجرام. تحقق من TELEGRAM_BOT_TOKEN في Settings > Secrets.';
            break;
          }
          telegramRuntime.lastPollError = res.description || 'خطأ مؤقت من تيليجرام.';
          await new Promise((r) => setTimeout(r, 4000));
          continue;
        }

        telegramRuntime.lastPollError = '';
        const updates = Array.isArray(res.result) ? res.result : [];
        for (const update of updates) {
          if (typeof update.update_id === 'number' && update.update_id >= telegramRuntime.offset) {
            telegramRuntime.offset = update.update_id + 1;
          }
          if (update.message) {
            void processIncomingTelegramMessage(update.message);
          }
        }
      } catch (err) {
        if (telegramRuntime.stopRequested) break;
        const msg = err instanceof Error ? err.name : '';
        if (msg !== 'AbortError') {
          telegramRuntime.lastPollError = 'انقطع الاتصال مؤقتاً بتيليجرام، جاري إعادة المحاولة.';
          await new Promise((r) => setTimeout(r, 4000));
        }
      }
    }
  } finally {
    telegramRuntime.pollingActive = false;
    telegramRuntime.pollingLoopRunning = false;
  }
}

async function autoStartTelegramBotIfReady(
  forceClearWebhook = false
): Promise<{ started: boolean; reason?: string }> {
  if (!getTelegramToken()) {
    return { started: false, reason: 'TELEGRAM_BOT_TOKEN غير مضبوط.' };
  }
  try {
    const [meRes, hookRes] = await Promise.all([
      callTelegramApi<{ id: number; username?: string; first_name?: string }>('getMe'),
      callTelegramApi<{
        url?: string;
        pending_update_count?: number;
        last_error_message?: string;
      }>('getWebhookInfo'),
    ]);

    if (!meRes.ok || !meRes.result) {
      telegramRuntime.lastPollError =
        'تعذّر التحقق من TELEGRAM_BOT_TOKEN لدى تيليجرام.';
      return { started: false, reason: telegramRuntime.lastPollError };
    }

    telegramRuntime.botUsername = meRes.result.username ?? '';
    telegramRuntime.botFirstName = meRes.result.first_name ?? '';
    telegramRuntime.commandsSynced = await syncTelegramMenuCommands();

    const currentWebhookUrl = hookRes.ok ? hookRes.result?.url?.trim() || '' : '';
    const lastWebhookError = hookRes.ok ? hookRes.result?.last_error_message?.trim() || '' : '';
    const isStaleDevWebhook = currentWebhookUrl.includes('ais-dev-');

    if (currentWebhookUrl) {
      if (forceClearWebhook || isStaleDevWebhook || Boolean(lastWebhookError)) {
        const delRes = await callTelegramApi<boolean>('deleteWebhook', {
          drop_pending_updates: false,
        });
        if (!delRes.ok) {
          telegramRuntime.lastPollError =
            'يوجد Webhook قديم على البوت وتعذّر إزالته تلقائياً.';
          return { started: false, reason: telegramRuntime.lastPollError };
        }
        console.log('Cleared stale/dev Telegram webhook; switching to live polling.');
      } else {
        // Healthy public production webhook is already active; avoid conflicting getUpdates loop
        return { started: false, reason: 'Webhook مفعّل بالفعل.' };
      }
    }

    void runTelegramPollingLoop();
    return { started: true };
  } catch {
    telegramRuntime.lastPollError = 'تعذّر الاتصال بخوادم تيليجرام عند بدء الخادم.';
    return { started: false, reason: telegramRuntime.lastPollError };
  }
}

async function startServer() {
  loadHostedSitesIndex();
  loadHostedBotsIndex();
  loadGeneratedAppsIndex();
  void syncAllHostedBotRunners();
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // Serve generated websites inside a strict opaque-origin sandbox (no access to main app cookies/storage)
  app.get('/sites/:slug', (req: Request, res: Response) => {
    const slug = String(req.params.slug ?? '').trim();
    const html = readHostedSiteHtml(slug);
    if (!html) {
      res.status(404).type('text/plain; charset=utf-8').send('الموقع غير موجود.');
      return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Security-Policy',
      "sandbox allow-scripts; default-src 'none'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src https: data:; script-src 'unsafe-inline';"
    );
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(html);
  });

  // Hosted Telegram Bots REST API (headless JSON API + secret slot management)
  app.get('/api/hosted-bots', (_req: Request, res: Response) => {
    res.json({
      slots: getConfiguredTelegramBotSlots(),
      bots: hostedBotsIndex
        .slice()
        .reverse()
        .map((b) => {
          const runner = b.telegramEnvVar ? hostedBotRunners.get(b.telegramEnvVar) : undefined;
          return {
            slug: b.slug,
            name: b.name,
            description: b.description,
            commands: b.commands,
            welcomeMessage: b.welcomeMessage,
            createdAt: b.createdAt,
            messagesHandled: b.messagesHandled,
            telegramEnvVar: b.telegramEnvVar ?? null,
            telegramUsername: runner?.username || b.telegramUsername || null,
            telegramPollingActive: Boolean(runner?.pollingActive),
            telegramLastError: runner?.lastError || null,
          };
        }),
    });
  });

  app.post('/api/hosted-bots', async (req: Request, res: Response) => {
    const idea = typeof req.body?.prompt === 'string' ? req.body.prompt.trim().slice(0, 2000) : '';
    if (!idea) {
      res.status(400).json({ error: 'يرجى كتابة فكرة بوت تيليجرام الذي تريد إنشاءه.' });
      return;
    }
    try {
      const bot = await createHostedBotFromIdea('studio', idea);
      const freeSlot = getConfiguredTelegramBotSlots().find((s) => !s.boundBotSlug);
      if (freeSlot) {
        bot.telegramEnvVar = freeSlot.envVarName;
        saveHostedBotsIndex();
        void startHostedBotRunner(bot, freeSlot.envVarName);
      }
      res.status(201).json({
        bot: {
          slug: bot.slug,
          name: bot.name,
          description: bot.description,
          commands: bot.commands,
          welcomeMessage: bot.welcomeMessage,
          createdAt: bot.createdAt,
          messagesHandled: bot.messagesHandled,
          telegramEnvVar: bot.telegramEnvVar ?? null,
          telegramUsername: bot.telegramUsername ?? null,
          telegramPollingActive: false,
          telegramLastError: null,
        },
        autoBoundSlot: freeSlot?.envVarName ?? null,
      });
    } catch (err) {
      logGeminiError('POST /api/hosted-bots error', err);
      const mapped = extractGeminiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  app.post('/api/hosted-bots/:slug/bind-slot', async (req: Request, res: Response) => {
    if (!(await verifyAdminRequest(req))) {
      res.status(403).json({ error: 'يتطلب ربط توكن تيليجرام صلاحية المطور المعتمد.' });
      return;
    }
    const slug = String(req.params.slug ?? '').trim();
    const envVarName = String(req.body?.envVarName ?? '').trim();
    const bot = hostedBotsIndex.find((b) => b.slug === slug);
    if (!bot) {
      res.status(404).json({ error: 'البوت غير موجود.' });
      return;
    }
    if (!envVarName) {
      if (bot.telegramEnvVar) {
        stopHostedBotRunner(bot.telegramEnvVar);
        bot.telegramEnvVar = undefined;
        bot.telegramUsername = undefined;
        saveHostedBotsIndex();
      }
      res.json({ ok: true, bound: false });
      return;
    }
    if (!/^TELEGRAM_BOT_[A-Z0-9_]+_TOKEN$/.test(envVarName) || !process.env[envVarName]?.trim()) {
      res.status(400).json({
        error: `المتغير ${envVarName} غير مضاف في Settings > Secrets.`,
      });
      return;
    }
    // Detach any other bot using this same slot
    for (const other of hostedBotsIndex) {
      if (other.slug !== bot.slug && other.telegramEnvVar === envVarName) {
        other.telegramEnvVar = undefined;
      }
    }
    if (bot.telegramEnvVar && bot.telegramEnvVar !== envVarName) {
      stopHostedBotRunner(bot.telegramEnvVar);
    }
    bot.telegramEnvVar = envVarName;
    saveHostedBotsIndex();
    const started = await startHostedBotRunner(bot, envVarName);
    res.json({ ok: true, started, envVarName, username: bot.telegramUsername ?? null });
  });

  app.post('/api/hosted-bots/:slug/chat', async (req: Request, res: Response) => {
    const slug = String(req.params.slug ?? '').trim();
    const bot = hostedBotsIndex.find((b) => b.slug === slug);
    if (!bot) {
      res.status(404).json({ error: 'البوت غير موجود.' });
      return;
    }
    const rateKey = `bot:${slug}:${req.ip || 'unknown'}`;
    if (!checkTelegramRateLimit(rateKey)) {
      res.status(429).json({ error: 'تم تجاوز حد الرسائل في الدقيقة لهذا البوت. انتظر لحظات.' });
      return;
    }
    const messages = sanitizeMessages(req.body?.messages);
    if (messages.length === 0) {
      res.status(400).json({ error: 'يرجى إرسال رسالة واحدة على الأقل.' });
      return;
    }
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({ error: 'مفتاح GEMINI_API_KEY غير مضبوط على الخادم.' });
      return;
    }
    try {
      const interaction = await callGeminiWithRetry(() =>
        withTimeout(
          ai.interactions.create({
            model: 'gemini-3.5-flash-lite',
            system_instruction: `${SAFETY_GUARDRAIL_PREFIX}\n\nأنت بوت باسم "${bot.name}".\n${bot.systemPrompt}`,
            input: buildInteractionInput(messages),
            store: false,
          }),
          25000,
          `Hosted bot (${slug})`
        )
      );
      bot.messagesHandled += 1;
      saveHostedBotsIndex();
      res.json({
        bot: bot.name,
        slug: bot.slug,
        output: (interaction.output_text ?? '').trim() || 'لم أتمكن من الرد حالياً.',
      });
    } catch (err) {
      logGeminiError(`Hosted bot ${slug} chat error`, err);
      const mapped = extractGeminiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  app.delete('/api/hosted-bots/:slug', async (req: Request, res: Response) => {
    if (!(await verifyAdminRequest(req))) {
      res.status(403).json({ error: 'يتطلب الحذف صلاحية المطور المعتمد.' });
      return;
    }
    const slug = String(req.params.slug ?? '').trim();
    const idx = hostedBotsIndex.findIndex((b) => b.slug === slug);
    if (idx === -1) {
      res.status(404).json({ error: 'البوت غير موجود.' });
      return;
    }
    hostedBotsIndex.splice(idx, 1);
    saveHostedBotsIndex();
    res.json({ ok: true });
  });

  // Generated Android Apps & Real Cloud APK Build API
  app.get('/api/apps', (_req: Request, res: Response) => {
    const ghCfg = getGitHubApkConfig();
    res.json({
      githubApkConfigured: Boolean(ghCfg),
      githubRepo: ghCfg ? ghCfg.repo : null,
      apps: generatedAppsIndex
        .slice()
        .reverse()
        .map((a) => ({
          slug: a.slug,
          appName: a.appName,
          packageName: a.packageName,
          description: a.description,
          createdAt: a.createdAt,
          apkStatus: a.apkStatus,
          apkSizeBytes: a.apkSizeBytes ?? null,
          buildRunUrl: a.buildRunUrl ?? null,
          buildError: a.buildError ?? null,
          sourceFilesCount: a.sourceFilesCount,
          isNativeKotlin: Boolean(a.isNativeKotlin),
          apkDownloadUrl: a.apkStatus === 'ready' ? `/api/apps/${a.slug}/download.apk` : null,
        })),
    });
  });

  app.post('/api/apps/generate', async (req: Request, res: Response) => {
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim().slice(0, 2000) : '';
    const autoBuild = Boolean(req.body?.autoBuildApk);
    if (!prompt) {
      res.status(400).json({ error: 'يرجى وصف تطبيق الأندرويد الذي تريد برمجته.' });
      return;
    }
    try {
      const { meta, files } = await generateAndroidAppRecord('studio', prompt);
      const ghConfigured = Boolean(getGitHubApkConfig());
      if (autoBuild && ghConfigured) {
        meta.apkStatus = 'building';
        saveGeneratedAppsIndex();
        void triggerApkCloudBuild(meta, files).catch(() => {});
      }
      res.status(201).json({
        githubApkConfigured: ghConfigured,
        app: {
          slug: meta.slug,
          appName: meta.appName,
          packageName: meta.packageName,
          description: meta.description,
          createdAt: meta.createdAt,
          apkStatus: meta.apkStatus,
          sourceFilesCount: meta.sourceFilesCount,
          isNativeKotlin: true,
          apkDownloadUrl: null,
        },
        fileNames: Object.keys(files),
      });
    } catch (err) {
      logGeminiError('POST /api/apps/generate error', err);
      const mapped = extractGeminiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  app.get('/api/apps/:slug/files', (req: Request, res: Response) => {
    const slug = String(req.params.slug ?? '').trim();
    const files = readGeneratedAppFiles(slug);
    if (!files) {
      res.status(404).json({ error: 'ملفات التطبيق غير موجودة.' });
      return;
    }
    res.json({ slug, files });
  });

  app.post('/api/apps/:slug/build-apk', async (req: Request, res: Response) => {
    const slug = String(req.params.slug ?? '').trim();
    const meta = generatedAppsIndex.find((a) => a.slug === slug);
    const files = readGeneratedAppFiles(slug);
    if (!meta || !files) {
      res.status(404).json({ error: 'التطبيق غير موجود.' });
      return;
    }
    if (!getGitHubApkConfig()) {
      res.status(400).json({
        error:
          'يتطلب تجميع ملف .apk حقيقي إضافة GITHUB_TOKEN و GITHUB_APK_REPO في Settings > Secrets. هذا الخادم لا يضم Android SDK محلياً.',
      });
      return;
    }
    if (meta.apkStatus === 'building') {
      res.status(409).json({ error: 'جاري تجميع ملف APK لهذا التطبيق بالفعل.' });
      return;
    }
    meta.apkStatus = 'building';
    meta.buildError = undefined;
    saveGeneratedAppsIndex();
    void triggerApkCloudBuild(meta, files).catch(() => {});
    res.json({ ok: true, status: 'building' });
  });

  app.get('/api/apps/:slug/download.apk', (req: Request, res: Response) => {
    const slug = String(req.params.slug ?? '').trim();
    if (!isValidSlug(slug)) {
      res.status(400).json({ error: 'معرّف غير صالح.' });
      return;
    }
    const meta = generatedAppsIndex.find((a) => a.slug === slug);
    const apkPath = path.resolve(GENERATED_APPS_DIR, `${slug}.apk`);
    if (
      !meta ||
      meta.apkStatus !== 'ready' ||
      !apkPath.startsWith(GENERATED_APPS_DIR + path.sep) ||
      !fs.existsSync(apkPath)
    ) {
      res.status(409).json({
        error:
          'لم يتم تجميع ملف .apk حقيقي بعد لهذا التطبيق. اربط GITHUB_TOKEN و GITHUB_APK_REPO في Settings > Secrets ثم اضغط بناء APK الحقيقي.',
      });
      return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.setHeader('Content-Disposition', `attachment; filename="${slug}.apk"`);
    res.sendFile(apkPath);
  });

  app.delete('/api/apps/:slug', async (req: Request, res: Response) => {
    if (!(await verifyAdminRequest(req))) {
      res.status(403).json({ error: 'يتطلب الحذف صلاحية المطور المعتمد.' });
      return;
    }
    const slug = String(req.params.slug ?? '').trim();
    const idx = generatedAppsIndex.findIndex((a) => a.slug === slug);
    if (idx === -1) {
      res.status(404).json({ error: 'التطبيق غير موجود.' });
      return;
    }
    generatedAppsIndex.splice(idx, 1);
    for (const ext of ['.html', '.files.json', '.apk']) {
      const target = path.resolve(GENERATED_APPS_DIR, `${slug}${ext}`);
      if (target.startsWith(GENERATED_APPS_DIR + path.sep) && fs.existsSync(target)) {
        try {
          fs.unlinkSync(target);
        } catch {
          // Non-fatal cleanup
        }
      }
    }
    saveGeneratedAppsIndex();
    res.json({ ok: true });
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    const ollama = getActiveOllamaConfig();
    const ghCfg = getGitHubApkConfig();
    const matchingKeyNames = Object.keys(process.env).filter((k) =>
      /^(GITHUB|GH_|TELEGRAM_BOT|OLLAMA)/.test(k) && Boolean(process.env[k]?.trim())
    );
    res.json({
      ok: true,
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
      ollamaConfigured: Boolean(ollama),
      ollamaModel: ollama?.model,
      githubApkConfigured: Boolean(ghCfg),
      githubTokenPresent: Boolean((process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '').trim()),
      githubRepoPresent: Boolean((process.env.GITHUB_APK_REPO || process.env.GITHUB_REPO || '').trim()),
      configuredSecretKeys: matchingKeyNames,
      telegramConfigured: Boolean(getTelegramToken()),
      telegramPollingActive: telegramRuntime.pollingActive,
      telegramCommandsSynced: telegramRuntime.commandsSynced,
      telegramBotUsername: telegramRuntime.botUsername || undefined,
      telegramLastPollError: telegramRuntime.lastPollError || undefined,
      hostedSitesCount: hostedSitesIndex.length,
      hostedBotsCount: hostedBotsIndex.length,
      generatedAppsCount: generatedAppsIndex.length,
      monthlyActiveUsers: getMonthlyUsersCount(),
      developerReferenceId: '7417739866',
    });
  });

  app.get('/api/telegram/status', async (req: Request, res: Response) => {
    if (!(await verifyAdminRequest(req))) {
      res.status(403).json({ error: 'يتطلب هذا القسم تسجيل الدخول بحساب المطور المعتمد.' });
      return;
    }
    const token = getTelegramToken();
    if (!token) {
      res.json({ configured: false });
      return;
    }

    try {
      const [meRes, webhookRes] = await Promise.all([
        callTelegramApi<{ id: number; username?: string; first_name?: string }>('getMe'),
        callTelegramApi<{
          url?: string;
          pending_update_count?: number;
          last_error_message?: string;
        }>('getWebhookInfo'),
      ]);

      if (!meRes.ok || !meRes.result) {
        res.status(502).json({
          configured: true,
          connected: false,
          error: 'تعذّر التحقق من TELEGRAM_BOT_TOKEN لدى خوادم تيليجرام. تأكد من صحة التوكن في Settings > Secrets.',
        });
        return;
      }

      const appUrl = process.env.APP_URL?.trim().replace(/\/$/, '') || '';
      const ollama = getActiveOllamaConfig();
      res.json({
        configured: true,
        connected: true,
        botUsername: meRes.result.username ?? '',
        botFirstName: meRes.result.first_name ?? '',
        webhookUrl: webhookRes.result?.url ?? '',
        expectedWebhookUrl: appUrl ? `${appUrl}/api/webhook/telegram` : '',
        pendingUpdates: webhookRes.result?.pending_update_count ?? 0,
        lastErrorMessage: webhookRes.result?.last_error_message ?? '',
        pollingActive: telegramRuntime.pollingActive,
        messagesHandled: telegramRuntime.messagesHandled,
        lastPollError: telegramRuntime.lastPollError,
        commandsSynced: telegramRuntime.commandsSynced,
        ollamaConfigured: Boolean(ollama),
        ollamaModel: ollama?.model ?? '',
        githubApkConfigured: Boolean(getGitHubApkConfig()),
        monthlyActiveUsers: getMonthlyUsersCount(),
        hostedSitesCount: hostedSitesIndex.length,
        hostedBotsCount: hostedBotsIndex.length,
        generatedAppsCount: generatedAppsIndex.length,
      });
    } catch {
      res.status(502).json({
        configured: true,
        connected: false,
        error: 'تعذّر الاتصال بخوادم تيليجرام حالياً.',
      });
    }
  });

  app.post('/api/telegram/sync-commands', async (req: Request, res: Response) => {
    if (!(await verifyAdminRequest(req))) {
      res.status(403).json({ error: 'يتطلب تحديث أوامر القائمة صلاحية المطور المعتمد.' });
      return;
    }
    const ok = await syncTelegramMenuCommands();
    telegramRuntime.commandsSynced = ok;
    if (!ok) {
      res.status(502).json({ error: 'تعذّر تحديث قائمة أوامر البوت في تيليجرام.' });
      return;
    }
    res.json({ ok: true, commandsCount: TELEGRAM_MENU_COMMANDS.length });
  });

  app.post('/api/telegram/polling', async (req: Request, res: Response) => {
    if (!(await verifyAdminRequest(req))) {
      res.status(403).json({ error: 'يتطلب التحكم بالبوت صلاحية المطور المعتمد.' });
      return;
    }
    const enable = Boolean(req.body?.enabled);
    if (!enable) {
      stopTelegramPolling();
      res.json({ ok: true, pollingActive: false });
      return;
    }
    if (!getTelegramToken()) {
      res.status(400).json({ error: 'المتغير TELEGRAM_BOT_TOKEN غير موجود في Settings > Secrets.' });
      return;
    }
    const result = await autoStartTelegramBotIfReady(Boolean(req.body?.forceClearWebhook));
    if (!result.started) {
      res.status(409).json({
        error: result.reason || 'تعذّر تشغيل الاستقبال المباشر للبوت.',
        pollingActive: telegramRuntime.pollingActive,
      });
      return;
    }
    res.json({ ok: true, pollingActive: true });
  });

  app.post('/api/telegram/set-webhook', async (req: Request, res: Response) => {
    if (!(await verifyAdminRequest(req))) {
      res.status(403).json({ error: 'يتطلب تفعيل Webhook صلاحية المطور المعتمد.' });
      return;
    }
    const token = getTelegramToken();
    if (!token) {
      res.status(400).json({
        error: 'المتغير TELEGRAM_BOT_TOKEN غير موجود في Settings > Secrets.',
      });
      return;
    }

    const appUrl = process.env.APP_URL?.trim().replace(/\/$/, '') || '';
    if (!appUrl || !appUrl.startsWith('https://')) {
      res.status(400).json({
        error: 'رابط الاستضافة APP_URL غير متاح بصيغة HTTPS حالياً. تأكد من تشغيل التطبيق المنشور أو إعداد APP_URL.',
      });
      return;
    }

    const webhookUrl = `${appUrl}/api/webhook/telegram`;
    try {
      stopTelegramPolling();
      const result = await callTelegramApi<boolean>('setWebhook', {
        url: webhookUrl,
        secret_token: getTelegramWebhookSecret(),
        allowed_updates: ['message'],
      });
      if (!result.ok) {
        res.status(502).json({
          error: result.description || 'رفضت تيليجرام إعداد Webhook.',
        });
        return;
      }
      res.json({ ok: true, webhookUrl });
    } catch {
      res.status(502).json({ error: 'تعذّر الاتصال بتيليجرام لتفعيل Webhook.' });
    }
  });

  app.post('/api/telegram/delete-webhook', async (req: Request, res: Response) => {
    if (!(await verifyAdminRequest(req))) {
      res.status(403).json({ error: 'يتطلب إلغاء Webhook صلاحية المطور المعتمد.' });
      return;
    }
    if (!getTelegramToken()) {
      res.status(400).json({
        error: 'المتغير TELEGRAM_BOT_TOKEN غير موجود في Settings > Secrets.',
      });
      return;
    }
    try {
      const result = await callTelegramApi<boolean>('deleteWebhook');
      if (!result.ok) {
        res.status(502).json({ error: result.description || 'تعذّر إلغاء Webhook.' });
        return;
      }
      res.json({ ok: true });
    } catch {
      res.status(502).json({ error: 'تعذّر الاتصال بتيليجرام.' });
    }
  });

  app.post('/api/webhook/telegram', async (req: Request, res: Response) => {
    if (!getTelegramToken()) {
      res.sendStatus(503);
      return;
    }
    if (!isValidTelegramSecret(req.headers['x-telegram-bot-api-secret-token'])) {
      res.sendStatus(403);
      return;
    }

    // Acknowledge immediately so Telegram does not retry on slower model turns
    res.sendStatus(200);
    await processIncomingTelegramMessage(req.body?.message);
  });

  app.get('/api/models', (_req: Request, res: Response) => {
    res.json({
      models: MODEL_CATALOG,
      safetyPolicy: 'active',
    });
  });

  app.post('/api/chat', async (req: Request, res: Response) => {
    const body = req.body ?? {};
    const messages = sanitizeMessages(body.messages);
    const requestedModel = typeof body.model === 'string' ? body.model : 'md-cyber';
    const customSystemPrompt =
      typeof body.systemPrompt === 'string' ? body.systemPrompt.trim().slice(0, 4000) : '';
    const wantsStream = Boolean(body.stream);
    const ollamaUrlRaw = typeof body.ollamaUrl === 'string' ? body.ollamaUrl : '';
    const ollamaModel =
      typeof body.ollamaModel === 'string' && body.ollamaModel.trim()
        ? body.ollamaModel.trim().slice(0, 100)
        : 'llama3.2';

    if (messages.length === 0) {
      res.status(400).json({ error: 'يرجى إدخال رسالة واحدة على الأقل.' });
      return;
    }

    // Handle external Ollama proxy
    if (requestedModel === 'ollama') {
      const validUrl = validateOllamaUrl(ollamaUrlRaw);
      if (!validUrl) {
        res.status(400).json({
          error:
            'يرجى إدخال رابط HTTPS/HTTP عام وصالح لخادم Ollama الخاص بك (لا يمكن الوصول إلى localhost أو العناوين الداخلية من الخادم السحابي).',
        });
        return;
      }

      const target = new URL('/api/chat', validUrl.origin);
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 30000);
        const upstream = await fetch(target.toString(), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            model: ollamaModel,
            stream: false,
            messages: [
              {
                role: 'system',
                content: customSystemPrompt
                  ? `${SAFETY_GUARDRAIL_PREFIX}\n\n${customSystemPrompt}`
                  : MD_CYBER_SYSTEM_INSTRUCTION,
              },
              ...messages,
            ],
          }),
        });
        clearTimeout(timeoutId);

        if (!upstream.ok) {
          const errText = await upstream.text().catch(() => '');
          res.status(upstream.status).json({
            error: `تعذّر الحصول على استجابة من خادم Ollama (${upstream.status}). ${errText.slice(0, 200)}`,
          });
          return;
        }

        const data = (await upstream.json()) as {
          message?: { content?: string };
          response?: string;
        };
        const text = data.message?.content ?? data.response ?? '';
        res.json({
          model: `ollama:${ollamaModel}`,
          output: text || 'لم يُعد خادم Ollama أي نص.',
        });
      } catch (err) {
        const aborted = err instanceof Error && err.name === 'AbortError';
        res.status(502).json({
          error: aborted
            ? 'انتهت مهلة الاتصال بخادم Ollama (30 ثانية).'
            : 'تعذّر الاتصال بخادم Ollama. تأكد من أن الرابط عام ومتاح عبر الشبكة.',
        });
      }
      return;
    }

    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({
        error: 'مفتاح GEMINI_API_KEY غير مضبوط على الخادم. يرجى إضافته عبر Settings > Secrets.',
      });
      return;
    }

    const geminiModel =
      requestedModel === 'gemini-helium' ? 'gemini-helium' : 'gemini-3.5-flash-lite';

    const baseInstruction =
      requestedModel === 'md-cyber' ? MD_CYBER_SYSTEM_INSTRUCTION : SAFETY_GUARDRAIL_PREFIX;
    const finalSystemInstruction = customSystemPrompt
      ? `${baseInstruction}\n\nتعليمات البوت الإضافية (مع بقاء ضوابط السلامة أعلى أولوية):\n${customSystemPrompt}`
      : baseInstruction;

    const input = buildInteractionInput(messages);

    if (wantsStream) {
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();

      let clientClosed = false;
      res.on('close', () => {
        clientClosed = true;
      });

      const writeEvent = (payload: Record<string, unknown>) => {
        if (!clientClosed && !res.writableEnded) {
          res.write(`data: ${JSON.stringify(payload)}\n\n`);
        }
      };

      const streamFromModel = async (targetModel: 'gemini-helium' | 'gemini-3.5-flash-lite') => {
        const stream = await callGeminiWithRetry(() =>
          withTimeout(
            ai.interactions.create({
              model: targetModel,
              input,
              system_instruction: finalSystemInstruction,
              generation_config:
                targetModel === 'gemini-helium' ? { thinking_level: 'low' } : undefined,
              stream: true,
              store: false,
            }),
            targetModel === 'gemini-helium' ? 18000 : 25000,
            `Gemini stream (${targetModel})`
          )
        );

        let emittedAny = false;
        for await (const event of stream) {
          if (clientClosed || res.writableEnded) break;
          if (
            event.event_type === 'step.delta' &&
            event.delta?.type === 'text' &&
            event.delta.text
          ) {
            emittedAny = true;
            writeEvent({ delta: event.delta.text });
          }
        }
        return emittedAny;
      };

      try {
        let usedEngine: 'gemini-helium' | 'gemini-3.5-flash-lite' = geminiModel;
        try {
          await streamFromModel(geminiModel);
        } catch (err) {
          if (geminiModel === 'gemini-helium' && isTransientUpstreamUnavailable(err) && !clientClosed) {
            logGeminiError('Gemini helium stream unavailable; falling back to flash-lite', err);
            usedEngine = 'gemini-3.5-flash-lite';
            await streamFromModel('gemini-3.5-flash-lite');
          } else {
            throw err;
          }
        }
        writeEvent({ done: true, model: requestedModel, engine: usedEngine });
      } catch (err) {
        logGeminiError('Gemini streaming error', err);
        const mapped = extractGeminiError(err);
        writeEvent({ error: mapped.message });
      } finally {
        if (!res.writableEnded) {
          res.end();
        }
      }
      return;
    }

    try {
      const invokeModel = (targetModel: 'gemini-helium' | 'gemini-3.5-flash-lite') =>
        callGeminiWithRetry(() =>
          withTimeout(
            ai.interactions.create({
              model: targetModel,
              input,
              system_instruction: finalSystemInstruction,
              generation_config:
                targetModel === 'gemini-helium' ? { thinking_level: 'low' } : undefined,
              store: false,
            }),
            targetModel === 'gemini-helium' ? 18000 : 25000,
            `Gemini chat (${targetModel})`
          )
        );

      let usedEngine: 'gemini-helium' | 'gemini-3.5-flash-lite' = geminiModel;
      let interaction;
      try {
        interaction = await invokeModel(geminiModel);
      } catch (err) {
        if (geminiModel === 'gemini-helium' && isTransientUpstreamUnavailable(err)) {
          logGeminiError('Gemini helium chat unavailable; falling back to flash-lite', err);
          usedEngine = 'gemini-3.5-flash-lite';
          interaction = await invokeModel('gemini-3.5-flash-lite');
        } else {
          throw err;
        }
      }

      res.json({
        model: requestedModel,
        engine: usedEngine,
        output: interaction.output_text ?? '',
      });
    } catch (err) {
      logGeminiError('Gemini chat error', err);
      const mapped = extractGeminiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  app.post('/api/bot-blueprint', async (req: Request, res: Response) => {
    const idea = typeof req.body?.prompt === 'string' ? req.body.prompt.trim().slice(0, 2000) : '';
    const preferredPlatform =
      typeof req.body?.platform === 'string' &&
      ['telegram', 'discord', 'webhook', 'web'].includes(req.body.platform)
        ? req.body.platform
        : 'telegram';
    const preferredModel =
      typeof req.body?.modelType === 'string' &&
      ['md-cyber', 'gemini-helium', 'gemini-3.5-flash-lite', 'ollama'].includes(req.body.modelType)
        ? req.body.modelType
        : 'md-cyber';

    if (!idea) {
      res.status(400).json({ error: 'يرجى وصف فكرة البوت الذي تريد تصميمه.' });
      return;
    }

    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({
        error: 'مفتاح GEMINI_API_KEY غير مضبوط على الخادم. يرجى إضافته عبر Settings > Secrets.',
      });
      return;
    }

    try {
      const interaction = await callGeminiWithRetry(() =>
        withTimeout(
          ai.interactions.create({
            model: 'gemini-3.5-flash-lite',
            system_instruction: `${MD_CYBER_SYSTEM_INSTRUCTION}
مهمتك هي تصميم مخطط بوت ذكاء اصطناعي آمن وقانوني وجاهز للتشغيل على سيرفر دائم 24/7 بصيغة JSON مطابقة للمخطط المطلوب فقط. لا تصمم أي بوت للاختراق أو السبام أو تجاوز القيود أو أي نشاط ضار.`,
            input: `صمم مخطط بوت احترافي بناءً على الفكرة التالية:\n${idea}\nالمنصة المفضلة: ${preferredPlatform}\nالنموذج المفضل: ${preferredModel}`,
            store: false,
            response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                name: { type: 'string', description: 'اسم البوت بالعربية أو الإنجليزية (أقل من 60 حرف).' },
                description: { type: 'string', description: 'وصف مختصر لوظيفة البوت (أقل من 280 حرف).' },
                platform: {
                  type: 'string',
                  enum: ['telegram', 'discord', 'webhook', 'web'],
                },
                modelType: {
                  type: 'string',
                  enum: ['md-cyber', 'gemini-helium', 'gemini-3.5-flash-lite', 'ollama'],
                },
                systemPrompt: {
                  type: 'string',
                  description: 'تعليمات النظام الآمنة والمفصلة للبوت باللغة العربية.',
                },
                commands: {
                  type: 'array',
                  items: { type: 'string' },
                  description: 'قائمة من 3 إلى 6 أوامر مقترحة للبوت مثل /start أو /help.',
                },
                hostingNotes: {
                  type: 'string',
                  description: 'ملاحظات عملية موجزة حول تشغيل البوت 24/7 على سيرفر دائم أو Docker أو Cloud Run.',
                },
              },
              required: [
                'name',
                'description',
                'platform',
                'modelType',
                'systemPrompt',
                'commands',
                'hostingNotes',
              ],
            },
          },
          }),
          25000,
          'Bot blueprint'
        )
      );

      const rawOutput = interaction.output_text?.trim() ?? '{}';
      const cleanedJson = rawOutput.replace(/^```(?:json)?\s*/i, '').replace(/```$/i, '').trim();
      const parsed = JSON.parse(cleanedJson || '{}');
      res.json({ blueprint: parsed });
    } catch (err) {
      logGeminiError('Bot blueprint generation error', err);
      const mapped = extractGeminiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Md cyber Studio server listening on http://localhost:${PORT}`);
    if (getTelegramToken()) {
      void autoStartTelegramBotIfReady().then((res) => {
        if (res.started) {
          console.log(
            `Telegram bot polling started${telegramRuntime.botUsername ? ` (@${telegramRuntime.botUsername})` : ''}`
          );
        } else if (res.reason) {
          console.log(`Telegram bot auto-start skipped: ${res.reason}`);
        }
      });
    }
  });

  const gracefulStop = () => {
    stopTelegramPolling();
    for (const key of Array.from(hostedBotRunners.keys())) {
      stopHostedBotRunner(key);
    }
  };
  process.on('SIGTERM', gracefulStop);
  process.on('SIGINT', gracefulStop);
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
