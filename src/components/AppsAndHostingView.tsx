import { useCallback, useEffect, useState } from 'react';
import {
  Bot,
  Check,
  Code2,
  Copy,
  Download,
  Loader2,
  RefreshCw,
  Send,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import type {
  GeneratedAppSummary,
  HostedBotSummary,
  TelegramBotSlot,
} from '../types/app';

interface AppsAndHostingViewProps {
  isAdmin: boolean;
}

export function AppsAndHostingView({ isAdmin }: AppsAndHostingViewProps) {
  const [section, setSection] = useState<'apk' | 'telegram-bots'>('apk');

  // Native Android Kotlin Apps state
  const [apps, setApps] = useState<GeneratedAppSummary[]>([]);
  const [githubApkConfigured, setGithubApkConfigured] = useState(false);
  const [githubRepo, setGithubRepo] = useState<string | null>(null);
  const [appPrompt, setAppPrompt] = useState('');
  const [generatingApp, setGeneratingApp] = useState(false);
  const [appError, setAppError] = useState<string | null>(null);
  const [appMessage, setAppMessage] = useState<string | null>(null);

  // Inline Native Kotlin/XML Source Explorer
  const [selectedApp, setSelectedApp] = useState<GeneratedAppSummary | null>(null);
  const [sourceFiles, setSourceFiles] = useState<Record<string, string>>({});
  const [selectedFile, setSelectedFile] = useState<string>('');
  const [loadingFiles, setLoadingFiles] = useState(false);

  // Hosted Telegram Bots state
  const [hostedBots, setHostedBots] = useState<HostedBotSummary[]>([]);
  const [slots, setSlots] = useState<TelegramBotSlot[]>([]);
  const [botIdea, setBotIdea] = useState('');
  const [creatingBot, setCreatingBot] = useState(false);
  const [botError, setBotError] = useState<string | null>(null);
  const [botMessage, setBotMessage] = useState<string | null>(null);
  const [bindingSlug, setBindingSlug] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const loadApps = useCallback(async () => {
    try {
      const res = await fetch('/api/apps');
      if (!res.ok) return;
      const data = (await res.json()) as {
        githubApkConfigured: boolean;
        githubRepo: string | null;
        apps: GeneratedAppSummary[];
      };
      setGithubApkConfigured(Boolean(data.githubApkConfigured));
      setGithubRepo(data.githubRepo ?? null);
      setApps(Array.isArray(data.apps) ? data.apps : []);
    } catch {
      // Non-fatal refresh failure
    }
  }, []);

  const loadHostedBots = useCallback(async () => {
    try {
      const res = await fetch('/api/hosted-bots');
      if (!res.ok) return;
      const data = (await res.json()) as {
        bots: HostedBotSummary[];
        slots: TelegramBotSlot[];
      };
      setHostedBots(Array.isArray(data.bots) ? data.bots : []);
      setSlots(Array.isArray(data.slots) ? data.slots : []);
    } catch {
      // Non-fatal refresh failure
    }
  }, []);

  useEffect(() => {
    void loadApps();
    void loadHostedBots();
  }, [loadApps, loadHostedBots]);

  useEffect(() => {
    const hasBuilding = apps.some((a) => a.apkStatus === 'building');
    if (!hasBuilding) return;
    const id = setInterval(() => {
      void loadApps();
    }, 8000);
    return () => clearInterval(id);
  }, [apps, loadApps]);

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const inspectAppFiles = useCallback(async (app: GeneratedAppSummary) => {
    setSelectedApp(app);
    setSourceFiles({});
    setSelectedFile('');
    setLoadingFiles(true);
    try {
      const res = await fetch(`/api/apps/${encodeURIComponent(app.slug)}/files`);
      const data = (await res.json()) as { files?: Record<string, string> };
      if (res.ok && data.files) {
        setSourceFiles(data.files);
        const preferred =
          Object.keys(data.files).find((k) => k.endsWith('MainActivity.kt')) ||
          Object.keys(data.files)[0] ||
          '';
        setSelectedFile(preferred);
      }
    } finally {
      setLoadingFiles(false);
    }
  }, []);

  const handleGenerateApp = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = appPrompt.trim();
    if (!trimmed || generatingApp) return;
    setGeneratingApp(true);
    setAppError(null);
    setAppMessage(null);
    try {
      const res = await fetch('/api/apps/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: trimmed, autoBuildApk: githubApkConfigured }),
      });
      const data = (await res.json()) as {
        app?: GeneratedAppSummary;
        githubApkConfigured?: boolean;
        error?: string;
      };
      if (!res.ok || !data.app) {
        throw new Error(data.error || 'تعذّر برمجة تطبيق Kotlin.');
      }
      setAppPrompt('');
      setAppMessage(
        data.githubApkConfigured
          ? `تمت برمجة التطبيق الأصلي "${data.app.appName}" (Kotlin + XML) وبدأ تجميع ملف .apk الحقيقي عبر GitHub Actions.`
          : `تمت برمجة التطبيق الأصلي "${data.app.appName}" (${data.app.sourceFilesCount} ملف Kotlin/XML/Gradle — بدون WebView أو موقع ويب). أضف متغيرات GitHub في Settings > Secrets لتجميع ملف .apk.`
      );
      await loadApps();
      await inspectAppFiles(data.app);
    } catch (err) {
      setAppError(err instanceof Error ? err.message : 'حدث خطأ أثناء برمجة التطبيق.');
    } finally {
      setGeneratingApp(false);
    }
  };

  const handleBuildApk = async (app: GeneratedAppSummary) => {
    setAppError(null);
    setAppMessage(null);
    try {
      const res = await fetch(`/api/apps/${encodeURIComponent(app.slug)}/build-apk`, {
        method: 'POST',
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'تعذّر بدء تجميع APK.');
      }
      setAppMessage(`بدأ تجميع ملف .apk الحقيقي للتطبيق "${app.appName}" عبر GitHub Actions.`);
      await loadApps();
    } catch (err) {
      setAppError(err instanceof Error ? err.message : 'تعذّر بدء التجميع.');
    }
  };

  const handleDeleteApp = async (slug: string) => {
    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) return;
      const res = await fetch(`/api/apps/${encodeURIComponent(slug)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (res.ok) {
        if (selectedApp?.slug === slug) {
          setSelectedApp(null);
          setSourceFiles({});
          setSelectedFile('');
        }
        await loadApps();
      }
    } catch {
      // Non-fatal
    }
  };

  const handleCreateHostedBot = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = botIdea.trim();
    if (!trimmed || creatingBot) return;
    setCreatingBot(true);
    setBotError(null);
    setBotMessage(null);
    try {
      const res = await fetch('/api/hosted-bots', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: trimmed }),
      });
      const data = (await res.json()) as {
        bot?: HostedBotSummary;
        autoBoundSlot?: string | null;
        error?: string;
      };
      if (!res.ok || !data.bot) {
        throw new Error(data.error || 'تعذّر إنشاء بوت تيليجرام.');
      }
      setBotIdea('');
      setBotMessage(
        data.autoBoundSlot
          ? `تم إنشاء وتشغيل بوت تيليجرام "${data.bot.name}" فعلياً عبر ${data.autoBoundSlot}.`
          : `تم إنشاء بوت تيليجرام "${data.bot.name}". لتشغيله بيوزر مستقل أضف توكن @BotFather في Settings > Secrets باسم TELEGRAM_BOT_2_TOKEN ثم اربطه هنا.`
      );
      await loadHostedBots();
    } catch (err) {
      setBotError(err instanceof Error ? err.message : 'حدث خطأ أثناء إنشاء البوت.');
    } finally {
      setCreatingBot(false);
    }
  };

  const handleBindSlot = async (slug: string, envVarName: string) => {
    setBindingSlug(slug);
    setBotError(null);
    setBotMessage(null);
    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) {
        throw new Error('يتطلب ربط بوت تيليجرام تسجيل الدخول بحساب المطور المعتمد.');
      }
      const res = await fetch(`/api/hosted-bots/${encodeURIComponent(slug)}/bind-slot`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ envVarName }),
      });
      const data = (await res.json()) as { error?: string; username?: string | null };
      if (!res.ok) {
        throw new Error(data.error || 'تعذّر ربط البوت بالمتغير.');
      }
      setBotMessage(
        envVarName
          ? `تم ربط وتشغيل البوت على تيليجرام${data.username ? ` (@${data.username})` : ''}.`
          : 'تم فك ربط البوت عن التوكن.'
      );
      await loadHostedBots();
    } catch (err) {
      setBotError(err instanceof Error ? err.message : 'تعذّر تحديث ربط البوت.');
    } finally {
      setBindingSlug(null);
    }
  };

  const handleDeleteHostedBot = async (slug: string) => {
    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) return;
      const res = await fetch(`/api/hosted-bots/${encodeURIComponent(slug)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (res.ok) {
        await loadHostedBots();
      }
    } catch {
      // Non-fatal
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-white">
            تطبيقات أندرويد (Kotlin APK) وبوتات تيليجرام
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            برمجة تطبيقات أندرويد أصلية بلغة Kotlin وXML بدون مواقع ويب أو WebView، وإنشاء وتشغيل بوتات تيليجرام حقيقية مباشرة.
          </p>
        </div>
        <div className="flex w-fit items-center gap-1 rounded-lg border border-slate-800 bg-[#0D1320] p-1">
          <button
            type="button"
            onClick={() => setSection('apk')}
            className={`flex items-center gap-2 rounded-md px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              section === 'apk'
                ? 'bg-blue-600 text-white'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            <Smartphone className="h-3.5 w-3.5" />
            تطبيقات APK أصلية
          </button>
          <button
            type="button"
            onClick={() => setSection('telegram-bots')}
            className={`flex items-center gap-2 rounded-md px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              section === 'telegram-bots'
                ? 'bg-blue-600 text-white'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            <Send className="h-3.5 w-3.5" />
            بوتات تيليجرام المستضافة
          </button>
        </div>
      </div>

      {section === 'apk' && (
        <div className="space-y-6">
          <div
            className={`rounded-xl border p-4 text-xs leading-relaxed ${
              githubApkConfigured
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                : 'border-amber-500/30 bg-amber-500/10 text-amber-100'
            }`}
          >
            {githubApkConfigured ? (
              <span>
                محرك تجميع ملفات <strong>.apk</strong> الأصلية (Kotlin + Gradle 8.7) متصل عبر
                GitHub Actions (<code className="font-mono text-emerald-300">{githubRepo}</code>).
                كل تطبيق تنشئه يُجمَّع مباشرة إلى ملف <strong>.apk</strong> حقيقي قابل للتثبيت على
                أندرويد.
              </span>
            ) : (
              <div className="space-y-1.5">
                <p className="font-semibold text-amber-200">
                  تطبيقات Kotlin/XML أصلية 100% — بدون مواقع ويب وبدون ملفات zip مزيفة:
                </p>
                <p>
                  يبرمج النظام ملفات أندرويد الأصلية (<code className="font-mono">MainActivity.kt</code>{' '}
                  و<code className="font-mono">activity_main.xml</code> و<code className="font-mono">build.gradle.kts</code>)
                  فقط. ولأن هذا الخادم لا يحتوي على Android SDK محلياً، لتجميع ملف{' '}
                  <strong>.apk</strong> حقيقي وإرساله في تيليجرام أضف المتغيرين{' '}
                  <code className="font-mono">GITHUB_TOKEN</code> و{' '}
                  <code className="font-mono">GITHUB_APK_REPO</code> في{' '}
                  <strong>Settings &gt; Secrets</strong> ثم أعد تشغيل الخادم.
                </p>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
            <div className="space-y-5 xl:col-span-5">
              <form
                onSubmit={(e) => void handleGenerateApp(e)}
                className="rounded-xl border border-slate-800 bg-[#111827] p-5 space-y-4"
              >
                <div>
                  <label htmlFor="apk-prompt" className="block text-sm font-semibold text-white">
                    صف تطبيق الأندرويد الأصلي (Kotlin)
                  </label>
                  <p className="mt-1 text-xs text-slate-400">
                    يعمل أيضاً من داخل تيليجرام عبر الأمر{' '}
                    <code className="font-mono text-blue-300">/apk وصف التطبيق</code>.
                  </p>
                </div>
                <textarea
                  id="apk-prompt"
                  rows={3}
                  value={appPrompt}
                  onChange={(e) => setAppPrompt(e.target.value)}
                  placeholder="مثال: تطبيق عداد تسبيح أندرويد أصلي بواجهة داكنة مع حفظ العداد في SharedPreferences وزر تصفير..."
                  className="w-full rounded-lg border border-slate-700 bg-[#090E17] p-3 text-sm text-slate-100 placeholder-slate-500 outline-none focus:border-blue-500"
                />
                {appError && (
                  <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                    {appError}
                  </p>
                )}
                {appMessage && (
                  <p className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
                    {appMessage}
                  </p>
                )}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="submit"
                    disabled={generatingApp || !appPrompt.trim()}
                    className="flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-xs font-medium text-white transition-colors hover:bg-blue-500 disabled:opacity-50"
                  >
                    {generatingApp ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        جاري برمجة Kotlin...
                      </>
                    ) : (
                      <>
                        <Smartphone className="h-4 w-4" />
                        {githubApkConfigured ? 'برمجة وتجميع APK حقيقي' : 'برمجة كود Kotlin الأصلي'}
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => void loadApps()}
                    className="flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-300 hover:bg-slate-800"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    تحديث
                  </button>
                </div>
              </form>

              <div className="space-y-3">
                <h2 className="text-sm font-semibold text-white">
                  مشاريع Kotlin المبرمجة ({apps.length})
                </h2>
                {apps.length === 0 ? (
                  <div className="rounded-xl border border-slate-800 bg-[#111827] p-8 text-center text-xs text-slate-400">
                    لا توجد تطبيقات بعد. صف تطبيقك بالأعلى أو أرسل{' '}
                    <code className="font-mono text-slate-200">/apk</code> في بوت تيليجرام.
                  </div>
                ) : (
                  apps.map((app) => (
                    <div
                      key={app.slug}
                      className={`rounded-xl border p-4 space-y-3 transition-colors ${
                        selectedApp?.slug === app.slug
                          ? 'border-blue-500/60 bg-[#111827]'
                          : 'border-slate-800 bg-[#111827]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h3 className="truncate text-sm font-semibold text-white">
                            {app.appName}
                          </h3>
                          <p className="mt-0.5 truncate font-mono text-[11px] text-slate-400">
                            {app.packageName} · Native Kotlin ({app.sourceFilesCount} ملف)
                          </p>
                          <p className="mt-1 line-clamp-2 text-xs text-slate-400">
                            {app.description}
                          </p>
                        </div>
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => void handleDeleteApp(app.slug)}
                            aria-label="حذف التطبيق"
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-800 hover:text-red-400"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>

                      {app.apkStatus === 'building' && (
                        <div className="flex items-center gap-2 rounded-lg border border-blue-500/30 bg-blue-500/10 px-3 py-2 text-xs text-blue-200">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          جاري تجميع ملف .apk عبر GitHub Actions...
                        </div>
                      )}

                      {app.apkStatus === 'failed' && app.buildError && (
                        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                          {app.buildError}
                          {app.buildRunUrl && (
                            <a
                              href={app.buildRunUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="mr-2 underline"
                            >
                              سجل البناء
                            </a>
                          )}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2 border-t border-slate-800 pt-3">
                        <button
                          type="button"
                          onClick={() => void inspectAppFiles(app)}
                          className="flex items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-1.5 text-xs text-slate-100 hover:bg-slate-700"
                        >
                          <Code2 className="h-3.5 w-3.5" />
                          فحص ملفات Kotlin/XML
                        </button>

                        {app.apkStatus === 'ready' && app.apkDownloadUrl ? (
                          <a
                            href={app.apkDownloadUrl}
                            className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500"
                          >
                            <Download className="h-3.5 w-3.5" />
                            تنزيل .apk الحقيقي
                            {app.apkSizeBytes
                              ? ` (${(app.apkSizeBytes / (1024 * 1024)).toFixed(1)} MB)`
                              : ''}
                          </a>
                        ) : (
                          githubApkConfigured &&
                          app.apkStatus !== 'building' && (
                            <button
                              type="button"
                              onClick={() => void handleBuildApk(app)}
                              className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500"
                            >
                              <Download className="h-3.5 w-3.5" />
                              تجميع .apk الآن
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Inline Native Kotlin / XML Code Explorer */}
            <div className="xl:col-span-7">
              <div className="flex h-[560px] flex-col overflow-hidden rounded-xl border border-slate-800 bg-[#0D1320]">
                <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
                  <div className="min-w-0">
                    <h3 className="truncate text-xs font-semibold text-white">
                      {selectedApp
                        ? `كود Android الأصلي: ${selectedApp.appName}`
                        : 'مستعرض كود Kotlin / XML / Gradle'}
                    </h3>
                    {selectedApp && (
                      <p className="truncate font-mono text-[11px] text-slate-400">
                        {selectedApp.packageName}
                      </p>
                    )}
                  </div>
                  {selectedFile && sourceFiles[selectedFile] && (
                    <button
                      type="button"
                      onClick={() => void copyText(selectedFile, sourceFiles[selectedFile])}
                      className="flex shrink-0 items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
                    >
                      {copiedKey === selectedFile ? (
                        <Check className="h-3 w-3 text-emerald-400" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      نسخ الملف
                    </button>
                  )}
                </div>

                {!selectedApp ? (
                  <div className="flex flex-1 flex-col items-center justify-center p-6 text-center text-xs text-slate-500">
                    <Code2 className="mb-3 h-8 w-8 text-slate-600" />
                    أنشئ تطبيقاً أو اختر مشروعاً من القائمة لعرض كود Kotlin وملف layout XML الأصلي هنا (بدون WebView أو HTML).
                  </div>
                ) : (
                  <div className="flex min-h-0 flex-1 flex-col md:flex-row">
                    <div className="max-h-40 w-full overflow-y-auto border-b border-slate-800 p-2 md:max-h-none md:w-56 md:border-b-0 md:border-l">
                      {loadingFiles ? (
                        <div className="p-3 text-xs text-slate-400">جاري تحميل الملفات...</div>
                      ) : (
                        Object.keys(sourceFiles).map((filePath) => (
                          <button
                            key={filePath}
                            type="button"
                            onClick={() => setSelectedFile(filePath)}
                            dir="ltr"
                            className={`mb-1 block w-full truncate rounded-lg px-2.5 py-1.5 text-left font-mono text-[11px] transition-colors ${
                              selectedFile === filePath
                                ? 'bg-blue-600/20 text-blue-300'
                                : 'text-slate-400 hover:bg-slate-800 hover:text-slate-100'
                            }`}
                          >
                            {filePath.split('/').pop()}
                          </button>
                        ))
                      )}
                    </div>
                    <pre
                      dir="ltr"
                      className="flex-1 overflow-auto bg-[#090E17] p-4 font-mono text-[11px] leading-relaxed text-slate-200"
                    >
                      {sourceFiles[selectedFile] || ''}
                    </pre>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {section === 'telegram-bots' && (
        <div className="space-y-6">
          <div className="rounded-xl border border-slate-800 bg-[#111827] p-4 text-xs leading-relaxed text-slate-300 space-y-1.5">
            <p className="font-semibold text-white">
              تشغيل بوتات تيليجرام حقيقية 24/7 (وليس مواقع ويب):
            </p>
            <p>
              1) أنشئ بوتاً جديداً في <strong className="font-mono">@BotFather</strong> على تيليجرام واحصل على التوكن.
            </p>
            <p>
              2) أضف التوكن في <strong>Settings &gt; Secrets</strong> باسم{' '}
              <code className="font-mono text-blue-300">TELEGRAM_BOT_2_TOKEN</code> (أو{' '}
              <code className="font-mono text-blue-300">TELEGRAM_BOT_3_TOKEN</code> لبوت آخر)، ثم أعد تشغيل الخادم أو انشر التطبيق عبر <strong>Publish</strong> للعمل 24/7.
            </p>
            <p>
              3) اربط البوت الذي برمجته هنا بالمتغير ليبدأ الاستماع والرد مباشرة داخل تيليجرام فوراً! (ويمكنك أيضاً تجربته حالياً داخل بوتنا الرئيسي عبر الأمر{' '}
              <code className="font-mono text-blue-300">/usebot</code>).
            </p>
          </div>

          {/* Discovered Token Slots from Settings > Secrets (Names & status only, never values) */}
          <div className="rounded-xl border border-slate-800 bg-[#111827] p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold text-white">
                منافذ بوتات تيليجرام المكتشفة من Settings &gt; Secrets ({slots.length})
              </h2>
              <button
                type="button"
                onClick={() => void loadHostedBots()}
                className="flex items-center gap-1 text-[11px] text-slate-400 hover:text-white"
              >
                <RefreshCw className="h-3 w-3" />
                تحديث الحالة
              </button>
            </div>
            {slots.length === 0 ? (
              <p className="mt-2 text-xs text-slate-400">
                لا توجد منافذ إضافية مضافة حالياً. أضف{' '}
                <code className="font-mono text-slate-200">TELEGRAM_BOT_2_TOKEN</code> في{' '}
                <strong>Settings &gt; Secrets</strong> لتشغيل بوت تيليجرام ثانٍ مستقل جنباً إلى جنب مع البوت الرئيسي.
              </p>
            ) : (
              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {slots.map((slot) => (
                  <div
                    key={slot.envVarName}
                    className="rounded-lg border border-slate-800 bg-[#090E17] p-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-mono text-[11px] text-slate-200">
                        {slot.envVarName}
                      </span>
                      <span
                        className={
                          slot.pollingActive ? 'text-[11px] text-emerald-400' : 'text-[11px] text-amber-300'
                        }
                      >
                        {slot.pollingActive ? 'يعمل حياً' : 'متاح للربط'}
                      </span>
                    </div>
                    {slot.username && (
                      <p className="mt-1 font-mono text-[11px] text-blue-300">@{slot.username}</p>
                    )}
                    {slot.lastError && (
                      <p className="mt-1 text-[11px] text-red-300">{slot.lastError}</p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <form
            onSubmit={(e) => void handleCreateHostedBot(e)}
            className="rounded-xl border border-slate-800 bg-[#111827] p-5 space-y-4"
          >
            <label htmlFor="bot-idea" className="block text-sm font-semibold text-white">
              صف فكرة بوت تيليجرام الذي تريد برمجته وتشغيله
            </label>
            <textarea
              id="bot-idea"
              rows={3}
              value={botIdea}
              onChange={(e) => setBotIdea(e.target.value)}
              placeholder="مثال: بوت تيليجرام لخدمة عملاء متجر إلكتروني يرد على أسئلة الطلبات والشحن والأسعار بالعربية..."
              className="w-full rounded-lg border border-slate-700 bg-[#090E17] p-3 text-sm text-slate-100 placeholder-slate-500 outline-none focus:border-blue-500"
            />
            {botError && (
              <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                {botError}
              </p>
            )}
            {botMessage && (
              <p className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
                {botMessage}
              </p>
            )}
            <button
              type="submit"
              disabled={creatingBot || !botIdea.trim()}
              className="flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-50"
            >
              {creatingBot ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  جاري برمجة بوت تيليجرام...
                </>
              ) : (
                <>
                  <Bot className="h-4 w-4" />
                  إنشاء بوت تيليجرام
                </>
              )}
            </button>
          </form>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {hostedBots.length === 0 ? (
              <div className="rounded-xl border border-slate-800 bg-[#111827] p-8 text-center text-xs text-slate-400 lg:col-span-2">
                لا توجد بوتات تيليجرام منشأة حالياً. أنشئ أول بوت بالأعلى أو أرسل{' '}
                <code className="font-mono text-slate-200">/newbot</code> في تيليجرام.
              </div>
            ) : (
              hostedBots.map((bot, idx) => (
                <div
                  key={bot.slug}
                  className="flex flex-col justify-between rounded-xl border border-slate-800 bg-[#111827] p-5 space-y-4"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="truncate text-sm font-semibold text-white">{bot.name}</h3>
                        <p className="mt-1 text-xs leading-relaxed text-slate-400">
                          {bot.description}
                        </p>
                      </div>
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteHostedBot(bot.slug)}
                          aria-label="حذف البوت"
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-800 hover:text-red-400"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {bot.commands.map((cmd) => (
                        <span
                          key={cmd}
                          className="rounded border border-slate-700 bg-[#090E17] px-2 py-0.5 font-mono text-[11px] text-slate-300"
                        >
                          {cmd}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-3 border-t border-slate-800 pt-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span
                        className={
                          bot.telegramPollingActive
                            ? 'font-medium text-emerald-400'
                            : 'text-slate-400'
                        }
                      >
                        {bot.telegramPollingActive
                          ? `يعمل حياً على تيليجرام${bot.telegramUsername ? ` (@${bot.telegramUsername})` : ''}`
                          : `جاهز داخل تيليجرام عبر /usebot ${hostedBots.length - idx}`}
                      </span>
                      <span className="text-[11px] text-slate-400 tabular-nums">
                        {bot.messagesHandled} رسالة
                      </span>
                    </div>

                    {isAdmin && slots.length > 0 && (
                      <div className="flex items-center gap-2">
                        <select
                          value={bot.telegramEnvVar ?? ''}
                          disabled={bindingSlug === bot.slug}
                          onChange={(e) => void handleBindSlot(bot.slug, e.target.value)}
                          className="flex-1 rounded-lg border border-slate-700 bg-[#090E17] px-3 py-1.5 font-mono text-[11px] text-slate-200 outline-none focus:border-blue-500"
                        >
                          <option value="">بدون توكن مستقل (تجربة عبر /usebot)</option>
                          {slots.map((slot) => (
                            <option key={slot.envVarName} value={slot.envVarName}>
                              {slot.envVarName}
                              {slot.username ? ` (@${slot.username})` : ''}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                    {bot.telegramLastError && (
                      <p className="text-[11px] text-red-300">{bot.telegramLastError}</p>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
