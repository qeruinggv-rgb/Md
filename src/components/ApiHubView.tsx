import { useState } from 'react';
import {
  Check,
  Copy,
  Loader2,
  Play,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  createSafeId,
  db,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import type { ApiConfigRecord, ApiProvider } from '../types/app';

interface ApiHubViewProps {
  userId: string;
  configs: ApiConfigRecord[];
  onConfigsUpdated: () => void;
}

const PROVIDER_INFO: Record<
  ApiProvider,
  {
    title: string;
    modelId: string;
    defaultModel: string;
    description: string;
    endpointHint: string;
  }
> = {
  'md-cyber': {
    title: 'Md cyber',
    modelId: 'md-cyber',
    defaultModel: 'md-cyber',
    description:
      'واجهة المساعد التقني العربي لهندسة البوتات والأمن السيبراني الدفاعي عبر خادم التطبيق الآمن.',
    endpointHint: '/api/chat',
  },
  gemini: {
    title: 'Gemini',
    modelId: 'gemini-helium',
    defaultModel: 'gemini-helium',
    description:
      'نماذج Google Gemini (gemini-helium وgemini-3.5-flash-lite) المتصلة عبر خادم التطبيق باستخدام مفتاح البيئة الآمن.',
    endpointHint: '/api/chat',
  },
  ollama: {
    title: 'Ollama',
    modelId: 'ollama',
    defaultModel: 'llama3.2',
    description:
      'اتصال بنسخة Ollama المستضافة على خادمك العام (VPS أو نفق HTTPS عام) لتشغيل نماذج مثل Llama وQwen وMistral.',
    endpointHint: 'https://your-ollama-server.example.com/api/chat',
  },
};

function buildCodeSnippet(
  provider: ApiProvider,
  lang: 'curl' | 'node' | 'python',
  ollamaUrl: string,
  ollamaModel: string
): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://your-app.example.com';

  if (provider === 'ollama') {
    const targetUrl = (ollamaUrl.trim() || 'https://your-ollama-server.example.com').replace(/\/$/, '');
    const model = ollamaModel.trim() || 'llama3.2';
    if (lang === 'curl') {
      return `curl -X POST ${targetUrl}/api/chat \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "${model}",
    "stream": false,
    "messages": [
      { "role": "user", "content": "مرحباً، عرّف بنفسك بإيجاز." }
    ]
  }'`;
    }
    if (lang === 'node') {
      return `const response = await fetch('${targetUrl}/api/chat', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    model: '${model}',
    stream: false,
    messages: [{ role: 'user', content: 'مرحباً، عرّف بنفسك بإيجاز.' }],
  }),
});
const data = await response.json();
console.log(data.message?.content);`;
    }
    return `import requests

res = requests.post(
    "${targetUrl}/api/chat",
    json={
        "model": "${model}",
        "stream": False,
        "messages": [{"role": "user", "content": "مرحباً، عرّف بنفسك بإيجاز."}],
    },
    timeout=30,
)
print(res.json()["message"]["content"])`;
  }

  const modelParam = provider === 'md-cyber' ? 'md-cyber' : 'gemini-helium';
  if (lang === 'curl') {
    return `curl -X POST ${origin}/api/chat \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "${modelParam}",
    "stream": false,
    "messages": [
      { "role": "user", "content": "اشرح لي كيفية تأمين webhook لتيليجرام." }
    ]
  }'`;
  }
  if (lang === 'node') {
    return `const response = await fetch('${origin}/api/chat', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    model: '${modelParam}',
    stream: false,
    messages: [{ role: 'user', content: 'اشرح لي كيفية تأمين webhook لتيليجرام.' }],
  }),
});
const data = await response.json();
console.log(data.output);`;
  }
  return `import requests

res = requests.post(
    "${origin}/api/chat",
    json={
        "model": "${modelParam}",
        "stream": False,
        "messages": [{"role": "user", "content": "اشرح لي كيفية تأمين webhook لتيليجرام."}],
    },
    timeout=30,
)
print(res.json()["output"])`;
}

export function ApiHubView({ userId, configs, onConfigsUpdated }: ApiHubViewProps) {
  const [activeProvider, setActiveProvider] = useState<ApiProvider>('md-cyber');
  const [codeLang, setCodeLang] = useState<'curl' | 'node' | 'python'>('curl');
  const [copied, setCopied] = useState(false);

  // Playground state
  const [testPrompt, setTestPrompt] = useState('اكتب جملة ترحيبية قصيرة بالعربية لمستخدم جديد.');
  const [testOllamaUrl, setTestOllamaUrl] = useState('');
  const [testOllamaModel, setTestOllamaModel] = useState('llama3.2');
  const [testing, setTesting] = useState(false);
  const [responseJson, setResponseJson] = useState<string>('');
  const [testError, setTestError] = useState<string | null>(null);

  // Preset creation form
  const [presetName, setPresetName] = useState('');
  const [presetModel, setPresetModel] = useState('gemini-helium');
  const [presetEndpoint, setPresetEndpoint] = useState('');
  const [presetNotes, setPresetNotes] = useState('');
  const [savingPreset, setSavingPreset] = useState(false);

  const info = PROVIDER_INFO[activeProvider];
  const snippet = buildCodeSnippet(activeProvider, codeLang, testOllamaUrl, testOllamaModel);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(snippet);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleRunTest = async () => {
    if (!testPrompt.trim()) return;
    setTesting(true);
    setTestError(null);
    setResponseJson('');

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: activeProvider === 'gemini' ? 'gemini-helium' : activeProvider,
          ollamaUrl: activeProvider === 'ollama' ? testOllamaUrl : undefined,
          ollamaModel: activeProvider === 'ollama' ? testOllamaModel : undefined,
          stream: false,
          messages: [{ role: 'user', content: testPrompt.trim() }],
        }),
      });
      const data = await res.json();
      setResponseJson(JSON.stringify(data, null, 2));
      if (!res.ok) {
        setTestError((data as { error?: string }).error || 'فشل اختبار الواجهة.');
      }
    } catch (err) {
      setTestError(err instanceof Error ? err.message : 'تعذّر إرسال الطلب.');
    } finally {
      setTesting(false);
    }
  };

  const handleSavePreset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!presetName.trim()) return;
    setSavingPreset(true);
    const id = createSafeId('api');
    const path = `apiConfigs/${id}`;
    try {
      await setDoc(doc(db, 'apiConfigs', id), {
        id,
        ownerId: userId,
        name: presetName.trim().slice(0, 80),
        provider: activeProvider,
        modelName: (presetModel.trim() || info.defaultModel).slice(0, 100),
        endpointUrl: presetEndpoint.trim().slice(0, 300),
        notes: presetNotes.trim().slice(0, 500),
        enabled: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setPresetName('');
      setPresetEndpoint('');
      setPresetNotes('');
      onConfigsUpdated();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    } finally {
      setSavingPreset(false);
    }
  };

  const handleTogglePreset = async (cfg: ApiConfigRecord) => {
    const path = `apiConfigs/${cfg.id}`;
    try {
      await updateDoc(doc(db, 'apiConfigs', cfg.id), {
        enabled: !cfg.enabled,
        updatedAt: serverTimestamp(),
      });
      onConfigsUpdated();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  };

  const handleDeletePreset = async (cfg: ApiConfigRecord) => {
    const path = `apiConfigs/${cfg.id}`;
    try {
      await deleteDoc(doc(db, 'apiConfigs', cfg.id));
      onConfigsUpdated();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">API المطورين والنماذج</h1>
        <p className="mt-1 text-sm text-slate-400">
          توثيق ومختبر اختبار مباشر لنماذج Md cyber وGemini وOllama، مع حفظ إعداداتك المخصصة.
        </p>
      </div>

      {/* Model Tabs */}
      <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-[#111827] p-1 w-fit">
        {(['md-cyber', 'gemini', 'ollama'] as const).map((provider) => (
          <button
            key={provider}
            type="button"
            onClick={() => {
              setActiveProvider(provider);
              setPresetModel(PROVIDER_INFO[provider].defaultModel);
              setResponseJson('');
              setTestError(null);
            }}
            className={`rounded-md px-4 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              activeProvider === provider
                ? 'bg-blue-600 text-white'
                : 'text-slate-300 hover:bg-slate-800 hover:text-white'
            }`}
          >
            {PROVIDER_INFO[provider].title}
          </button>
        ))}
      </div>

      {/* Description & Code Example */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="space-y-4 rounded-xl border border-slate-800 bg-[#111827] p-6 xl:col-span-7">
          <div>
            <h2 className="text-base font-semibold text-white">{info.title}</h2>
            <p className="mt-1 text-sm text-slate-400">{info.description}</p>
            <p className="mt-2 font-mono text-xs text-slate-500">
              Endpoint: {info.endpointHint}
            </p>
          </div>

          <div className="flex items-center justify-between gap-2 pt-2">
            <div className="flex items-center gap-1 rounded-md bg-[#0B1220] p-1">
              {(['curl', 'node', 'python'] as const).map((lang) => (
                <button
                  key={lang}
                  type="button"
                  onClick={() => setCodeLang(lang)}
                  className={`rounded px-2.5 py-1 font-mono text-xs transition-colors whitespace-nowrap shrink-0 ${
                    codeLang === lang ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {lang}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'تم النسخ' : 'نسخ المثال'}
            </button>
          </div>

          <div dir="ltr" className="overflow-x-auto rounded-lg border border-slate-800 bg-[#090E17] p-4">
            <pre className="text-[12.5px] leading-relaxed text-slate-200 font-mono">
              <code>{snippet}</code>
            </pre>
          </div>
        </div>

        {/* Interactive API Tester */}
        <div className="flex flex-col space-y-4 rounded-xl border border-slate-800 bg-[#111827] p-6 xl:col-span-5">
          <div>
            <h2 className="text-base font-semibold text-white">مختبر اختبار الطلب</h2>
            <p className="mt-1 text-xs text-slate-400">
              أرسل طلباً فعلياً إلى نقطة <code className="text-slate-300">/api/chat</code> وعاين الرد بصيغة JSON.
            </p>
          </div>

          {activeProvider === 'ollama' && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-slate-400">رابط Ollama العام</label>
                <input
                  type="url"
                  dir="ltr"
                  value={testOllamaUrl}
                  onChange={(e) => setTestOllamaUrl(e.target.value)}
                  placeholder="https://ollama.example.com"
                  className="w-full rounded-lg border border-slate-700 bg-[#0B1220] px-3 py-1.5 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-400">اسم النموذج</label>
                <input
                  type="text"
                  dir="ltr"
                  value={testOllamaModel}
                  onChange={(e) => setTestOllamaModel(e.target.value)}
                  placeholder="llama3.2"
                  className="w-full rounded-lg border border-slate-700 bg-[#0B1220] px-3 py-1.5 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs text-slate-400">نص الاختبار</label>
            <textarea
              rows={3}
              value={testPrompt}
              onChange={(e) => setTestPrompt(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-[#0B1220] px-3 py-2 text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <button
            type="button"
            disabled={testing || !testPrompt.trim()}
            onClick={() => void handleRunTest()}
            className="inline-flex w-fit items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-500 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {testing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
            تشغيل الاختبار
          </button>

          {testError && (
            <div className="rounded-lg border border-red-500/40 bg-red-950/40 px-3 py-2 text-xs text-red-200">
              {testError}
            </div>
          )}

          {responseJson && (
            <div dir="ltr" className="max-h-56 overflow-auto rounded-lg border border-slate-800 bg-[#090E17] p-3">
              <pre className="text-[12px] leading-relaxed text-emerald-200 font-mono">
                <code>{responseJson}</code>
              </pre>
            </div>
          )}
        </div>
      </div>

      {/* Saved API Presets */}
      <div className="rounded-xl border border-slate-800 bg-[#111827] p-6">
        <h2 className="text-base font-semibold text-white">إعدادات النماذج المحفوظة</h2>
        <p className="mt-1 text-xs text-slate-400">
          احفظ تعريفات النماذج وروابط خوادم Ollama الخاصة بك في حسابك (يُدار مفتاح Gemini على الخادم تلقائياً).
        </p>

        <form
          onSubmit={(e) => void handleSavePreset(e)}
          className="mt-4 grid grid-cols-1 gap-3 border-b border-slate-800 pb-5 md:grid-cols-12"
        >
          <input
            type="text"
            required
            maxLength={80}
            value={presetName}
            onChange={(e) => setPresetName(e.target.value)}
            placeholder="اسم الإعداد (مثال: Ollama الإنتاج)"
            className="rounded-lg border border-slate-700 bg-[#0B1220] px-3 py-2 text-sm text-slate-100 md:col-span-3 focus:border-blue-500 focus:outline-none"
          />
          <input
            type="text"
            dir="ltr"
            required
            maxLength={100}
            value={presetModel}
            onChange={(e) => setPresetModel(e.target.value)}
            placeholder="llama3.2"
            className="rounded-lg border border-slate-700 bg-[#0B1220] px-3 py-2 font-mono text-xs text-slate-100 md:col-span-2 focus:border-blue-500 focus:outline-none"
          />
          <input
            type="text"
            dir="ltr"
            maxLength={300}
            value={presetEndpoint}
            onChange={(e) => setPresetEndpoint(e.target.value)}
            placeholder="https://... (اختياري)"
            className="rounded-lg border border-slate-700 bg-[#0B1220] px-3 py-2 font-mono text-xs text-slate-100 md:col-span-3 focus:border-blue-500 focus:outline-none"
          />
          <input
            type="text"
            maxLength={500}
            value={presetNotes}
            onChange={(e) => setPresetNotes(e.target.value)}
            placeholder="ملاحظة قصيرة"
            className="rounded-lg border border-slate-700 bg-[#0B1220] px-3 py-2 text-sm text-slate-100 md:col-span-2 focus:border-blue-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={savingPreset}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-60 md:col-span-2 whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            إضافة
          </button>
        </form>

        <div className="mt-4 overflow-x-auto">
          {configs.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500">
              لم تضف أي إعدادات API مخصصة بعد.
            </p>
          ) : (
            <table className="w-full min-w-[600px] text-right text-sm">
              <thead className="border-b border-slate-800 text-xs text-slate-400">
                <tr>
                  <th className="py-2.5 pl-4 font-medium">الاسم</th>
                  <th className="py-2.5 px-4 font-medium">المزود</th>
                  <th className="py-2.5 px-4 font-medium">النموذج</th>
                  <th className="py-2.5 px-4 font-medium">الحالة</th>
                  <th className="py-2.5 pr-4 font-medium text-left">إجراء</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {configs.map((cfg) => (
                  <tr key={cfg.id} className="hover:bg-slate-800/30">
                    <td className="py-3 pl-4">
                      <div className="font-medium text-white">{cfg.name}</div>
                      {cfg.notes && <div className="text-xs text-slate-400">{cfg.notes}</div>}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-300">{cfg.provider}</td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-300">{cfg.modelName}</td>
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => void handleTogglePreset(cfg)}
                        className={`text-xs font-medium ${
                          cfg.enabled ? 'text-emerald-400' : 'text-slate-500'
                        }`}
                      >
                        {cfg.enabled ? 'مفعّل' : 'معطّل'}
                      </button>
                    </td>
                    <td className="py-3 pr-4 text-left">
                      <button
                        type="button"
                        onClick={() => void handleDeletePreset(cfg)}
                        title="حذف"
                        className="rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-red-400"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
