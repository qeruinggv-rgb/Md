import { ArrowLeft, Bot, Code2, ShieldCheck, TerminalSquare } from 'lucide-react';
import {
  DEVELOPER_REFERENCE_ID,
  type ActiveTab,
  type BotRecord,
  type UserProfile,
} from '../types/app';

interface OverviewViewProps {
  profile: UserProfile;
  bots: BotRecord[];
  conversationCount: number;
  apiConfigCount: number;
  onNavigate: (tab: ActiveTab) => void;
}

export function OverviewView({
  profile,
  bots,
  conversationCount,
  apiConfigCount,
  onNavigate,
}: OverviewViewProps) {
  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold text-white sm:text-3xl [text-wrap:balance]">
          مرحباً {profile.displayName.split(' ')[0]}
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-400">
          اختر أحد الخيارات الرئيسية أدناه للدردشة مع نموذج Md cyber وإنشاء البوتات، أو إدارة لوحة المطور، أو اختبار واجهات API لنماذج Ollama وGemini.
        </p>
      </div>

      {/* The 3 Core Requested Options */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <button
          type="button"
          onClick={() => onNavigate('chat')}
          className="group flex flex-col justify-between rounded-xl border border-slate-800 bg-[#111827] p-6 text-right transition-colors hover:border-blue-500/60"
        >
          <div>
            <div className="flex items-center justify-between text-slate-400">
              <span className="text-xs font-medium text-blue-400">الخيار الأول</span>
              <Bot className="h-5 w-5 text-blue-400" />
            </div>
            <h2 className="mt-4 text-lg font-semibold text-white">
              دردشة مع نموذج Md cyber
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-400">
              محادثة مباشرة وتصميم بوتات جاهزة للتصدير والاستضافة الدائمة 24/7 على سيرفر حقيقي (Docker · Node.js · Cloud Run).
            </p>
          </div>
          <div className="mt-6 flex items-center justify-between border-t border-slate-800 pt-4 text-xs text-slate-300 group-hover:text-blue-300">
            <span className="tabular-nums">{conversationCount} محادثة · {bots.length} بوت</span>
            <ArrowLeft className="h-4 w-4 transition-transform group-hover:-translate-x-1" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('developer')}
          className="group flex flex-col justify-between rounded-xl border border-slate-800 bg-[#111827] p-6 text-right transition-colors hover:border-blue-500/60"
        >
          <div>
            <div className="flex items-center justify-between text-slate-400">
              <span className="text-xs font-medium text-blue-400">الخيار الثاني</span>
              <TerminalSquare className="h-5 w-5 text-blue-400" />
            </div>
            <h2 className="mt-4 text-lg font-semibold text-white">
              لوحة تحكم المطور
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-400">
              مركز الإدارة والتحكم المرجعي للمطور، مراجعة حالة البوتات وضوابط السلامة، والتصدير السريع للخوادم.
            </p>
          </div>
          <div className="mt-6 flex items-center justify-between border-t border-slate-800 pt-4 text-xs text-slate-300 group-hover:text-blue-300">
            <span className="font-mono tabular-nums">ID: {DEVELOPER_REFERENCE_ID}</span>
            <ArrowLeft className="h-4 w-4 transition-transform group-hover:-translate-x-1" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('api')}
          className="group flex flex-col justify-between rounded-xl border border-slate-800 bg-[#111827] p-6 text-right transition-colors hover:border-blue-500/60"
        >
          <div>
            <div className="flex items-center justify-between text-slate-400">
              <span className="text-xs font-medium text-blue-400">الخيار الثالث</span>
              <Code2 className="h-5 w-5 text-blue-400" />
            </div>
            <h2 className="mt-4 text-lg font-semibold text-white">
              API المطورين والنماذج
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-400">
              أمثلة برمجية ومختبر اختبار حي لنماذج Ollama وGemini وMd cyber مع حفظ إعدادات الاتصال الخاصة بك.
            </p>
          </div>
          <div className="mt-6 flex items-center justify-between border-t border-slate-800 pt-4 text-xs text-slate-300 group-hover:text-blue-300">
            <span className="tabular-nums">{apiConfigCount} إعداد محفوظ</span>
            <ArrowLeft className="h-4 w-4 transition-transform group-hover:-translate-x-1" />
          </div>
        </button>
      </div>

      {/* Honest Architecture & Safety Summary */}
      <div className="flex flex-col gap-4 rounded-xl border border-slate-800 bg-[#111827] p-6 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
          <div>
            <h3 className="text-sm font-semibold text-white">ملاحظة الأمان والاستضافة</h3>
            <p className="mt-1 max-w-3xl text-xs leading-relaxed text-slate-400">
              تعمل جميع النماذج داخل المنصة وفق ضوابط السلامة القياسية (لا توجد أوضاع غير مقيدة). أما استضافة البوتات بشكل دائم 24/7 فتتم عبر تصدير حزمة الكود وملف Dockerfile الجاهزين من قسم البوتات ونشرها على خادم VPS أو Docker أو Cloud Run.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('builder')}
            className="w-fit rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-500 whitespace-nowrap shrink-0"
          >
            تطبيقات APK والاستضافة
          </button>
          <button
            type="button"
            onClick={() => onNavigate('bots')}
            className="w-fit rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            استعراض البوتات
          </button>
        </div>
      </div>
    </div>
  );
}
