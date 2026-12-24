import { Timestamp } from 'firebase/firestore';

export type ModelType = 'md-cyber' | 'gemini-helium' | 'gemini-3.5-flash-lite' | 'ollama';
export type BotPlatform = 'telegram' | 'discord' | 'webhook' | 'web';
export type BotStatus = 'draft' | 'ready' | 'paused';
export type ApiProvider = 'gemini' | 'ollama' | 'md-cyber';
export type UserRole = 'user' | 'developer';

export const ADMIN_EMAIL = 'qeruinggv@gmail.com';
export const DEVELOPER_REFERENCE_ID = '7417739866';

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  photoURL: string;
  role: UserRole;
  developerId: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface BotRecord {
  id: string;
  ownerId: string;
  name: string;
  description: string;
  modelType: ModelType;
  systemPrompt: string;
  platform: BotPlatform;
  status: BotStatus;
  webhookUrl: string;
  ollamaModel: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ConversationRecord {
  id: string;
  ownerId: string;
  title: string;
  model: ModelType;
  botId: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface MessageRecord {
  id: string;
  ownerId: string;
  conversationId: string;
  role: 'user' | 'assistant';
  content: string;
  model: string;
  createdAt?: Timestamp;
}

export interface ApiConfigRecord {
  id: string;
  ownerId: string;
  name: string;
  provider: ApiProvider;
  modelName: string;
  endpointUrl: string;
  notes: string;
  enabled: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface GeneratedBotBlueprint {
  name: string;
  description: string;
  platform: BotPlatform;
  modelType: ModelType;
  systemPrompt: string;
  commands: string[];
  hostingNotes: string;
}

export interface TelegramBotSlot {
  envVarName: string;
  boundBotSlug: string | null;
  username: string | null;
  pollingActive: boolean;
  lastError: string | null;
}

export interface HostedBotSummary {
  slug: string;
  name: string;
  description: string;
  commands: string[];
  welcomeMessage: string;
  createdAt: string;
  messagesHandled: number;
  telegramEnvVar: string | null;
  telegramUsername: string | null;
  telegramPollingActive: boolean;
  telegramLastError: string | null;
}

export interface GeneratedAppSummary {
  slug: string;
  appName: string;
  packageName: string;
  description: string;
  createdAt: string;
  apkStatus: 'not_built' | 'building' | 'ready' | 'failed';
  apkSizeBytes: number | null;
  buildRunUrl: string | null;
  buildError: string | null;
  sourceFilesCount: number;
  isNativeKotlin: boolean;
  apkDownloadUrl: string | null;
}

export type ActiveTab = 'overview' | 'chat' | 'bots' | 'builder' | 'developer' | 'api';
