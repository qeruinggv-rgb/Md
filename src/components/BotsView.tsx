import { useMemo, useState } from 'react';
import {
  Bot,
  MessageSquare,
  Pause,
  Pencil,
  Play,
  Plus,
  Search,
  Server,
  Trash2,
  X,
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
import type { BotPlatform, BotRecord, BotStatus, ModelType } from '../types/app';

interface BotsViewProps {
  userId: string;
  bots: BotRecord[];
  loading: boolean;
  onBotsUpdated: () => void;
  onTestBot: (bot: BotRecord) => void;
  onExportBot: (bot: BotRecord) => void;
}

const PLATFORM_LABELS: Record<BotPlatform, string> = {
  telegram: 'تيليجرام',
  discord: 'ديسكورد',
  webhook: 'Webhook',
  web: 'ويب',
};

const STATUS_LABELS: Record<BotStatus, string> = {
  draft: 'مسودة',
  ready: 'جاهز للنشر',
  paused: 'متوقف',
};

interface FormState {
  name: string;
  description: string;
  platform: BotPlatform;
  modelType: ModelType;
  systemPrompt: string;
  webhookUrl: string;
  ollamaModel: string;
  status: BotStatus;
}

const EMPTY_FORM: FormState = {
  name: '',
  description: '',
  platform: 'telegram',
  modelType: 'md-cyber',
  systemPrompt:
    'أنت مساعد ذكي باللغة العربية، تجيب بدقة ووضوح وتلتزم بضوابط السلامة والأمان.',
  webhookUrl: '',
  ollamaModel: 'llama3.2',
  status: 'ready',
};

export function BotsView({
  userId,
  bots,
  loading,
  onBotsUpdated,
  onTestBot,
  onExportBot,
}: BotsViewProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [platformFilter, setPlatformFilter] = useState<'all' | BotPlatform>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingBot, setEditingBot] = useState<BotRecord | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const filteredBots = useMemo(() => {
    return bots.filter((bot) => {
      const matchesPlatform = platformFilter === 'all' || bot.platform === platformFilter;
      const q = searchTerm.trim().toLowerCase();
      const matchesSearch =
        !q ||
        bot.name.toLowerCase().includes(q) ||
        bot.description.toLowerCase().includes(q) ||
        bot.modelType.toLowerCase().includes(q);
      return matchesPlatform && matchesSearch;
    });
  }, [bots, platformFilter, searchTerm]);

  const openCreate = () => {
    setEditingBot(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (bot: BotRecord) => {
    setEditingBot(bot);
    setForm({
      name: bot.name,
      description: bot.description,
      platform: bot.platform,
      modelType: bot.modelType,
      systemPrompt: bot.systemPrompt,
      webhookUrl: bot.webhookUrl,
      ollamaModel: bot.ollamaModel || 'llama3.2',
      status: bot.status,
    });
    setFormError(null);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) {
      setFormError('يرجى إدخال اسم البوت.');
      return;
    }
    setSaving(true);
    setFormError(null);

    const payload = {
      name: form.name.trim().slice(0, 80),
      description: form.description.trim().slice(0, 400),
      platform: form.platform,
      modelType: form.modelType,
      systemPrompt: form.systemPrompt.trim().slice(0, 4000),
      webhookUrl: form.webhookUrl.trim().slice(0, 300),
      ollamaModel: form.modelType === 'ollama' ? form.ollamaModel.trim().slice(0, 100) : '',
      status: form.status,
      updatedAt: serverTimestamp(),
    };

    try {
      if (editingBot) {
        const path = `bots/${editingBot.id}`;
        try {
          await updateDoc(doc(db, 'bots', editingBot.id), payload);
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, path);
        }
      } else {
        const botId = createSafeId('bot');
        const path = `bots/${botId}`;
        try {
          await setDoc(doc(db, 'bots', botId), {
            id: botId,
            ownerId: userId,
            ...payload,
            createdAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, path);
        }
      }
      setModalOpen(false);
      onBotsUpdated();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'تعذّر حفظ البوت.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (bot: BotRecord) => {
    const nextStatus: BotStatus = bot.status === 'paused' ? 'ready' : 'paused';
    const path = `bots/${bot.id}`;
    try {
      await updateDoc(doc(db, 'bots', bot.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      onBotsUpdated();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  };

  const handleDelete = async (bot: BotRecord) => {
    const path = `bots/${bot.id}`;
    try {
      await deleteDoc(doc(db, 'bots', bot.id));
      onBotsUpdated();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">البوتات المنشأة</h1>
          <p className="mt-1 text-sm text-slate-400">
            أنشئ بوتاتك واختبرها ثم صدّر ملفات التشغيل الكاملة (Docker · Node.js · Cloud Run) للاستضافة الدائمة 24/7 على سيرفر حقيقي.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-500 whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          إنشاء بوت جديد
        </button>
      </div>

      {/* Filters Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full max-w-xs">
          <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="ابحث باسم البوت أو النموذج..."
            className="w-full rounded-lg border border-slate-800 bg-[#111827] py-2 pr-9 pl-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-[#111827] p-1">
          {(['all', 'telegram', 'discord', 'webhook', 'web'] as const).map((plat) => (
            <button
              key={plat}
              type="button"
              onClick={() => setPlatformFilter(plat)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                platformFilter === plat
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {plat === 'all' ? 'الكل' : PLATFORM_LABELS[plat]}
            </button>
          ))}
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto rounded-xl border border-slate-800 bg-[#111827]">
        {loading ? (
          <div className="space-y-3 p-6">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-11 animate-pulse rounded bg-slate-800/60" />
            ))}
          </div>
        ) : filteredBots.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <Bot className="mb-3 h-10 w-10 text-slate-600" />
            <h2 className="text-base font-semibold text-white">لا توجد بوتات مطابقة</h2>
            <p className="mt-1 max-w-sm text-sm text-slate-400">
              ابدأ بإنشاء أول بوت يدوياً أو استخدم «مصمم البوتات» داخل دردشة Md cyber.
            </p>
            <button
              type="button"
              onClick={openCreate}
              className="mt-5 inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500 whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4" />
              إنشاء أول بوت
            </button>
          </div>
        ) : (
          <table className="w-full min-w-[720px] text-right text-sm">
            <thead className="border-b border-slate-800 text-xs text-slate-400">
              <tr>
                <th className="px-5 py-3 font-medium">اسم البوت</th>
                <th className="px-4 py-3 font-medium">المنصة</th>
                <th className="px-4 py-3 font-medium">النموذج</th>
                <th className="px-4 py-3 font-medium">الحالة</th>
                <th className="px-5 py-3 font-medium text-left">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {filteredBots.map((bot) => (
                <tr key={bot.id} className="transition-colors hover:bg-slate-800/30">
                  <td className="px-5 py-3.5">
                    <div className="font-medium text-white">{bot.name}</div>
                    {bot.description && (
                      <div className="mt-0.5 max-w-xs truncate text-xs text-slate-400">
                        {bot.description}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3.5 text-slate-300">{PLATFORM_LABELS[bot.platform]}</td>
                  <td className="px-4 py-3.5 font-mono text-xs text-slate-300">
                    {bot.modelType === 'ollama'
                      ? `ollama:${bot.ollamaModel || 'llama3.2'}`
                      : bot.modelType}
                  </td>
                  <td className="px-4 py-3.5">
                    <span
                      className={`text-xs font-medium ${
                        bot.status === 'ready'
                          ? 'text-emerald-400'
                          : bot.status === 'paused'
                            ? 'text-amber-400'
                            : 'text-slate-400'
                      }`}
                    >
                      {STATUS_LABELS[bot.status]}
                    </span>
                  </td>
                  <td className="px-5 py-3.5">
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => onTestBot(bot)}
                        title="اختبار في الدردشة"
                        className="rounded-md p-2 text-slate-400 transition-colors hover:bg-slate-800 hover:text-blue-400"
                      >
                        <MessageSquare className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onExportBot(bot)}
                        title="تصدير ملفات السيرفر 24/7"
                        className="rounded-md p-2 text-slate-400 transition-colors hover:bg-slate-800 hover:text-emerald-400"
                      >
                        <Server className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleToggleStatus(bot)}
                        title={bot.status === 'paused' ? 'تفعيل الجاهزية' : 'إيقاف مؤقت'}
                        className="rounded-md p-2 text-slate-400 transition-colors hover:bg-slate-800 hover:text-amber-400"
                      >
                        {bot.status === 'paused' ? (
                          <Play className="h-4 w-4" />
                        ) : (
                          <Pause className="h-4 w-4" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEdit(bot)}
                        title="تعديل"
                        className="rounded-md p-2 text-slate-400 transition-colors hover:bg-slate-800 hover:text-white"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(bot)}
                        title="حذف"
                        className="rounded-md p-2 text-slate-400 transition-colors hover:bg-slate-800 hover:text-red-400"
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

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div
          dir="rtl"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={(e) => void handleSave(e)}
            className="w-full max-w-xl overflow-hidden rounded-xl border border-slate-700 bg-[#111827]"
          >
            <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
              <h2 className="text-base font-semibold text-white">
                {editingBot ? 'تعديل البوت' : 'إنشاء بوت جديد'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="max-h-[70vh] space-y-4 overflow-y-auto px-6 py-5 text-sm">
              {formError && (
                <div className="rounded-lg border border-red-500/40 bg-red-950/40 px-3 py-2 text-xs text-red-200">
                  {formError}
                </div>
              )}

              <div>
                <label className="mb-1.5 block text-xs text-slate-300">اسم البوت</label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="مثال: بوت الدعم الفني"
                  className="w-full rounded-lg border border-slate-700 bg-[#0B1220] px-3 py-2 text-slate-100 focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs text-slate-300">وصف مختصر</label>
                <input
                  type="text"
                  maxLength={400}
                  value={form.description}
                  onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                  placeholder="وظيفة البوت والهدف منه"
                  className="w-full rounded-lg border border-slate-700 bg-[#0B1220] px-3 py-2 text-slate-100 focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1.5 block text-xs text-slate-300">المنصة</label>
                  <select
                    value={form.platform}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, platform: e.target.value as BotPlatform }))
                    }
                    className="w-full rounded-lg border border-slate-700 bg-[#0B1220] px-3 py-2 text-slate-100 focus:border-blue-500 focus:outline-none"
                  >
                    <option value="telegram">تيليجرام</option>
                    <option value="discord">ديسكورد</option>
                    <option value="webhook">Webhook</option>
                    <option value="web">ويب</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs text-slate-300">النموذج</label>
                  <select
                    value={form.modelType}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, modelType: e.target.value as ModelType }))
                    }
                    className="w-full rounded-lg border border-slate-700 bg-[#0B1220] px-3 py-2 text-slate-100 focus:border-blue-500 focus:outline-none"
                  >
                    <option value="md-cyber">Md cyber</option>
                    <option value="gemini-helium">Gemini Helium</option>
                    <option value="gemini-3.5-flash-lite">Gemini Flash Lite</option>
                    <option value="ollama">Ollama</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs text-slate-300">الحالة</label>
                  <select
                    value={form.status}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, status: e.target.value as BotStatus }))
                    }
                    className="w-full rounded-lg border border-slate-700 bg-[#0B1220] px-3 py-2 text-slate-100 focus:border-blue-500 focus:outline-none"
                  >
                    <option value="ready">جاهز للنشر</option>
                    <option value="draft">مسودة</option>
                    <option value="paused">متوقف</option>
                  </select>
                </div>
              </div>

              {form.modelType === 'ollama' && (
                <div>
                  <label className="mb-1.5 block text-xs text-slate-300">
                    اسم نموذج Ollama
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    maxLength={100}
                    value={form.ollamaModel}
                    onChange={(e) => setForm((f) => ({ ...f, ollamaModel: e.target.value }))}
                    placeholder="llama3.2"
                    className="w-full rounded-lg border border-slate-700 bg-[#0B1220] px-3 py-2 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
                  />
                </div>
              )}

              <div>
                <label className="mb-1.5 block text-xs text-slate-300">
                  رابط الخادم / Webhook (اختياري)
                </label>
                <input
                  type="url"
                  dir="ltr"
                  maxLength={300}
                  value={form.webhookUrl}
                  onChange={(e) => setForm((f) => ({ ...f, webhookUrl: e.target.value }))}
                  placeholder="https://bot.yourdomain.com/webhook"
                  className="w-full rounded-lg border border-slate-700 bg-[#0B1220] px-3 py-2 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs text-slate-300">
                  تعليمات النظام للبوت (تبقى ضوابط السلامة نشطة دائماً)
                </label>
                <textarea
                  rows={4}
                  maxLength={4000}
                  value={form.systemPrompt}
                  onChange={(e) => setForm((f) => ({ ...f, systemPrompt: e.target.value }))}
                  className="w-full rounded-lg border border-slate-700 bg-[#0B1220] px-3 py-2 text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-slate-800 px-6 py-4">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-300 hover:bg-slate-800"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-blue-600 px-5 py-2 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-60"
              >
                {saving ? 'جاري الحفظ...' : editingBot ? 'حفظ التعديلات' : 'إنشاء البوت'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
