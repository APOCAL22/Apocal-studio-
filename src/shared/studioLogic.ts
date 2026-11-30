import type {
  CapabilityStatus,
  ClipCandidate,
  ContinuityIssue,
  CostGuardState,
  ReferenceItem,
  StoryboardScene,
  SubtitleCue,
  ViralMoment,
} from './types.ts';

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

export interface ModelRouteDecision {
  task: StudioTaskType;
  model: string;
  provider: 'gemini-free' | 'ffmpeg-local' | 'browser-canvas' | 'gemini-paid';
  allowed: boolean;
  requiresPaidApproval: boolean;
  capabilityStatus: CapabilityStatus;
  reason: string;
}

export function selectSmartModel(
  task: StudioTaskType,
  costGuard: CostGuardState
): ModelRouteDecision {
  switch (task) {
    case 'creative-direction':
    case 'assistant-chat':
    case 'video-understanding':
      return {
        task,
        model: 'gemini-4-hydrogen',
        provider: 'gemini-free',
        allowed: costGuard.geminiKeyConfigured && costGuard.dailyFreeCallsUsed < costGuard.dailyFreeCallsLimit,
        requiresPaidApproval: false,
        capabilityStatus: costGuard.geminiKeyConfigured ? 'WORKING' : 'NEEDS_CONFIGURATION',
        reason: costGuard.geminiKeyConfigured
          ? 'Model multimodal cepat hemat kuota gratis (Gemini 4 Hydrogen).'
          : 'GEMINI_API_KEY belum tersedia di server.',
      };
    case 'audio-transcription':
      return {
        task,
        model: 'gemini-3.5-transcribe',
        provider: 'gemini-free',
        allowed: costGuard.geminiKeyConfigured && costGuard.dailyFreeCallsUsed < costGuard.dailyFreeCallsLimit,
        requiresPaidApproval: false,
        capabilityStatus: costGuard.geminiKeyConfigured ? 'WORKING' : 'NEEDS_CONFIGURATION',
        reason: costGuard.geminiKeyConfigured
          ? 'Transkripsi audio khusus (Gemini 3.5 Transcribe).'
          : 'GEMINI_API_KEY belum tersedia di server.',
      };
    case 'voice-tts':
      return {
        task,
        model: 'gemini-3.8-flash-lite-tts',
        provider: 'gemini-free',
        allowed: costGuard.geminiKeyConfigured && costGuard.dailyFreeCallsUsed < costGuard.dailyFreeCallsLimit,
        requiresPaidApproval: false,
        capabilityStatus: costGuard.geminiKeyConfigured ? 'WORKING' : 'NEEDS_CONFIGURATION',
        reason: costGuard.geminiKeyConfigured
          ? 'Sintesis suara narasi WAV cepat (Gemini 3.8 Flash Lite TTS).'
          : 'GEMINI_API_KEY belum tersedia di server.',
      };
    case 'video-render-local':
      return {
        task,
        model: 'ffmpeg-local-x264',
        provider: 'ffmpeg-local',
        allowed: true,
        requiresPaidApproval: false,
        capabilityStatus: 'WORKING',
        reason: 'Animasi kamera Ken Burns pada gambar diam & komposisi video lokal gratis dengan FFmpeg.',
      };
    case 'image-edit-local':
      return {
        task,
        model: 'html5-canvas-compositor',
        provider: 'browser-canvas',
        allowed: true,
        requiresPaidApproval: false,
        capabilityStatus: 'WORKING',
        reason: 'Penyuntingan gambar & thumbnail langsung di browser tanpa biaya.',
      };
    case 'ai-image-gen':
      return {
        task,
        model: 'gemini-3.1-flash-lite-image',
        provider: 'gemini-paid',
        allowed: costGuard.allowPaidModels && costGuard.geminiKeyConfigured,
        requiresPaidApproval: true,
        capabilityStatus: costGuard.allowPaidModels && costGuard.geminiKeyConfigured ? 'WORKING' : 'NEEDS_CONFIGURATION',
        reason: costGuard.allowPaidModels
          ? 'Mode berbayar diizinkan pengguna.'
          : 'Diblokir Cost Guard: Gemini Image memerlukan API key berbayar.',
      };
    case 'ai-video-gen':
      return {
        task,
        model: 'gemini-omni-1.2-flash',
        provider: 'gemini-paid',
        allowed: costGuard.allowPaidModels && costGuard.geminiKeyConfigured,
        requiresPaidApproval: true,
        capabilityStatus: costGuard.allowPaidModels && costGuard.geminiKeyConfigured ? 'WORKING' : 'NEEDS_CONFIGURATION',
        reason: costGuard.allowPaidModels
          ? 'Mode berbayar diizinkan pengguna.'
          : 'Diblokir Cost Guard: Video generatif AI memerlukan API key berbayar. Gunakan FFmpeg Ken Burns gratis.',
      };
    case 'ai-music-gen':
      return {
        task,
        model: 'lyria-3-clip-preview',
        provider: 'gemini-paid',
        allowed: costGuard.allowPaidModels && costGuard.geminiKeyConfigured,
        requiresPaidApproval: true,
        capabilityStatus: costGuard.allowPaidModels && costGuard.geminiKeyConfigured ? 'WORKING' : 'NEEDS_CONFIGURATION',
        reason: costGuard.allowPaidModels
          ? 'Mode berbayar diizinkan pengguna.'
          : 'Diblokir Cost Guard: Lyria Music memerlukan API key berbayar.',
      };
  }
}

export function evaluateCostGuard(
  guard: CostGuardState,
  isPaidCall: boolean
): { allowed: boolean; reason: string } {
  if (isPaidCall && !guard.allowPaidModels) {
    return {
      allowed: false,
      reason: 'Fitur ini memerlukan model berbayar dan diblokir oleh Cost Guard agar tidak menimbulkan biaya tanpa persetujuan.',
    };
  }
  if (!guard.geminiKeyConfigured) {
    return {
      allowed: false,
      reason: 'Kunci API Gemini belum dikonfigurasi pada lingkungan server.',
    };
  }
  if (guard.dailyFreeCallsUsed >= guard.dailyFreeCallsLimit) {
    return {
      allowed: false,
      reason: `Batas aman harian (${guard.dailyFreeCallsLimit} permintaan) telah tercapai untuk melindungi kuota gratis Anda.`,
    };
  }
  return { allowed: true, reason: 'Aman dijalankan.' };
}

export function clampClipWindow(
  startSec: number,
  endSec: number,
  totalDurationSec: number
): { startSec: number; endSec: number; durationSec: number } {
  const safeTotal = Math.max(1, Number.isFinite(totalDurationSec) ? totalDurationSec : 1);
  const start = Math.max(0, Math.min(startSec, safeTotal - 0.5));
  const rawEnd = Math.max(start + 0.5, endSec);
  const end = Math.min(safeTotal, rawEnd);
  return {
    startSec: Number(start.toFixed(2)),
    endSec: Number(end.toFixed(2)),
    durationSec: Number((end - start).toFixed(2)),
  };
}

export function estimateEngagementLabel(moment: ViralMoment): 'Tinggi' | 'Sedang' | 'Dasar' {
  const avg = (moment.emotionalPull + moment.clarityScore) / 2;
  if (avg >= 7.5) return 'Tinggi';
  if (avg >= 5.5) return 'Sedang';
  return 'Dasar';
}

export function rankClipCandidates(
  moments: ViralMoment[],
  videoTitle = 'Klip'
): ClipCandidate[] {
  const categoryBonus: Record<ViralMoment['category'], number> = {
    mengejutkan: 1.4,
    emosional: 1.3,
    lucu: 1.25,
    informatif: 1.15,
  };

  const sorted = [...moments].sort((a, b) => {
    const durA = Math.max(1, a.endSec - a.startSec);
    const durB = Math.max(1, b.endSec - b.startSec);
    const pacingA = durA >= 6 && durA <= 45 ? 1.2 : 0.9;
    const pacingB = durB >= 6 && durB <= 45 ? 1.2 : 0.9;

    const weightA = (a.emotionalPull * 0.6 + a.clarityScore * 0.4) * categoryBonus[a.category] * pacingA;
    const weightB = (b.emotionalPull * 0.6 + b.clarityScore * 0.4) * categoryBonus[b.category] * pacingB;
    return weightB - weightA;
  });

  const tagMap: Record<ViralMoment['category'], string[]> = {
    lucu: ['#Komedi', '#MomenLucu', '#ReelsIndonesia'],
    emosional: ['#KisahInspiratif', '#Menyentuh', '#ShortsID'],
    mengejutkan: ['#PlotTwist', '#FaktaUnik', '#ViralID'],
    informatif: ['#TipsPraktis', '#Edukasi', '#BelajarCepat'],
  };

  return sorted.map((moment, idx) => ({
    id: `cand_${moment.id}`,
    rank: idx + 1,
    moment,
    engagementEstimate: estimateEngagementLabel(moment),
    recommendedTitle: moment.title || `${videoTitle} — Bagian ${idx + 1}`,
    recommendedCaption: `${moment.hookLine} ${moment.captionLine}`.trim(),
    hashtags: tagMap[moment.category],
    selected: idx < 2,
  }));
}

export function formatSrtTimestamp(seconds: number): string {
  const safe = Math.max(0, seconds);
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = Math.floor(safe % 60);
  const ms = Math.round((safe - Math.floor(safe)) * 1000);
  const pad = (n: number, len = 2) => String(n).padStart(len, '0');
  return `${pad(hrs)}:${pad(mins)}:${pad(secs)},${pad(ms, 3)}`;
}

export function cuesToSrt(cues: SubtitleCue[], offsetSec = 0): string {
  const filtered = cues
    .map((cue) => ({
      ...cue,
      startSec: Number((cue.startSec - offsetSec).toFixed(3)),
      endSec: Number((cue.endSec - offsetSec).toFixed(3)),
    }))
    .filter((cue) => cue.endSec > 0 && cue.text.trim().length > 0);

  return filtered
    .map((cue, index) => {
      const start = Math.max(0, cue.startSec);
      const end = Math.max(start + 0.3, cue.endSec);
      return `${index + 1}\n${formatSrtTimestamp(start)} --> ${formatSrtTimestamp(end)}\n${cue.text.trim()}\n`;
    })
    .join('\n');
}

export function matchReferencesForPrompt(
  prompt: string,
  references: ReferenceItem[]
): ReferenceItem[] {
  const tokens = prompt
    .toLowerCase()
    .split(/[^a-z0-9\u00c0-\u024f]+/i)
    .filter((t) => t.length >= 3);

  if (tokens.length === 0) return [];

  const scored = references
    .map((ref) => {
      const haystack = `${ref.name} ${ref.category} ${ref.description} ${ref.consistencyNotes} ${ref.tags.join(' ')}`.toLowerCase();
      let matches = 0;
      for (const token of tokens) {
        if (haystack.includes(token)) matches += 1;
      }
      return { ref, matches };
    })
    .filter((item) => item.matches > 0)
    .sort((a, b) => b.matches - a.matches);

  return scored.map((s) => s.ref);
}

export function reorderScenes(
  scenes: StoryboardScene[],
  fromIndex: number,
  toIndex: number
): StoryboardScene[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= scenes.length ||
    toIndex >= scenes.length ||
    fromIndex === toIndex
  ) {
    return scenes;
  }
  const copy = [...scenes];
  const [moved] = copy.splice(fromIndex, 1);
  copy.splice(toIndex, 0, moved);
  return copy.map((scene, idx) => ({
    ...scene,
    sceneNumber: idx + 1,
  }));
}

export function checkSceneContinuity(scenes: StoryboardScene[]): ContinuityIssue[] {
  const issues: ContinuityIssue[] = [];
  if (scenes.length === 0) return issues;

  let prevRefId: string | undefined;
  let prevLighting = '';

  for (const scene of scenes) {
    if (scene.durationSec < 2) {
      issues.push({
        severity: 'warning',
        sceneNumber: scene.sceneNumber,
        message: `Durasi adegan ${scene.sceneNumber} terlalu singkat (${scene.durationSec} detik).`,
        suggestion: 'Gunakan minimal 3 detik agar penonton sempat membaca visual & narasi.',
      });
    }
    if (prevRefId && scene.referenceId && prevRefId !== scene.referenceId) {
      issues.push({
        severity: 'info',
        sceneNumber: scene.sceneNumber,
        message: `Pergantian referensi karakter/subjek pada adegan ${scene.sceneNumber}.`,
        suggestion: 'Pastikan transisi "fade" dipakai agar perpindahan subjek terasa halus.',
      });
    }
    if (prevLighting && scene.lightingMood && prevLighting !== scene.lightingMood && scene.transition === 'cut') {
      issues.push({
        severity: 'info',
        sceneNumber: scene.sceneNumber,
        message: `Pencahayaan berubah dari "${prevLighting}" ke "${scene.lightingMood}" dengan potongan langsung.`,
        suggestion: 'Pertimbangkan transisi "fade" untuk menjaga kesinambungan suasana.',
      });
    }
    if (scene.narration.trim().split(/\s+/).length > scene.durationSec * 3.5) {
      issues.push({
        severity: 'warning',
        sceneNumber: scene.sceneNumber,
        message: `Teks narasi adegan ${scene.sceneNumber} cukup padat untuk durasi ${scene.durationSec} detik.`,
        suggestion: 'Tambah durasi adegan 1–2 detik atau ringkas kalimat narasi.',
      });
    }
    prevRefId = scene.referenceId ?? prevRefId;
    prevLighting = scene.lightingMood || prevLighting;
  }

  return issues;
}
