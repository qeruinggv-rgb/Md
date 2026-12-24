import { useEffect, useState } from 'react';
import {
  Loader2,
  Pause,
  Play,
  RefreshCw,
  Send,
  Server,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  getCountFromServer,
  getDocs,
  limit,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  DEVELOPER_REFERENCE_ID,
  type BotRecord,
  type UserProfile,
} from '../types/app';

interface DeveloperPanelViewProps {
  profile: UserProfile;
  isAdmin: boolean;
  bots: BotRecord[];
  apiConfigCount: number;
  conversationCount: number;
  onBotsUpdated: () => void;
  onExportBot: (bot: BotRecord) => void;
}

export function DeveloperPanelView({
  profile,
  isAdmin,
  bots,
  apiConfigCount,
  conversationCount,
  onBotsUpdated,
  onExportBot,
}: DeveloperPanelViewProps) {
  const [viewScope, setViewScope] = useState<'mine' | 'all'>('mine');
  const [allUsers, setAllUsers] = useState<UserProfile[]>([]);
  const [allBots, setAllBots] = useState<BotRecord[]>([]);
  const [totalUsersCount, setTotalUsersCount] = useState<number | null>(null);
  const [loadingAdmin, setLoadingAdmin] = useState(false);

  const [telegramStatus, setTelegramStatus] = useState<{
    configured: boolean;
    connected?: boolean;
    botUsername?: string;
    botFirstName?: string;
    webhookUrl?: string;
    expectedWebhookUrl?: string;
    pendingUpdates?: number;
    lastErrorMessage?: string;
    pollingActive?: boolean;
    messagesHandled?: number;
    lastPollError?: string;
    commandsSynced?: boolean;
    ollamaConfigured?: boolean;
    ollamaModel?: string;
    monthlyActiveUsers?: number;
    hostedSitesCount?: number;
    error?: string;
  } | null>(null);
  const [telegramLoading, setTelegramLoading] = useState(false);
  const [telegramActionLoading, setTelegramActionLoading] = useState(false);
  const [telegramNotice, setTelegramNotice] = useState<string | null>(null);

  const getAuthHeaders = async (): Promise<HeadersInit> => {
    const token = await auth.currentUser?.getIdToken();
    return token ? { Authorization: `Bearer ${token}` } : {};
  };

  const fetchTelegramStatus = async () => {
    if (!isAdmin) return;
    setTelegramLoading(true);
    setTelegramNotice(null);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/telegram/status', { headers });
      const data = await res.json();
      setTelegramStatus(data);
    } catch {
      setTelegramStatus({
        configured: false,
        error: 'تعذّر قراءة حالة بوت تيليجرام من الخادم.',
      });
    } finally {
      setTelegramLoading(false);
    }
  };

  useEffect(() => {
    if (isAdmin) {
      void fetchTelegramStatus();
    }
  }, [isAdmin]);

  const handleSetWebhook = async () => {
    setTelegramActionLoading(true);
    setTelegramNotice(null);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/telegram/set-webhook', { method: 'POST', headers });
      const data = (await res.json()) as { ok?: boolean; webhookUrl?: string; error?: string };
      if (!res.ok) {
        setTelegramNotice(data.error || 'تعذّر تفعيل Webhook.');
      } else {
        setTelegramNotice('تم ربط وتفعيل Webhook بنجاح على خوادم تيليجرام.');
        await fetchTelegramStatus();
      }
    } catch {
      setTelegramNotice('حدث خطأ أثناء الاتصال بالخادم.');
    } finally {
      setTelegramActionLoading(false);
    }
  };

  const handleDeleteWebhook = async () => {
    setTelegramActionLoading(true);
    setTelegramNotice(null);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/telegram/delete-webhook', { method: 'POST', headers });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok) {
        setTelegramNotice(data.error || 'تعذّر إلغاء Webhook.');
      } else {
        setTelegramNotice('تم إلغاء Webhook بنجاح.');
        await fetchTelegramStatus();
      }
    } catch {
      setTelegramNotice('حدث خطأ أثناء الاتصال بالخادم.');
    } finally {
      setTelegramActionLoading(false);
    }
  };

  const handleTogglePolling = async (enable: boolean) => {
    setTelegramActionLoading(true);
    setTelegramNotice(null);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/telegram/polling', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: enable, forceClearWebhook: enable }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok) {
        setTelegramNotice(data.error || 'تعذّر تغيير حالة تشغيل البوت.');
      } else {
        setTelegramNotice(
          enable
            ? 'تم تشغيل الاستقبال المباشر للبوت — يمكنك مراسلته الآن على تيليجرام.'
            : 'تم إيقاف الاستقبال المباشر للبوت.'
        );
        await fetchTelegramStatus();
      }
    } catch {
      setTelegramNotice('حدث خطأ أثناء الاتصال بالخادم.');
    } finally {
      setTelegramActionLoading(false);
    }
  };

  const handleSyncCommands = async () => {
    setTelegramActionLoading(true);
    setTelegramNotice(null);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/telegram/sync-commands', { method: 'POST', headers });
      const data = (await res.json()) as { ok?: boolean; commandsCount?: number; error?: string };
      if (!res.ok) {
        setTelegramNotice(data.error || 'تعذّر تحديث قائمة أوامر الزر الأزرق.');
      } else {
        setTelegramNotice(
          `تم تحديث زر القائمة (☰) بـ ${data.commandsCount ?? 6} أوامر في تيليجرام بنجاح.`
        );
        await fetchTelegramStatus();
      }
    } catch {
      setTelegramNotice('حدث خطأ أثناء الاتصال بالخادم.');
    } finally {
      setTelegramActionLoading(false);
    }
  };

  useEffect(() => {
    if (!isAdmin || viewScope !== 'all') return;
    let active = true;
    async function loadAdminData() {
      setLoadingAdmin(true);
      try {
        const [usersCountSnap, usersSnap, botsSnap] = await Promise.all([
          getCountFromServer(collection(db, 'users')),
          getDocs(query(collection(db, 'users'), limit(30))),
          getDocs(query(collection(db, 'bots'), limit(50))),
        ]);
        if (!active) return;
        setTotalUsersCount(usersCountSnap.data().count);
        setAllUsers(usersSnap.docs.map((d) => d.data() as UserProfile));
        setAllBots(botsSnap.docs.map((d) => d.data() as BotRecord));
      } catch (err) {
        if (active) handleFirestoreError(err, OperationType.LIST, 'users');
      } finally {
        if (active) setLoadingAdmin(false);
      }
    }
    void loadAdminData();
    return () => {
      active = false;
    };
  }, [isAdmin, viewScope]);

  const displayedBots = isAdmin && viewScope === 'all' ? allBots : bots;
  const readyCount = displayedBots.filter((b) => b.status === 'ready').length;

  const handleToggleBot = async (bot: BotRecord) => {
    const nextStatus = bot.status === 'paused' ? 'ready' : 'paused';
    const path = `bots/${bot.id}`;
    try {
      await updateDoc(doc(db, 'bots', bot.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      if (viewScope === 'all') {
        setAllBots((prev) =>
          prev.map((b) => (b.id === bot.id ? { ...b, status: nextStatus } : b))
        );
      }
      onBotsUpdated();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  };

  const handleDeleteBot = async (bot: BotRecord) => {
    const path = `bots/${bot.id}`;
    try {
      await deleteDoc(doc(db, 'bots', bot.id));
      if (viewScope === 'all') {
        setAllBots((prev) => prev.filter((b) => b.id !== bot.id));
      }
      onBotsUpdated();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="font-mono text-xs text-blue-400 tabular-nums">
            Developer ID: {DEVELOPER_REFERENCE_ID}
          </p>
          <h1 className="mt-1 text-2xl font-bold text-white">لوحة تحكم المطور</h1>
          <p className="mt-1 text-sm text-slate-400">
            إدارة البوتات، مراجعة ضوابط الأمان، ومتابعة الحساب والإحصائيات الفعلية من قاعدة البيانات.
          </p>
        </div>

        {isAdmin && (
          <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-[#111827] p-1">
            <button
              type="button"
              onClick={() => setViewScope('mine')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                viewScope === 'mine' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              مشاريعي
            </button>
            <button
              type="button"
              onClick={() => setViewScope('all')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                viewScope === 'all' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              إشراف المنصة
            </button>
          </div>
        )}
      </div>

      {/* Real Firestore KPI Strip */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-800 bg-[#111827] p-5">
          <div className="text-xs text-slate-400">البوتات المحفوظة</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-white tabular-nums">
            {displayedBots.length}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {readyCount} جاهز للنشر
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#111827] p-5">
          <div className="text-xs text-slate-400">المحادثات المحفوظة</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-white tabular-nums">
            {conversationCount}
          </div>
          <div className="mt-1 text-xs text-slate-500">محفوظة لحسابك</div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#111827] p-5">
          <div className="text-xs text-slate-400">إعدادات API</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-white tabular-nums">
            {apiConfigCount}
          </div>
          <div className="mt-1 text-xs text-slate-500">Gemini · Ollama · Md cyber</div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#111827] p-5">
          <div className="text-xs text-slate-400">معرّف المطور</div>
          <div className="mt-2 font-mono text-xl font-semibold text-blue-400 tabular-nums">
            {DEVELOPER_REFERENCE_ID}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {isAdmin ? 'حساب مشرف موثّق' : 'صلاحية مستخدم قياسي'}
          </div>
        </div>
      </div>

      {/* Live Telegram Bot Connection (reads TELEGRAM_BOT_TOKEN from Settings > Secrets) */}
      {isAdmin && (
      <div className="rounded-xl border border-slate-800 bg-[#111827] p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Send className="h-5 w-5 text-blue-400" />
            <div>
              <h2 className="text-base font-semibold text-white">ربط بوت تيليجرام المباشر</h2>
              <p className="text-xs text-slate-400">
                يقرأ الخادم المتغير السري <code className="text-slate-200">TELEGRAM_BOT_TOKEN</code> مباشرة من Settings &gt; Secrets دون كشفه في المتصفح.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={telegramLoading}
              onClick={() => void fetchTelegramStatus()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${telegramLoading ? 'animate-spin' : ''}`} />
              تحديث الحالة
            </button>
            {telegramStatus?.connected && (
              <>
                <button
                  type="button"
                  disabled={telegramActionLoading}
                  onClick={() => void handleTogglePolling(!telegramStatus.pollingActive)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 ${
                    telegramStatus.pollingActive
                      ? 'border border-amber-500/40 bg-amber-950/30 text-amber-300 hover:bg-amber-950/60'
                      : 'bg-emerald-600 text-white hover:bg-emerald-500'
                  }`}
                >
                  {telegramActionLoading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {telegramStatus.pollingActive ? 'إيقاف البوت' : 'تشغيل البوت مباشرة'}
                </button>
                <button
                  type="button"
                  disabled={telegramActionLoading}
                  onClick={() => void handleSyncCommands()}
                  className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  تحديث أوامر القائمة (☰)
                </button>
                <button
                  type="button"
                  disabled={telegramActionLoading}
                  onClick={() => void handleSetWebhook()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  تفعيل Webhook
                </button>
                {telegramStatus.webhookUrl && (
                  <button
                    type="button"
                    disabled={telegramActionLoading}
                    onClick={() => void handleDeleteWebhook()}
                    className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-red-300 disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    إلغاء Webhook
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-4 border-t border-slate-800 pt-4 text-sm sm:grid-cols-3 lg:grid-cols-6">
          <div>
            <div className="text-xs text-slate-400">حالة السر</div>
            <div
              className={`mt-1 text-xs font-medium ${
                telegramStatus?.connected
                  ? 'text-emerald-400'
                  : telegramStatus?.configured
                    ? 'text-amber-400'
                    : 'text-slate-400'
              }`}
            >
              {telegramLoading && !telegramStatus
                ? 'جاري الفحص...'
                : telegramStatus?.connected
                  ? 'متصل'
                  : telegramStatus?.configured
                    ? 'تحقق من التوكن'
                    : 'غير مضبوط'}
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-400">معرّف البوت</div>
            <div className="mt-1 font-mono text-xs text-slate-100">
              {telegramStatus?.botUsername
                ? `@${telegramStatus.botUsername}`
                : telegramStatus?.botFirstName || '—'}
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-400">النموذج النشط</div>
            <div className="mt-1 font-mono text-xs text-blue-300">
              {telegramStatus?.ollamaConfigured
                ? `ollama:${telegramStatus.ollamaModel}`
                : 'md-cyber'}
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-400">مستخدمو الشهر (الخادم)</div>
            <div className="mt-1 font-mono text-xs text-white tabular-nums">
              {telegramStatus?.monthlyActiveUsers ?? 0}
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-400">المواقع المستضافة</div>
            <div className="mt-1 font-mono text-xs text-white tabular-nums">
              {telegramStatus?.hostedSitesCount ?? 0}
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-400">حالة التشغيل</div>
            <div
              className={`mt-1 text-xs font-medium ${
                telegramStatus?.pollingActive
                  ? 'text-emerald-400'
                  : telegramStatus?.webhookUrl
                    ? 'text-blue-400'
                    : 'text-slate-400'
              }`}
            >
              {telegramStatus?.pollingActive
                ? `مباشر (${telegramStatus.messagesHandled ?? 0} رد)`
                : telegramStatus?.webhookUrl
                  ? 'Webhook'
                  : 'متوقف'}
            </div>
          </div>
        </div>

        <p className="mt-3 text-xs text-slate-400">
          ملاحظة: عدّاد «المستخدمين شهرياً» الذي يظهر تحت صورة البوت داخل تطبيق تيليجرام يُحسب تلقائياً من تيليجرام نفسها ولا يمكن تعديله برمجياً. كما يدعم البوت زر القائمة الأزرق (☰) بالأوامر: <code className="text-slate-200">/site</code>، <code className="text-slate-200">/sites</code>، <code className="text-slate-200">/model</code>، <code className="text-slate-200">/ollama</code>.
        </p>

        {(telegramStatus?.error ||
          telegramStatus?.lastPollError ||
          telegramStatus?.lastErrorMessage ||
          telegramNotice) && (
          <div className="mt-3 rounded-lg border border-slate-700 bg-[#0B1220] px-3.5 py-2.5 text-xs text-slate-200">
            {telegramNotice ||
              telegramStatus?.error ||
              telegramStatus?.lastPollError ||
              `آخر خطأ من تيليجرام: ${telegramStatus?.lastErrorMessage}`}
          </div>
        )}
      </div>
      )}

      {/* Developer Account Identity & Safety Matrix */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-slate-800 bg-[#111827] p-6 lg:col-span-5">
          <h2 className="text-base font-semibold text-white">بيانات الجلسة الحالية</h2>
          <div className="mt-4 divide-y divide-slate-800/80 text-sm">
            <div className="flex items-center justify-between py-2.5">
              <span className="text-slate-400">الاسم</span>
              <span className="text-slate-100">{profile.displayName}</span>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <span className="text-slate-400">البريد الإلكتروني</span>
              <span className="font-mono text-xs text-slate-200">{profile.email}</span>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <span className="text-slate-400">الدور</span>
              <span className="text-slate-100">{isAdmin ? 'مطور ومشرف' : 'مستخدم'}</span>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <span className="text-slate-400">معرّف المطور المرجعي</span>
              <span className="font-mono text-xs text-blue-400 tabular-nums">
                {DEVELOPER_REFERENCE_ID}
              </span>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#111827] p-6 lg:col-span-7">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-emerald-400" />
            <h2 className="text-base font-semibold text-white">ضوابط السلامة وحوكمة النماذج</h2>
          </div>
          <div className="mt-4 divide-y divide-slate-800/80 text-sm">
            <div className="flex items-center justify-between py-2.5 gap-4">
              <span className="text-slate-300">منع الهجمات والبرمجيات الخبيثة</span>
              <span className="text-xs font-medium text-emerald-400 whitespace-nowrap shrink-0">
                مفعّل دائماً
              </span>
            </div>
            <div className="flex items-center justify-between py-2.5 gap-4">
              <span className="text-slate-300">فلاتر الأمان على Md cyber وGemini</span>
              <span className="text-xs font-medium text-emerald-400 whitespace-nowrap shrink-0">
                غير قابلة للتعطيل
              </span>
            </div>
            <div className="flex items-center justify-between py-2.5 gap-4">
              <span className="text-slate-300">حماية مفاتيح الخادم (GEMINI_API_KEY)</span>
              <span className="text-xs font-medium text-emerald-400 whitespace-nowrap shrink-0">
                خادم فقط
              </span>
            </div>
            <div className="flex items-center justify-between py-2.5 gap-4">
              <span className="text-slate-300">استضافة البوتات 24/7</span>
              <span className="text-xs font-medium text-amber-400 whitespace-nowrap shrink-0">
                عبر التصدير لخادم خارجي
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Admin Registered Users Table */}
      {isAdmin && viewScope === 'all' && (
        <div className="overflow-x-auto rounded-xl border border-slate-800 bg-[#111827]">
          <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Users className="h-4 w-4 text-blue-400" />
              <span>الحسابات المسجلة</span>
            </div>
            <span className="font-mono text-xs text-slate-400 tabular-nums">
              {totalUsersCount ?? allUsers.length} حساب
            </span>
          </div>
          {loadingAdmin ? (
            <div className="p-6 text-center text-sm text-slate-400">جاري التحميل...</div>
          ) : (
            <table className="w-full min-w-[560px] text-right text-sm">
              <thead className="border-b border-slate-800 text-xs text-slate-400">
                <tr>
                  <th className="px-5 py-3 font-medium">الاسم</th>
                  <th className="px-4 py-3 font-medium">البريد الإلكتروني</th>
                  <th className="px-4 py-3 font-medium">الدور</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {allUsers.map((u) => (
                  <tr key={u.uid} className="hover:bg-slate-800/30">
                    <td className="px-5 py-3 text-white">{u.displayName}</td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-300">{u.email}</td>
                    <td className="px-4 py-3 text-xs text-slate-300">
                      {u.role === 'developer' ? 'مطور ومشرف' : 'مستخدم'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* Bot Operations Table */}
      <div className="overflow-x-auto rounded-xl border border-slate-800 bg-[#111827]">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-white">إدارة تشغيل وتصدير البوتات</h2>
          <span className="font-mono text-xs text-slate-400 tabular-nums">
            {displayedBots.length} بوت
          </span>
        </div>
        {displayedBots.length === 0 ? (
          <div className="px-6 py-10 text-center text-sm text-slate-400">
            لا توجد بوتات لعرضها حالياً.
          </div>
        ) : (
          <table className="w-full min-w-[640px] text-right text-sm">
            <thead className="border-b border-slate-800 text-xs text-slate-400">
              <tr>
                <th className="px-5 py-3 font-medium">البوت</th>
                <th className="px-4 py-3 font-medium">المنصة</th>
                <th className="px-4 py-3 font-medium">النموذج</th>
                <th className="px-4 py-3 font-medium">الحالة</th>
                <th className="px-5 py-3 font-medium text-left">التحكم</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {displayedBots.map((bot) => (
                <tr key={bot.id} className="hover:bg-slate-800/30">
                  <td className="px-5 py-3 font-medium text-white">{bot.name}</td>
                  <td className="px-4 py-3 text-slate-300">{bot.platform}</td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-300">
                    {bot.modelType}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`text-xs font-medium ${
                        bot.status === 'ready'
                          ? 'text-emerald-400'
                          : bot.status === 'paused'
                            ? 'text-amber-400'
                            : 'text-slate-400'
                      }`}
                    >
                      {bot.status === 'ready'
                        ? 'جاهز'
                        : bot.status === 'paused'
                          ? 'متوقف'
                          : 'مسودة'}
                    </span>
                  </td>
                  <td className="px-5 py-3">
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => onExportBot(bot)}
                        title="تصدير للخادم 24/7"
                        className="rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-emerald-400"
                      >
                        <Server className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleToggleBot(bot)}
                        title={bot.status === 'paused' ? 'تفعيل' : 'إيقاف'}
                        className="rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-amber-400"
                      >
                        {bot.status === 'paused' ? (
                          <Play className="h-4 w-4" />
                        ) : (
                          <Pause className="h-4 w-4" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteBot(bot)}
                        title="حذف"
                        className="rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-red-400"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
