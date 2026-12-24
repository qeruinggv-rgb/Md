import { useCallback, useEffect, useState } from 'react';
import {
  Bot,
  Code2,
  LayoutGrid,
  LogOut,
  Menu,
  MessageSquare,
  Smartphone,
  TerminalSquare,
  X,
} from 'lucide-react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
  testConnection,
} from './lib/firebase';
import {
  ADMIN_EMAIL,
  DEVELOPER_REFERENCE_ID,
  type ActiveTab,
  type ApiConfigRecord,
  type BotRecord,
  type UserProfile,
} from './types/app';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LoginScreen } from './components/LoginScreen';
import { OverviewView } from './components/OverviewView';
import { ChatView } from './components/ChatView';
import { BotsView } from './components/BotsView';
import { DeveloperPanelView } from './components/DeveloperPanelView';
import { ApiHubView } from './components/ApiHubView';
import { AppsAndHostingView } from './components/AppsAndHostingView';
import { ExportBotModal } from './components/ExportBotModal';

const NAV_ITEMS: Array<{ id: ActiveTab; label: string; icon: typeof LayoutGrid }> = [
  { id: 'overview', label: 'الرئيسية', icon: LayoutGrid },
  { id: 'chat', label: 'دردشة Md cyber', icon: MessageSquare },
  { id: 'builder', label: 'تطبيقات APK والاستضافة', icon: Smartphone },
  { id: 'bots', label: 'البوتات المنشأة', icon: Bot },
  { id: 'developer', label: 'لوحة المطور', icon: TerminalSquare },
  { id: 'api', label: 'API المطورين', icon: Code2 },
];

const TAB_TITLES: Record<ActiveTab, string> = {
  overview: 'الرئيسية',
  chat: 'دردشة مع نموذج Md cyber',
  builder: 'برمجة تطبيقات APK واستضافة البوتات',
  bots: 'البوتات المنشأة',
  developer: `لوحة تحكم المطور · ${DEVELOPER_REFERENCE_ID}`,
  api: 'API المطورين والنماذج',
};

function AppShell() {
  const [authReady, setAuthReady] = useState(false);
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [signInLoading, setSignInLoading] = useState(false);
  const [signInError, setSignInError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [bots, setBots] = useState<BotRecord[]>([]);
  const [botsLoading, setBotsLoading] = useState(false);
  const [apiConfigs, setApiConfigs] = useState<ApiConfigRecord[]>([]);
  const [conversationCount, setConversationCount] = useState(0);

  const [chatTargetBot, setChatTargetBot] = useState<BotRecord | null>(null);
  const [exportTargetBot, setExportTargetBot] = useState<BotRecord | null>(null);

  useEffect(() => {
    void testConnection();
  }, []);

  const syncUserProfile = useCallback(async (user: User): Promise<UserProfile> => {
    const isAdminAccount =
      Boolean(user.emailVerified) && user.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase();
    const userRef = doc(db, 'users', user.uid);
    const path = `users/${user.uid}`;

    try {
      const snap = await getDoc(userRef);
      if (snap.exists()) {
        const existing = snap.data() as UserProfile;
        return existing;
      }

      const fresh: UserProfile = {
        uid: user.uid,
        displayName: (user.displayName || user.email?.split('@')[0] || 'مستخدم').slice(0, 100),
        email: (user.email || '').slice(0, 180),
        photoURL: (user.photoURL || '').slice(0, 500),
        role: isAdminAccount ? 'developer' : 'user',
        developerId: isAdminAccount ? DEVELOPER_REFERENCE_ID : '',
      };

      await setDoc(userRef, {
        ...fresh,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return fresh;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  }, []);

  const loadWorkspaceData = useCallback(async (uid: string) => {
    setBotsLoading(true);
    try {
      const [botsSnap, configsSnap, convCountSnap] = await Promise.all([
        getDocs(query(collection(db, 'bots'), where('ownerId', '==', uid), limit(50))),
        getDocs(query(collection(db, 'apiConfigs'), where('ownerId', '==', uid), limit(50))),
        getCountFromServer(query(collection(db, 'conversations'), where('ownerId', '==', uid))),
      ]);
      const botRows = botsSnap.docs
        .map((d) => d.data() as BotRecord)
        .sort((a, b) => (b.updatedAt?.toMillis() ?? 0) - (a.updatedAt?.toMillis() ?? 0));
      setBots(botRows);
      setApiConfigs(configsSnap.docs.map((d) => d.data() as ApiConfigRecord));
      setConversationCount(convCountSnap.data().count);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'bots');
    } finally {
      setBotsLoading(false);
    }
  }, []);

  const refreshConversationCount = useCallback(async () => {
    if (!authUser) return;
    try {
      const snap = await getCountFromServer(
        query(collection(db, 'conversations'), where('ownerId', '==', authUser.uid))
      );
      setConversationCount(snap.data().count);
    } catch {
      // Non-blocking counter refresh
    }
  }, [authUser]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setAuthUser(user);
      if (user) {
        try {
          const userProf = await syncUserProfile(user);
          setProfile(userProf);
          await loadWorkspaceData(user.uid);
        } catch (err) {
          setSignInError(err instanceof Error ? err.message : 'تعذّر تحميل بيانات الحساب.');
        }
      } else {
        setProfile(null);
        setBots([]);
        setApiConfigs([]);
        setConversationCount(0);
      }
      setAuthReady(true);
    });
    return unsubscribe;
  }, [loadWorkspaceData, syncUserProfile]);

  const handleSignIn = async () => {
    setSignInLoading(true);
    setSignInError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setSignInError(
        err instanceof Error && err.message.includes('popup-closed')
          ? 'تم إغلاق نافذة تسجيل الدخول قبل إتمام العملية.'
          : 'تعذّر تسجيل الدخول عبر جوجل. يرجى المحاولة مرة أخرى.'
      );
    } finally {
      setSignInLoading(false);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    setActiveTab('overview');
    setChatTargetBot(null);
  };

  const isAdmin =
    Boolean(authUser?.emailVerified) &&
    authUser?.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase();

  if (!authReady) {
    return (
      <div
        dir="rtl"
        className="flex min-h-screen items-center justify-center bg-[#090E17] text-sm text-slate-400"
      >
        جاري التحقق من الجلسة...
      </div>
    );
  }

  if (!authUser || !profile) {
    return (
      <LoginScreen
        onSignIn={handleSignIn}
        loading={signInLoading}
        error={signInError}
      />
    );
  }

  const navigateTo = (tab: ActiveTab) => {
    setActiveTab(tab);
    setMobileMenuOpen(false);
  };

  return (
    <div dir="rtl" className="flex min-h-screen bg-[#090E17] text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col border-l border-slate-800 bg-[#0D1320] lg:flex">
        <div className="flex h-16 items-center border-b border-slate-800 px-6">
          <span className="text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0">
            Md cyber Studio
          </span>
        </div>

        <nav className="flex-1 space-y-1 p-3">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateTo(item.id)}
                className={`flex w-full items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-blue-600/15 text-blue-300'
                    : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-100'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-800 p-4">
          <div className="flex items-center gap-3">
            {profile.photoURL ? (
              <img
                src={profile.photoURL}
                alt={profile.displayName}
                referrerPolicy="no-referrer"
                className="h-9 w-9 rounded-full object-cover border border-slate-700"
              />
            ) : (
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-800 text-xs font-semibold text-slate-200">
                {profile.displayName.slice(0, 1)}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-medium text-white">
                {profile.displayName}
              </div>
              <div className="truncate font-mono text-[11px] text-slate-400">
                {isAdmin ? `DEV ${DEVELOPER_REFERENCE_ID}` : profile.email}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg border border-slate-800 px-3 py-2 text-xs text-slate-300 transition-colors hover:bg-slate-800 hover:text-white"
          >
            <LogOut className="h-3.5 w-3.5" />
            تسجيل الخروج
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/60"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 flex w-64 flex-col border-l border-slate-800 bg-[#0D1320]">
            <div className="flex h-16 items-center justify-between border-b border-slate-800 px-5">
              <span className="text-base font-bold text-white whitespace-nowrap shrink-0">
                Md cyber Studio
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 p-3">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigateTo(item.id)}
                    className={`flex w-full items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-blue-600/15 text-blue-300'
                        : 'text-slate-400 hover:bg-slate-800/60 hover:text-white'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    {item.label}
                  </button>
                );
              })}
            </nav>
            <div className="border-t border-slate-800 p-4">
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-800 px-3 py-2 text-xs text-slate-300 hover:bg-slate-800"
              >
                <LogOut className="h-3.5 w-3.5" />
                تسجيل الخروج
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 shrink-0 items-center justify-between gap-4 border-b border-slate-800 bg-[#090E17]/95 px-5 lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="فتح القائمة"
              className="rounded-lg p-2 text-slate-400 hover:bg-slate-800 hover:text-white lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <span className="truncate text-sm font-medium text-slate-200">
              {TAB_TITLES[activeTab]}
            </span>
          </div>

          <button
            type="button"
            onClick={() => navigateTo('chat')}
            className="rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-500 whitespace-nowrap shrink-0"
          >
            فتح الدردشة
          </button>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 p-5 lg:p-8">
          {activeTab === 'overview' && (
            <OverviewView
              profile={profile}
              bots={bots}
              conversationCount={conversationCount}
              apiConfigCount={apiConfigs.length}
              onNavigate={navigateTo}
            />
          )}

          {activeTab === 'chat' && (
            <ChatView
              userId={authUser.uid}
              bots={bots}
              initialBot={chatTargetBot}
              onBotCreated={(newBot) => {
                setBots((prev) => [newBot, ...prev]);
              }}
              onExportBot={(bot) => setExportTargetBot(bot)}
              onConversationsChange={() => void refreshConversationCount()}
            />
          )}

          {activeTab === 'builder' && (
            <AppsAndHostingView isAdmin={isAdmin} />
          )}

          {activeTab === 'bots' && (
            <BotsView
              userId={authUser.uid}
              bots={bots}
              loading={botsLoading}
              onBotsUpdated={() => void loadWorkspaceData(authUser.uid)}
              onTestBot={(bot) => {
                setChatTargetBot(bot);
                setActiveTab('chat');
              }}
              onExportBot={(bot) => setExportTargetBot(bot)}
            />
          )}

          {activeTab === 'developer' && (
            <DeveloperPanelView
              profile={profile}
              isAdmin={isAdmin}
              bots={bots}
              apiConfigCount={apiConfigs.length}
              conversationCount={conversationCount}
              onBotsUpdated={() => void loadWorkspaceData(authUser.uid)}
              onExportBot={(bot) => setExportTargetBot(bot)}
            />
          )}

          {activeTab === 'api' && (
            <ApiHubView
              userId={authUser.uid}
              configs={apiConfigs}
              onConfigsUpdated={() => void loadWorkspaceData(authUser.uid)}
            />
          )}
        </main>
      </div>

      {exportTargetBot && (
        <ExportBotModal
          bot={exportTargetBot}
          onClose={() => setExportTargetBot(null)}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppShell />
    </ErrorBoundary>
  );
}
