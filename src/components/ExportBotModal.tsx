import { useMemo, useState } from 'react';
import { Check, Copy, Download, Server, X } from 'lucide-react';
import type { BotRecord } from '../types/app';
import { downloadTextFile, generateBotExportFiles } from '../lib/exportTemplates';

interface ExportBotModalProps {
  bot: BotRecord;
  onClose: () => void;
}

export function ExportBotModal({ bot, onClose }: ExportBotModalProps) {
  const files = useMemo(() => generateBotExportFiles(bot), [bot]);
  const [selectedName, setSelectedName] = useState(files[0].filename);
  const [copied, setCopied] = useState(false);

  const activeFile = files.find((f) => f.filename === selectedName) ?? files[0];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeFile.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-bot-title"
    >
      <div className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-700 bg-[#111827]">
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          <div className="flex items-center gap-3 min-w-0">
            <Server className="h-5 w-5 shrink-0 text-blue-400" />
            <div className="min-w-0">
              <h2 id="export-bot-title" className="truncate text-base font-semibold text-white">
                تصدير حزمة الاستضافة الدائمة 24/7 — {bot.name}
              </h2>
              <p className="text-xs text-slate-400">
                انشر هذه الملفات على VPS أو Docker أو Cloud Run لتشغيل البوت بشكل دائم خارج المتصفح.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="rounded-lg p-2 text-slate-400 transition-colors hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-800 bg-[#0B1220] px-4 py-2.5">
          {files.map((file) => (
            <button
              key={file.filename}
              type="button"
              onClick={() => {
                setSelectedName(file.filename);
                setCopied(false);
              }}
              className={`rounded-md px-3 py-1.5 font-mono text-xs transition-colors whitespace-nowrap shrink-0 ${
                file.filename === activeFile.filename
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              {file.filename}
            </button>
          ))}
        </div>

        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-2.5 text-xs text-slate-400">
          <span className="font-mono">{activeFile.filename}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'تم النسخ' : 'نسخ الكود'}
            </button>
            <button
              type="button"
              onClick={() => downloadTextFile(activeFile.filename, activeFile.content)}
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-500 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              تنزيل الملف
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto bg-[#090E17] p-5" dir="ltr">
          <pre className="text-[13px] leading-relaxed text-slate-200 font-mono">
            <code>{activeFile.content}</code>
          </pre>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 px-6 py-3.5 text-xs text-slate-400">
          <span>
            ملاحظة: ضع مفاتيح API والتوكنات في ملف <code className="text-slate-200">.env</code> على الخادم ولا تشاركها علنياً.
          </span>
          <button
            type="button"
            onClick={() => {
              files.forEach((f) => downloadTextFile(f.filename, f.content));
            }}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            تنزيل جميع الملفات
          </button>
        </div>
      </div>
    </div>
  );
}
