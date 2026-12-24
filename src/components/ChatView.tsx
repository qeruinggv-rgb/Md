import { useEffect, useRef, useState } from 'react';
import {
  Bot,
  Loader2,
  MessageSquarePlus,
  Send,
  Server,
  Trash2,
  Wrench,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  createSafeId,
  db,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import type {
  BotRecord,
  ConversationRecord,
  GeneratedBotBlueprint,
  MessageRecord,
  ModelType,
} from '../types/app';
import { SafeMarkdown } from './SafeMarkdown';

interface ChatViewProps {
  userId: string;
  bots: BotRecord[];
  initialBot?: BotRecord | null;
  onBotCreated: (bot: BotRecord) => void;
  onExportBot: (bot: BotRecord) => void;
  onConversationsChange: () => void;
}

const MODEL_OPTIONS: Array<{ id: ModelType; label: string; hint: string }> = [
  { id: 'md-cyber', label: 'Md cyber', hint: 'مساعد عربي للبوتات والأمن الدفاعي' },
  { id: 'gemini-helium', label: 'Gemini Helium', hint: 'نموذج Gemini السريع والمتوازن' },
  { id: 'gemini-3.5-flash-lite', label: 'Gemini Flash Lite', hint: 'استجابة خفيفة وسريعة' },
  { id: 'ollama', label: 'Ollama', hint: 'خادم Ollama خارجي خاص بك' },
];

interface LocalMessage extends Omit<MessageRecord, 'createdAt'> {
  blueprint?: GeneratedBotBlueprint;
  savedBotId?: string;
}

export function ChatView({
  userId,
  bots,
  initialBot,
  onBotCreated,
  onExportBot,
  onConversationsChange,
}: ChatViewProps) {
  const [conversations, setConversations] = useState<ConversationRecord[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<LocalMessage[]>([]);
  const [loadingConvs, setLoadingConvs] = useState(true);
  const [loadingMsgs, setLoadingMsgs] = useState(false);

  const [selectedModel, setSelectedModel] = useState<ModelType>(
    initialBot?.modelType ?? 'md-cyber'
  );
  const [activeBotId, setActiveBotId] = useState<string>(initialBot?.id ?? '');
  const [composerMode, setComposerMode] = useState<'chat' | 'blueprint'>('chat');
  const [ollamaUrl, setOllamaUrl] = useState('');
  const [ollamaModel, setOllamaModel] = useState(initialBot?.ollamaModel || 'llama3.2');

  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savingBlueprintIdx, setSavingBlueprintIdx] = useState<string | null>(null);

  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (initialBot) {
      setActiveBotId(initialBot.id);
      setSelectedModel(initialBot.modelType);
      if (initialBot.ollamaModel) setOllamaModel(initialBot.ollamaModel);
      if (initialBot.webhookUrl && initialBot.modelType === 'ollama') {
        setOllamaUrl(initialBot.webhookUrl);
      }
      setActiveConvId(null);
      setMessages([]);
    }
  }, [initialBot]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  useEffect(() => {
    let active = true;
    async function fetchConversations() {
      setLoadingConvs(true);
      const path = 'conversations';
      try {
        const q = query(
          collection(db, path),
          where('ownerId', '==', userId),
          orderBy('updatedAt', 'desc'),
          limit(30)
        );
        const snap = await getDocs(q);
        if (!active) return;
        const rows = snap.docs.map((d) => d.data() as ConversationRecord);
        setConversations(rows);
      } catch (err) {
        // Fallback query without orderBy in case composite index is still building
        try {
          const fallbackQ = query(
            collection(db, path),
            where('ownerId', '==', userId),
            limit(30)
          );
          const snap = await getDocs(fallbackQ);
          if (!active) return;
          const rows = snap.docs
            .map((d) => d.data() as ConversationRecord)
            .sort((a, b) => (b.updatedAt?.toMillis() ?? 0) - (a.updatedAt?.toMillis() ?? 0));
          setConversations(rows);
        } catch (fallbackErr) {
          if (active) {
            handleFirestoreError(fallbackErr, OperationType.LIST, path);
          }
        }
      } finally {
        if (active) setLoadingConvs(false);
      }
    }
    void fetchConversations();
    return () => {
      active = false;
    };
  }, [userId]);

  const loadMessages = async (convId: string) => {
    setLoadingMsgs(true);
    setError(null);
    const path = `conversations/${convId}/messages`;
    try {
      const q = query(collection(db, path), orderBy('createdAt', 'asc'), limit(100));
      const snap = await getDocs(q);
      setMessages(snap.docs.map((d) => d.data() as LocalMessage));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, path);
    } finally {
      setLoadingMsgs(false);
    }
  };

  const handleSelectConversation = (conv: ConversationRecord) => {
    setActiveConvId(conv.id);
    setSelectedModel(conv.model);
    setActiveBotId(conv.botId || '');
    void loadMessages(conv.id);
  };

  const handleNewChat = () => {
    setActiveConvId(null);
    setMessages([]);
    setError(null);
  };

  const handleDeleteConversation = async (convId: string) => {
    const path = `conversations/${convId}`;
    try {
      await deleteDoc(doc(db, 'conversations', convId));
      setConversations((prev) => prev.filter((c) => c.id !== convId));
      if (activeConvId === convId) {
        setActiveConvId(null);
        setMessages([]);
      }
      onConversationsChange();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  };

  const ensureConversation = async (firstTitle: string): Promise<string> => {
    if (activeConvId) return activeConvId;
    const convId = createSafeId('conv');
    const safeTitle = firstTitle.trim().slice(0, 60) || 'محادثة جديدة';
    const path = `conversations/${convId}`;
    try {
      await setDoc(doc(db, 'conversations', convId), {
        id: convId,
        ownerId: userId,
        title: safeTitle,
        model: selectedModel,
        botId: activeBotId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      const newConv: ConversationRecord = {
        id: convId,
        ownerId: userId,
        title: safeTitle,
        model: selectedModel,
        botId: activeBotId,
      };
      setConversations((prev) => [newConv, ...prev]);
      setActiveConvId(convId);
      onConversationsChange();
      return convId;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
  };

  const persistMessage = async (
    convId: string,
    role: 'user' | 'assistant',
    content: string,
    modelLabel: string
  ): Promise<LocalMessage> => {
    const msgId = createSafeId('msg');
    const safeContent = content.trim().slice(0, 20000);
    const path = `conversations/${convId}/messages/${msgId}`;
    try {
      await setDoc(doc(db, 'conversations', convId, 'messages', msgId), {
        id: msgId,
        ownerId: userId,
        conversationId: convId,
        role,
        content: safeContent,
        model: modelLabel.slice(0, 80),
        createdAt: serverTimestamp(),
      });
      return {
        id: msgId,
        ownerId: userId,
        conversationId: convId,
        role,
        content: safeContent,
        model: modelLabel.slice(0, 80),
      };
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
  };

  const handleSaveBlueprint = async (msgId: string, bp: GeneratedBotBlueprint) => {
    setSavingBlueprintIdx(msgId);
    const botId = createSafeId('bot');
    const path = `bots/${botId}`;
    try {
      await setDoc(doc(db, 'bots', botId), {
        id: botId,
        ownerId: userId,
        name: bp.name.slice(0, 80),
        description: bp.description.slice(0, 400),
        modelType: bp.modelType,
        systemPrompt: bp.systemPrompt.slice(0, 4000),
        platform: bp.platform,
        status: 'ready',
        webhookUrl: '',
        ollamaModel: bp.modelType === 'ollama' ? 'llama3.2' : '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      const created: BotRecord = {
        id: botId,
        ownerId: userId,
        name: bp.name.slice(0, 80),
        description: bp.description.slice(0, 400),
        modelType: bp.modelType,
        systemPrompt: bp.systemPrompt.slice(0, 4000),
        platform: bp.platform,
        status: 'ready',
        webhookUrl: '',
        ollamaModel: bp.modelType === 'ollama' ? 'llama3.2' : '',
      };
      onBotCreated(created);
      setMessages((prev) =>
        prev.map((m) => (m.id === msgId ? { ...m, savedBotId: botId } : m))
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    } finally {
      setSavingBlueprintIdx(null);
    }
  };

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || sending) return;

    setError(null);
    setSending(true);
    setInput('');

    const activeBot = bots.find((b) => b.id === activeBotId);

    try {
      const convId = await ensureConversation(trimmed);
      const userMsg = await persistMessage(convId, 'user', trimmed, selectedModel);
      const updatedHistory = [...messages, userMsg];
      setMessages(updatedHistory);

      if (composerMode === 'blueprint') {
        const res = await fetch('/api/bot-blueprint', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            prompt: trimmed,
            platform: activeBot?.platform ?? 'telegram',
            modelType: selectedModel,
          }),
        });
        const data = (await res.json()) as {
          blueprint?: GeneratedBotBlueprint;
          error?: string;
        };
        if (!res.ok || !data.blueprint) {
          throw new Error(data.error || 'تعذّر إنشاء مخطط البوت.');
        }

        const bp = data.blueprint;
        const formattedText = [
          `تم تصميم مخطط البوت **${bp.name}** (${bp.platform}) بنجاح.`,
          bp.description,
          bp.commands?.length ? `الأوامر المقترحة: ${bp.commands.join(' · ')}` : '',
          `ملاحظة الاستضافة 24/7: ${bp.hostingNotes}`,
        ]
          .filter(Boolean)
          .join('\n\n');

        const savedAssistant = await persistMessage(
          convId,
          'assistant',
          formattedText,
          'md-cyber-architect'
        );
        setMessages((prev) => [...prev, { ...savedAssistant, blueprint: bp }]);
      } else {
        const payload = {
          model: selectedModel,
          systemPrompt: activeBot?.systemPrompt ?? '',
          ollamaUrl: selectedModel === 'ollama' ? ollamaUrl : undefined,
          ollamaModel: selectedModel === 'ollama' ? ollamaModel : undefined,
          stream: selectedModel !== 'ollama',
          messages: updatedHistory.slice(-16).map((m) => ({
            role: m.role,
            content: m.content,
          })),
        };

        if (selectedModel === 'ollama') {
          const res = await fetch('/api/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });
          const data = (await res.json()) as { output?: string; error?: string };
          if (!res.ok) throw new Error(data.error || 'تعذّر الاتصال بخادم Ollama.');
          const reply = data.output || 'لا توجد استجابة من النموذج.';
          const savedAssistant = await persistMessage(
            convId,
            'assistant',
            reply,
            `ollama:${ollamaModel}`
          );
          setMessages((prev) => [...prev, savedAssistant]);
        } else {
          const tempId = createSafeId('stream');
          setMessages((prev) => [
            ...prev,
            {
              id: tempId,
              ownerId: userId,
              conversationId: convId,
              role: 'assistant',
              content: '',
              model: selectedModel,
            },
          ]);

          const res = await fetch('/api/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });

          if (!res.ok || !res.body) {
            const errBody = (await res.json().catch(() => ({}))) as { error?: string };
            setMessages((prev) => prev.filter((m) => m.id !== tempId));
            throw new Error(errBody.error || 'فشل الاتصال بالخادم.');
          }

          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';
          let fullText = '';

          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split('\n\n');
            buffer = lines.pop() ?? '';

            for (const block of lines) {
              const line = block.trim();
              if (!line.startsWith('data: ')) continue;
              const jsonStr = line.slice(6);
              const parsed = JSON.parse(jsonStr) as {
                delta?: string;
                done?: boolean;
                error?: string;
              };
              if (parsed.error) {
                setMessages((prev) => prev.filter((m) => m.id !== tempId));
                throw new Error(parsed.error);
              }
              if (parsed.delta) {
                fullText += parsed.delta;
                setMessages((prev) =>
                  prev.map((m) => (m.id === tempId ? { ...m, content: fullText } : m))
                );
              }
            }
          }

          const finalText = fullText.trim() || 'لم يُعد النموذج أي نص.';
          const savedAssistant = await persistMessage(
            convId,
            'assistant',
            finalText,
            selectedModel
          );
          setMessages((prev) =>
            prev.map((m) => (m.id === tempId ? savedAssistant : m))
          );
        }
      }

      await updateDoc(doc(db, 'conversations', convId), {
        model: selectedModel,
        botId: activeBotId,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    } catch (err) {
      setError(err instanceof Error ? err.message : 'حدث خطأ أثناء إرسال الرسالة.');
    } finally {
      setSending(false);
    }
  };

  const activeBot = bots.find((b) => b.id === activeBotId);

  return (
    <div className="flex h-[calc(100vh-112px)] min-h-[560px] gap-4 overflow-hidden">
      {/* Main Chat Pane */}
      <div className="flex flex-1 flex-col overflow-hidden rounded-xl border border-slate-800 bg-[#111827]">
        {/* Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedModel}
              onChange={(e) => setSelectedModel(e.target.value as ModelType)}
              aria-label="اختيار النموذج"
              className="rounded-lg border border-slate-700 bg-[#0B1220] px-3 py-1.5 text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
            >
              {MODEL_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>

            <select
              value={activeBotId}
              onChange={(e) => setActiveBotId(e.target.value)}
              aria-label="ربط ببوت محفوظ"
              className="rounded-lg border border-slate-700 bg-[#0B1220] px-3 py-1.5 text-sm text-slate-200 focus:border-blue-500 focus:outline-none"
            >
              <option value="">محادثة عامة (بدون بوت محدد)</option>
              {bots.map((bot) => (
                <option key={bot.id} value={bot.id}>
                  بوت: {bot.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1 rounded-lg bg-[#0B1220] p-1">
            <button
              type="button"
              onClick={() => setComposerMode('chat')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                composerMode === 'chat'
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              دردشة
            </button>
            <button
              type="button"
              onClick={() => setComposerMode('blueprint')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                composerMode === 'blueprint'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Wrench className="h-3.5 w-3.5" />
              مصمم البوتات
            </button>
          </div>
        </div>

        {selectedModel === 'ollama' && (
          <div className="flex flex-wrap items-center gap-3 border-b border-slate-800 bg-[#0B1220]/80 px-4 py-2.5 text-xs">
            <label className="flex items-center gap-2 text-slate-300">
              <span>رابط خادم Ollama العام:</span>
              <input
                type="url"
                dir="ltr"
                value={ollamaUrl}
                onChange={(e) => setOllamaUrl(e.target.value)}
                placeholder="https://ollama.yourdomain.com"
                className="w-60 rounded-md border border-slate-700 bg-[#090E17] px-2.5 py-1 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
              />
            </label>
            <label className="flex items-center gap-2 text-slate-300">
              <span>النموذج:</span>
              <input
                type="text"
                dir="ltr"
                value={ollamaModel}
                onChange={(e) => setOllamaModel(e.target.value)}
                placeholder="llama3.2"
                className="w-32 rounded-md border border-slate-700 bg-[#090E17] px-2.5 py-1 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
              />
            </label>
          </div>
        )}

        {/* Messages Feed */}
        <div className="flex-1 overflow-y-auto px-5 py-5">
          {loadingMsgs ? (
            <div className="flex h-full items-center justify-center text-sm text-slate-400">
              <Loader2 className="ml-2 h-4 w-4 animate-spin" />
              جاري تحميل المحادثة...
            </div>
          ) : messages.length === 0 ? (
            <div className="mx-auto flex h-full max-w-xl flex-col items-center justify-center text-center">
              <Bot className="mb-4 h-10 w-10 text-blue-400" />
              <h2 className="text-xl font-semibold text-white">
                {composerMode === 'blueprint'
                  ? 'صمّم بوتك وجهّزه للاستضافة الدائمة 24/7'
                  : activeBot
                    ? `اختبار البوت: ${activeBot.name}`
                    : 'دردشة نموذج Md cyber'}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">
                {composerMode === 'blueprint'
                  ? 'اكتب فكرة البوت (تيليجرام، ديسكورد، أو Webhook) ليولّد لك Md cyber مخططاً كاملاً قابلاً للحفظ والتصدير إلى Docker أو VPS أو Cloud Run.'
                  : 'اسأل عن تطوير البوتات، الأمن السيبراني الدفاعي، إعدادات الخوادم، أو ربط نماذج Gemini وOllama.'}
              </p>
              <div className="mt-6 grid w-full grid-cols-1 gap-2 sm:grid-cols-2">
                {[
                  {
                    text: 'صمم لي بوت تيليجرام لخدمة العملاء والرد التلقائي بالعربية',
                    mode: 'blueprint' as const,
                  },
                  {
                    text: 'اشرح لي خطوات نشر بوت Node.js يعمل 24/7 باستخدام Docker وPM2',
                    mode: 'chat' as const,
                  },
                  {
                    text: 'كيف أؤمّن نقطة Webhook الخاصة ببوت تيليجرام بشكل صحيح؟',
                    mode: 'chat' as const,
                  },
                  {
                    text: 'أنشئ مخطط بوت ديسكورد مساعد للمبرمجين وراجع أكواد TypeScript',
                    mode: 'blueprint' as const,
                  },
                ].map((suggestion) => (
                  <button
                    key={suggestion.text}
                    type="button"
                    onClick={() => {
                      setComposerMode(suggestion.mode);
                      setInput(suggestion.text);
                    }}
                    className="rounded-lg border border-slate-800 bg-[#0B1220] px-3.5 py-2.5 text-right text-xs leading-relaxed text-slate-300 transition-colors hover:border-slate-700 hover:text-white"
                  >
                    {suggestion.text}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="mx-auto max-w-3xl space-y-5">
              {messages.map((msg) => {
                const isUser = msg.role === 'user';
                const savedBot = msg.savedBotId
                  ? bots.find((b) => b.id === msg.savedBotId)
                  : undefined;

                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isUser ? 'items-start' : 'items-end'}`}
                  >
                    <div className="mb-1 flex items-center gap-2 text-xs text-slate-400">
                      <span>{isUser ? 'أنت' : msg.model === 'md-cyber-architect' ? 'مصمم البوتات' : msg.model}</span>
                    </div>
                    <div
                      className={`max-w-[92%] rounded-xl px-4 py-3 ${
                        isUser
                          ? 'border border-blue-500/30 bg-blue-600/15 text-slate-100'
                          : 'w-full border border-slate-800 bg-[#0B1220] text-slate-100'
                      }`}
                    >
                      {isUser ? (
                        <p className="whitespace-pre-wrap text-[15px] leading-7">{msg.content}</p>
                      ) : msg.content ? (
                        <SafeMarkdown content={msg.content} />
                      ) : (
                        <div className="flex items-center gap-2 text-sm text-slate-400">
                          <Loader2 className="h-4 w-4 animate-spin" />
                          <span>جاري التوليد...</span>
                        </div>
                      )}

                      {msg.blueprint && (
                        <div className="mt-4 border-t border-slate-800 pt-4">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                            <span>المنصة: {msg.blueprint.platform}</span>
                            <span>النموذج: {msg.blueprint.modelType}</span>
                          </div>
                          <div className="mt-3 flex flex-wrap gap-2">
                            {!msg.savedBotId ? (
                              <button
                                type="button"
                                disabled={savingBlueprintIdx === msg.id}
                                onClick={() => void handleSaveBlueprint(msg.id, msg.blueprint!)}
                                className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-500 disabled:opacity-60 whitespace-nowrap shrink-0"
                              >
                                <Bot className="h-4 w-4" />
                                {savingBlueprintIdx === msg.id
                                  ? 'جاري الحفظ...'
                                  : 'حفظ البوت في حسابي'}
                              </button>
                            ) : (
                              <>
                                <span className="inline-flex items-center gap-1.5 px-2 py-2 text-xs font-medium text-emerald-400">
                                  تم حفظ البوت بنجاح
                                </span>
                                {savedBot && (
                                  <button
                                    type="button"
                                    onClick={() => onExportBot(savedBot)}
                                    className="inline-flex items-center gap-2 rounded-lg border border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0"
                                  >
                                    <Server className="h-4 w-4" />
                                    تصدير ملفات السيرفر 24/7
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
              <div ref={endRef} />
            </div>
          )}
        </div>

        {/* Error Banner */}
        {error && (
          <div className="border-t border-red-500/30 bg-red-950/40 px-4 py-2.5 text-xs text-red-200">
            {error}
          </div>
        )}

        {/* Composer */}
        <form onSubmit={(e) => void handleSend(e)} className="border-t border-slate-800 p-4">
          <div className="flex items-end gap-2">
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              rows={2}
              placeholder={
                composerMode === 'blueprint'
                  ? 'صف البوت الذي تريد إنشاءه وتصديره للعمل 24/7 على سيرفر حقيقي...'
                  : 'اكتب رسالتك لنموذج Md cyber...'
              }
              className="flex-1 resize-none rounded-lg border border-slate-700 bg-[#0B1220] px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              className="inline-flex h-[42px] items-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-medium text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              {composerMode === 'blueprint' ? 'إنشاء المخطط' : 'إرسال'}
            </button>
          </div>
        </form>
      </div>

      {/* Conversation History Side Column */}
      <aside className="hidden w-64 flex-col overflow-hidden rounded-xl border border-slate-800 bg-[#111827] xl:flex">
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
          <span className="text-sm font-semibold text-white">المحادثات</span>
          <button
            type="button"
            onClick={handleNewChat}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-blue-400 transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <MessageSquarePlus className="h-3.5 w-3.5" />
            جديدة
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {loadingConvs ? (
            <div className="space-y-2 p-2">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-10 animate-pulse rounded-lg bg-slate-800/60" />
              ))}
            </div>
          ) : conversations.length === 0 ? (
            <p className="px-3 py-6 text-center text-xs leading-relaxed text-slate-500">
              لا توجد محادثات محفوظة بعد. ابدأ بكتابة أول رسالة.
            </p>
          ) : (
            conversations.map((conv) => (
              <div
                key={conv.id}
                className={`group flex items-center justify-between rounded-lg px-3 py-2 text-sm transition-colors ${
                  activeConvId === conv.id
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-300 hover:bg-slate-800/50'
                }`}
              >
                <button
                  type="button"
                  onClick={() => handleSelectConversation(conv)}
                  className="min-w-0 flex-1 truncate text-right text-xs"
                >
                  {conv.title}
                </button>
                <button
                  type="button"
                  aria-label="حذف المحادثة"
                  onClick={() => void handleDeleteConversation(conv.id)}
                  className="mr-1 rounded p-1 text-slate-500 opacity-0 transition-opacity hover:bg-slate-700 hover:text-red-400 group-hover:opacity-100"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </aside>
    </div>
  );
}
