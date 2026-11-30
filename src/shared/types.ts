export type CapabilityStatus = 'WORKING' | 'DEMO' | 'UNAVAILABLE' | 'NEEDS_CONFIGURATION';

export type MomentCategory = 'lucu' | 'emosional' | 'mengejutkan' | 'informatif';

export type AspectRatioOption = '9:16' | '16:9' | '1:1' | '4:3';

export type ReferenceCategory = 'karakter' | 'produk' | 'gaya' | 'lokasi';

export type MotionInstruction = 'zoom-in' | 'zoom-out' | 'pan-left' | 'pan-right' | 'static';

export type StudioTab = 'creative' | 'viral' | 'library' | 'control';
export type CreativeSubTab = 'storyboard' | 'audio' | 'image' | 'editor';

export interface RouteEntry {
  tab: StudioTab;
  creativeSubTab: CreativeSubTab;
  viralThumbnailOpen?: boolean;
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
  emotionalPull: number; // 1..10 internal ranking factor
  clarityScore: number; // 1..10 internal ranking factor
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
  mode: 'creative' | 'viral';
  prompt: string;
  plan?: CreativePlan;
  videoInfo?: UploadedVideoInfo;
  viralAnalysis?: ViralAnalysis;
  audioUrl?: string;
  renderedVideoUrl?: string;
  updatedAt: string;
}

export type JobStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';

export interface JobItem {
  id: string;
  title: string;
  type: 'creative-plan' | 'voice' | 'transcribe' | 'render-video' | 'viral-analyze' | 'viral-export' | 'thumbnail' | 'video-edit';
  status: JobStatus;
  progress: number;
  detail: string;
  capabilityStatus: CapabilityStatus;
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
  createdAt: string;
}

export interface CostGuardState {
  allowPaidModels: boolean;
  dailyFreeCallsLimit: number;
  dailyFreeCallsUsed: number;
  maxUploadMb: number;
  lastResetDate: string;
  geminiKeyConfigured: boolean;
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
  costGuard: CostGuardState;
  capabilities: CapabilityMatrixItem[];
}
