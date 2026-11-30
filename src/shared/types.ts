export type CapabilityStatus = 'WORKING' | 'DEMO' | 'UNAVAILABLE' | 'NEEDS_CONFIGURATION';

export type ModelIntegrationStatus =
  | 'ACTIVE'
  | 'LIMITED'
  | 'DEMO'
  | 'UNAVAILABLE'
  | 'NEEDS_SETUP'
  | 'NOT_TESTED';

export type StudioTarget = 'photo' | 'video' | 'clips' | 'shared';

export type ProviderSelectionMode = 'smart' | 'manual';

export type StudioTaskType =
  | 'creative-direction'
  | 'assistant-chat'
  | 'video-understanding'
  | 'audio-transcription'
  | 'voice-tts'
  | 'video-render-local'
  | 'image-edit-local'
  | 'ai-image-gen'
  | 'ai-video-gen'
  | 'ai-music-gen';

export type MomentCategory = 'lucu' | 'emosional' | 'mengejutkan' | 'informatif';

export type AspectRatioOption = '9:16' | '16:9' | '1:1' | '4:3';

export type ReferenceCategory = 'karakter' | 'produk' | 'gaya' | 'lokasi';

export type MotionInstruction = 'zoom-in' | 'zoom-out' | 'pan-left' | 'pan-right' | 'static';

export type StudioTab = 'photo' | 'video' | 'clips' | 'projects' | 'settings';
export type VideoSubTab = 'storyboard' | 'audio' | 'editor';
export type PhotoToolMode =
  | 'text-to-image'
  | 'image-to-image'
  | 'edit-image'
  | 'remove-bg'
  | 'remove-object'
  | 'upscale'
  | 'restore'
  | 'style-transfer'
  | 'poster-thumbnail'
  | 'variation';

export interface RouteEntry {
  tab: StudioTab;
  videoSubTab: VideoSubTab;
  viralThumbnailOpen?: boolean;
  photoEditorOpen?: boolean;
}

export interface ModelCatalogEntry {
  id: string;
  provider: string;
  name: string;
  version: string;
  studioTargets: StudioTarget[];
  capabilities: string[];
  inputTypes: string[];
  outputTypes: string[];
  durationLimitLabel: string;
  resolutionLimitLabel: string;
  fileLimitLabel: string;
  integrationStatus: ModelIntegrationStatus;
  apiStatus: 'ready' | 'missing_key' | 'paid_locked' | 'not_integrated';
  quotaStatus: 'available' | 'exhausted' | 'unverified' | 'local_unlimited' | 'locked';
  freeUsageInfo: string;
  promoCreditInfo: string;
  rateLimitInfo: string;
  licenseTerms: string;
  billingUnit: 'request' | 'token' | 'detik pemrosesan' | 'kredit internal' | 'gratis lokal';
  costTier?: 'free-local' | 'free-daily' | 'trial-credit' | 'paid';
  estimatedCostLabel?: string;
  requiredEnvVars?: string[];
  isPaidModel: boolean;
  unavailableReason?: string;
}

export interface CreditTransaction {
  id: string;
  timestamp: string;
  studio: StudioTarget;
  operation: string;
  provider: string;
  model: string;
  unit: ModelCatalogEntry['billingUnit'];
  estimatedAmount: number;
  actualAmount: number;
  status: 'reserved' | 'settled' | 'refunded';
  tokenCount?: number;
  note: string;
}

export interface CreditLedgerState {
  freeQuotaUnit: 'request';
  freeQuotaRemaining: number;
  freeQuotaLimit: number;
  promoCreditsRemaining: number;
  promoCreditsStatus: 'unverified' | 'none' | 'available';
  promoExpiresAt?: string;
  apocalInternalCredits: number;
  localProcessingCostRp: number;
  resetScheduleLabel: string;
  transactions: CreditTransaction[];
}

export interface PhotoGalleryItem {
  id: string;
  title: string;
  prompt: string;
  mode: PhotoToolMode;
  aspectRatio: AspectRatioOption;
  imageUrl: string;
  sourceImageUrl?: string;
  referenceIds: string[];
  modelUsed: string;
  providerName: string;
  isLocalProcessing: boolean;
  parentId?: string;
  version: number;
  createdAt: string;
}

export interface ReferenceItem {
  id: string;
  name: string;
  category: ReferenceCategory;
  description: string;
  consistencyNotes: string;
  tags: string[];
  imageUrl: string;
  createdAt: string;
}

export interface StoryboardScene {
  id: string;
  sceneNumber: number;
  title: string;
  visualPrompt: string;
  motionInstruction: MotionInstruction;
  narration: string;
  subtitleText?: string;
  cameraAngle: string;
  lightingMood: string;
  durationSec: number;
  colorHex: string;
  referenceId?: string;
  referenceImageUrl?: string;
  transition: 'fade' | 'cut' | 'zoom';
}

export interface ContinuityIssue {
  severity: 'info' | 'warning';
  sceneNumber: number;
  message: string;
  suggestion: string;
}

export interface CreativePlan {
  id: string;
  title: string;
  summary: string;
  targetFormat: AspectRatioOption;
  mood: string;
  musicDirection: string;
  hookSuggestion: string;
  captionSuggestion: string;
  hashtags: string[];
  narrationScript: string;
  scenes: StoryboardScene[];
  matchedReferenceIds: string[];
  continuityIssues: ContinuityIssue[];
  qualityNotes: string[];
  modelUsed: string;
  capabilityStatus: CapabilityStatus;
  createdAt: string;
}

export interface SubtitleCue {
  id: string;
  startSec: number;
  endSec: number;
  text: string;
}

export interface ViralMoment {
  id: string;
  startSec: number;
  endSec: number;
  category: MomentCategory;
  title: string;
  reason: string;
  hookLine: string;
  captionLine: string;
  emotionalPull: number;
  clarityScore: number;
}

export interface ClipCandidate {
  id: string;
  rank: number;
  moment: ViralMoment;
  engagementEstimate: 'Tinggi' | 'Sedang' | 'Dasar';
  recommendedTitle: string;
  recommendedCaption: string;
  hashtags: string[];
  selected: boolean;
  exportedUrl?: string;
  thumbnailUrl?: string;
  srtUrl?: string;
}

export interface UploadedVideoInfo {
  id: string;
  filename: string;
  originalName: string;
  url: string;
  durationSec: number;
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
  sizeBytes: number;
  meanVolumeDb?: number;
  maxVolumeDb?: number;
  audioRecommendation?: string;
  isDemoSample: boolean;
  uploadedAt: string;
}

export interface ViralAnalysis {
  id: string;
  videoId: string;
  transcript: string;
  cues: SubtitleCue[];
  moments: ViralMoment[];
  candidates: ClipCandidate[];
  hookSuggestions: string[];
  titleSuggestions: string[];
  captionSuggestions: string[];
  audioSummary: string;
  modelUsed: string;
  capabilityStatus: CapabilityStatus;
  createdAt: string;
}

export interface CreativeProject {
  id: string;
  title: string;
  mode: 'creative' | 'viral' | 'photo';
  prompt: string;
  plan?: CreativePlan;
  videoInfo?: UploadedVideoInfo;
  viralAnalysis?: ViralAnalysis;
  photoIds?: string[];
  sourceFiles?: string[];
  referenceIdsUsed?: string[];
  modelsUsed?: string[];
  creditRequestsUsed?: number;
  audioUrl?: string;
  renderedVideoUrl?: string;
  updatedAt: string;
}

export type JobStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';

export interface JobItem {
  id: string;
  title: string;
  type:
    | 'creative-plan'
    | 'voice'
    | 'transcribe'
    | 'render-video'
    | 'viral-analyze'
    | 'viral-export'
    | 'thumbnail'
    | 'video-edit'
    | 'photo-gen'
    | 'video-gen';
  studio?: StudioTarget;
  status: JobStatus;
  progress: number;
  detail: string;
  capabilityStatus: CapabilityStatus;
  modelUsed?: string;
  outputUrl?: string;
  error?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DownloadAsset {
  id: string;
  name: string;
  kind: 'video' | 'audio' | 'image' | 'subtitle' | 'storyboard';
  url: string;
  mimeType: string;
  sizeLabel: string;
  sourceLabel: string;
  studio?: StudioTarget;
  createdAt: string;
}

export interface ProviderAvailability {
  gemini: boolean;
  cloudflare: boolean;
  groq: boolean;
  openrouter: boolean;
  cerebras: boolean;
  fal: boolean;
  bfl: boolean;
  deepgram: boolean;
}

export interface CostGuardState {
  allowPaidModels: boolean;
  dailyFreeCallsLimit: number;
  dailyFreeCallsUsed: number;
  maxUploadMb: number;
  lastResetDate: string;
  geminiKeyConfigured: boolean;
  providers?: ProviderAvailability;
}

export interface CapabilityMatrixItem {
  id: string;
  name: string;
  category: 'creative' | 'viral' | 'shared';
  provider: string;
  status: CapabilityStatus;
  note: string;
}

export interface AssistantMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  suggestedTab?: StudioTab;
  suggestedPrompt?: string;
  createdAt: string;
}

export interface StudioBootstrapResponse {
  references: ReferenceItem[];
  projects: CreativeProject[];
  jobs: JobItem[];
  downloads: DownloadAsset[];
  photoGallery: PhotoGalleryItem[];
  costGuard: CostGuardState;
  creditLedger: CreditLedgerState;
  capabilities: CapabilityMatrixItem[];
  modelCatalog: ModelCatalogEntry[];
  recovery?: {
    lastLoadedAt: string;
    recoveredFromBackup: boolean;
    lastCorruptBackupPath?: string;
  };
  envPasscodeConfigured?: boolean;
}
