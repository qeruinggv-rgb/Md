import { useState } from 'react';
import { Server, ShieldCheck } from 'lucide-react';

interface LoginScreenProps {
  onSignIn: () => Promise<void>;
  loading: boolean;
  error: string | null;
}

const LOGIN_IMAGE_PATH = '/src/assets/images/login_server_architecture_1798041143847.jpg';

export function LoginScreen({ onSignIn, loading, error }: LoginScreenProps) {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <div dir="rtl" className="min-h-screen bg-[#090E17] text-slate-100">
      <div className="mx-auto grid min-h-screen max-w-[1440px] grid-cols-1 lg:grid-cols-12 items-stretch">
        {/* Right (RTL Leading) Sign-in Column */}
        <div className="flex flex-col justify-between px-8 py-10 sm:px-12 lg:col-span-6 lg:px-16 lg:py-14">
          <div className="flex items-center justify-between">
            <span className="text-xl font-bold tracking-tight text-white whitespace-nowrap shrink-0">
              Md cyber Studio
            </span>
            <span className="font-mono text-xs text-slate-400 tabular-nums">
              ID: 7417739866
            </span>
          </div>

          <div className="my-12 max-w-lg">
            <p className="mb-3 text-xs font-medium text-blue-400">
              منصة إدارة البوتات وواجهات الذكاء الاصطناعي
            </p>
            <h1 className="text-3xl font-bold leading-tight text-white sm:text-4xl [text-wrap:balance]">
              مساحة عمل موحّدة لنموذج Md cyber وهندسة البوتات
            </h1>
            <p className="mt-5 text-[15px] leading-7 text-slate-300">
              سجّل الدخول بحساب جوجل للوصول إلى دردشة Md cyber المدعومة بضوابط السلامة القياسية،
              تصميم البوتات وتصدير ملفات التشغيل الدائم 24/7 لخادمك الحقيقي، لوحة تحكم المطور،
              ومركز API لنماذج Gemini وOllama.
            </p>

            <div className="mt-8 space-y-4 border-y border-slate-800 py-5 text-sm text-slate-300">
              <div className="flex items-center justify-between gap-4">
                <span>الدردشة وتصميم البوتات</span>
                <span className="text-xs text-slate-400">Md cyber · تصدير 24/7</span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span>لوحة تحكم المطور</span>
                <span className="font-mono text-xs text-slate-400 tabular-nums">7417739866</span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span>بوابة API المطورين</span>
                <span className="text-xs text-slate-400">Ollama · Gemini · Md cyber</span>
              </div>
            </div>

            {error && (
              <div className="mt-5 rounded-lg border border-red-500/40 bg-red-950/40 px-4 py-3 text-sm text-red-200">
                {error}
              </div>
            )}

            <button
              type="button"
              onClick={onSignIn}
              disabled={loading}
              className="mt-7 inline-flex w-full items-center justify-center gap-3 rounded-lg bg-white px-5 py-3 text-sm font-semibold text-slate-900 transition-colors hover:bg-slate-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
            >
              <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.09.73-2.49 1.16-4.22 1.16-3.24 0-5.99-2.19-6.97-5.13H1.01v3.14C3.05 21.21 7.24 24 12 24Z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.03 14.02c-.25-.73-.39-1.51-.39-2.32 0-.81.14-1.59.39-2.32V6.24H1.01A11.98 11.98 0 0 0 0 11.7c0 1.93.46 3.75 1.01 5.46l4.02-3.14Z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.8 0 3.41.62 4.68 1.83l3.51-3.51C18.07 1.19 15.3 0 12 0 7.24 0 3.05 2.79 1.01 6.84l4.02 3.14c.98-2.94 3.73-5.23 6.97-5.23Z"
                />
              </svg>
              {loading ? 'جاري تسجيل الدخول...' : 'تسجيل الدخول باستخدام جوجل'}
            </button>

            <div className="mt-5 flex items-center gap-2 text-xs text-slate-400">
              <ShieldCheck className="h-4 w-4 shrink-0 text-blue-400" />
              <span>تعمل جميع النماذج وفق ضوابط السلامة القياسية لحماية المستخدمين.</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
            <span>Md cyber Studio</span>
            <span aria-hidden="true">·</span>
            <span>حفظ سحابي آمن عبر Firebase</span>
            <span aria-hidden="true">·</span>
            <span>دعم تصدير الخوادم الدائمة</span>
          </div>
        </div>

        {/* Left Architectural Visual Column */}
        <div className="relative hidden min-h-[420px] overflow-hidden border-r border-slate-800 bg-[#0D1526] lg:col-span-6 lg:block">
          {!imgFailed ? (
            <img
              src={LOGIN_IMAGE_PATH}
              alt="بنية خوادم سحابية حديثة لتشغيل بوتات الذكاء الاصطناعي"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-[#0F1B33] via-[#0B1220] to-[#090E17] p-12 text-center">
              <Server className="mb-4 h-12 w-12 text-blue-400/80" />
              <p className="text-lg font-medium text-slate-200">بنية جاهزة للنشر الدائم 24/7</p>
            </div>
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[#090E17]/90 via-[#090E17]/25 to-transparent" />
          <div className="absolute inset-x-0 bottom-0 p-10">
            <p className="text-xs text-blue-300">جاهزية النشر</p>
            <p className="mt-2 max-w-md text-lg font-medium leading-relaxed text-white">
              أنشئ بوتاتك واختبرها هنا، ثم صدّر حزمة التشغيل الكاملة (Node.js · Docker · Cloud Run)
              لاستضافتها بشكل دائم 24/7 على سيرفرك الحقيقي.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
