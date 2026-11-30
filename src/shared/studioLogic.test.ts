import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildModelCatalog,
  checkSceneContinuity,
  clampClipWindow,
  cuesToSrt,
  directSmartAI,
  duplicateScene,
  evaluateCostGuard,
  formatSrtTimestamp,
  groqVerboseJsonToCues,
  matchReferencesForPrompt,
  rankClipCandidates,
  reorderScenes,
  selectSmartModel,
} from './studioLogic.ts';
import {
  ROOT_ROUTE,
  hashToRoute,
  isRootRoute,
  popRoute,
  pushRoute,
  routeToHash,
} from './navigation.ts';
import type { CostGuardState, CreditLedgerState, ReferenceItem, StoryboardScene, ViralMoment } from './types.ts';

const baseGuard: CostGuardState = {
  allowPaidModels: false,
  dailyFreeCallsLimit: 100,
  dailyFreeCallsUsed: 5,
  maxUploadMb: 150,
  lastResetDate: '2026-11-29',
  geminiKeyConfigured: true,
};

test('Smart Model Router selects free Gemini 4 Hydrogen for creative direction and blocks paid image model by default', () => {
  const freeRoute = selectSmartModel('creative-direction', baseGuard);
  assert.equal(freeRoute.model, 'gemini-4-hydrogen');
  assert.equal(freeRoute.allowed, true);
  assert.equal(freeRoute.capabilityStatus, 'WORKING');

  const paidRoute = selectSmartModel('ai-image-gen', baseGuard);
  assert.equal(paidRoute.requiresPaidApproval, true);
  assert.equal(paidRoute.allowed, false);
  assert.equal(paidRoute.capabilityStatus, 'NEEDS_CONFIGURATION');

  const unlockedRoute = selectSmartModel('ai-image-gen', { ...baseGuard, allowPaidModels: true });
  assert.equal(unlockedRoute.allowed, true);
});

test('Cost Guard blocks calls when daily free quota limit is reached', () => {
  const overQuota = evaluateCostGuard({ ...baseGuard, dailyFreeCallsUsed: 100 }, false);
  assert.equal(overQuota.allowed, false);

  const ok = evaluateCostGuard(baseGuard, false);
  assert.equal(ok.allowed, true);
});

test('rankClipCandidates ranks surprising/emotional clips above weaker moments and selects top 2', () => {
  const moments: ViralMoment[] = [
    {
      id: 'm1',
      startSec: 2,
      endSec: 12,
      category: 'informatif',
      title: 'Tips Dasar',
      reason: 'Penjelasan jelas',
      hookLine: 'Ini cara dasarnya.',
      captionLine: 'Simak langkah pertama.',
      emotionalPull: 5,
      clarityScore: 7,
    },
    {
      id: 'm2',
      startSec: 15,
      endSec: 32,
      category: 'mengejutkan',
      title: 'Fakta Tak Terduga',
      reason: 'Plot twist kuat',
      hookLine: 'Ternyata bukan itu penyebabnya!',
      captionLine: 'Banyak orang salah kira.',
      emotionalPull: 9,
      clarityScore: 9,
    },
    {
      id: 'm3',
      startSec: 35,
      endSec: 49,
      category: 'emosional',
      title: 'Momen Haru',
      reason: 'Cerita personal',
      hookLine: 'Saat itulah semuanya berubah.',
      captionLine: 'Kisah nyata dari balik layar.',
      emotionalPull: 8,
      clarityScore: 8,
    },
  ];

  const ranked = rankClipCandidates(moments);
  assert.equal(ranked[0].moment.id, 'm2');
  assert.equal(ranked[0].rank, 1);
  assert.equal(ranked[0].engagementEstimate, 'Tinggi');
  assert.equal(ranked[0].selected, true);
  assert.equal(ranked[1].moment.id, 'm3');
  assert.equal(ranked[1].selected, true);
  assert.equal(ranked[2].selected, false);
});

test('formatSrtTimestamp and cuesToSrt generate valid SRT blocks with offset', () => {
  assert.equal(formatSrtTimestamp(65.25), '00:01:05,250');
  const srt = cuesToSrt(
    [
      { id: '1', startSec: 10, endSec: 13.5, text: 'Halo Indonesia' },
      { id: '2', startSec: 14, endSec: 17, text: 'Selamat datang di studio' },
    ],
    10
  );
  assert.match(srt, /00:00:00,000 --> 00:00:03,500/);
  assert.match(srt, /Halo Indonesia/);
  assert.match(srt, /00:00:04,000 --> 00:00:07,000/);
});

test('clampClipWindow keeps clip within video duration bounds', () => {
  const clamped = clampClipWindow(-3, 99, 20);
  assert.equal(clamped.startSec, 0);
  assert.equal(clamped.endSec, 20);
  assert.equal(clamped.durationSec, 20);
});

test('matchReferencesForPrompt matches characters and products accurately', () => {
  const refs: ReferenceItem[] = [
    {
      id: 'r1',
      name: 'Maya',
      category: 'karakter',
      description: 'Wanita muda dengan jaket linen olive',
      consistencyNotes: 'Rambut sebahu bergelombang',
      tags: ['maya', 'presenter', 'linen'],
      imageUrl: '/a.jpg',
      createdAt: '2026-11-29',
    },
    {
      id: 'r2',
      name: 'Botol Serum Amber',
      category: 'produk',
      description: 'Botol kaca skincare di atas batu travertine',
      consistencyNotes: 'Pencahayaan pagi alami',
      tags: ['skincare', 'serum', 'botol'],
      imageUrl: '/b.jpg',
      createdAt: '2026-11-29',
    },
  ];
  const matched = matchReferencesForPrompt('Buatkan video Maya memperkenalkan botol serum pagi hari', refs);
  assert.equal(matched.length, 2);
});

test('reorderScenes preserves per-scene images and updates sceneNumber cleanly', () => {
  const scenes: StoryboardScene[] = [
    {
      id: 's1',
      sceneNumber: 1,
      title: 'Pembuka',
      visualPrompt: 'Kopi',
      motionInstruction: 'zoom-in',
      narration: 'Halo',
      cameraAngle: 'Close up',
      lightingMood: 'Hangat',
      durationSec: 4,
      colorHex: '#111111',
      referenceImageUrl: '/img-1.jpg',
      transition: 'fade',
    },
    {
      id: 's2',
      sceneNumber: 2,
      title: 'Penutup',
      visualPrompt: 'Serum',
      motionInstruction: 'pan-left',
      narration: 'Sampai jumpa',
      cameraAngle: 'Wide',
      lightingMood: 'Pagi',
      durationSec: 5,
      colorHex: '#222222',
      referenceImageUrl: '/img-2.jpg',
      transition: 'cut',
    },
  ];
  const reordered = reorderScenes(scenes, 0, 1);
  assert.equal(reordered[0].id, 's2');
  assert.equal(reordered[0].sceneNumber, 1);
  assert.equal(reordered[0].referenceImageUrl, '/img-2.jpg');
  assert.equal(reordered[1].id, 's1');
  assert.equal(reordered[1].sceneNumber, 2);
  assert.equal(reordered[1].referenceImageUrl, '/img-1.jpg');
});

test('checkSceneContinuity detects short scenes and dense narration', () => {
  const scenes: StoryboardScene[] = [
    {
      id: 's1',
      sceneNumber: 1,
      title: 'Pembuka',
      visualPrompt: 'Kopi di meja',
      motionInstruction: 'zoom-in',
      narration: 'Ini adalah kalimat narasi yang sangat panjang sekali melebihi kecepatan baca normal manusia dalam satu detik saja.',
      cameraAngle: 'Close up',
      lightingMood: 'Hangat',
      durationSec: 1.5,
      colorHex: '#D94826',
      transition: 'cut',
    },
  ];
  const issues = checkSceneContinuity(scenes);
  assert.ok(issues.some((i) => i.message.includes('terlalu singkat')));
  assert.ok(issues.some((i) => i.message.includes('padat')));
});

test('Navigation stack tracks exact previous submenu and maps legacy hashes cleanly', () => {
  let stack = [ROOT_ROUTE];
  assert.equal(isRootRoute(stack[0]), true);

  stack = pushRoute(stack, { tab: 'video', videoSubTab: 'audio' });
  stack = pushRoute(stack, { tab: 'projects', videoSubTab: 'storyboard' });
  assert.equal(stack.length, 3);

  const step1 = popRoute(stack);
  assert.equal(step1.current.tab, 'video');
  assert.equal(step1.current.videoSubTab, 'audio');

  const step2 = popRoute(step1.nextStack);
  assert.equal(isRootRoute(step2.current), true);

  const hash = routeToHash({ tab: 'video', videoSubTab: 'editor' });
  assert.deepEqual(hashToRoute(hash), {
    tab: 'video',
    videoSubTab: 'editor',
    viralThumbnailOpen: false,
    photoEditorOpen: false,
  });

  // Legacy compatibility mapping
  assert.equal(hashToRoute('#tab=creative').tab, 'video');
  assert.equal(hashToRoute('#tab=viral').tab, 'clips');
  assert.equal(hashToRoute('#tab=library').tab, 'projects');
  assert.equal(hashToRoute('#tab=control').tab, 'settings');
});

test('Smart AI Director enforces modality compatibility, Free Guard Rp 0, and non-negative estimates', () => {
  const ledger: CreditLedgerState = {
    freeQuotaUnit: 'request',
    freeQuotaRemaining: 95,
    freeQuotaLimit: 100,
    promoCreditsRemaining: 0,
    promoCreditsStatus: 'unverified',
    apocalInternalCredits: 950,
    localProcessingCostRp: 0,
    resetScheduleLabel: 'Reset harian',
    transactions: [],
  };

  const catalog = buildModelCatalog(baseGuard, ledger);
  assert.ok(catalog.some((m) => m.id === 'gemini-omni-1.2-flash' && m.integrationStatus === 'UNAVAILABLE'));
  assert.ok(catalog.some((m) => m.id === 'ffmpeg-local-x264' && m.integrationStatus === 'ACTIVE'));

  // Smart photo local edit uses 0 quota
  const localPlan = directSmartAI({
    studio: 'photo',
    task: 'image-edit-local',
    prompt: 'Poster promo pagi',
    selectionMode: 'smart',
    costGuard: baseGuard,
    creditLedger: ledger,
  });
  assert.equal(localPlan.allowed, true);
  assert.equal(localPlan.estimatedUsage, 0);
  assert.equal(localPlan.selectedModel.id, 'html5-canvas-compositor');

  // Paid AI image blocked in Rp 0 mode with no paid fallback
  const paidBlocked = directSmartAI({
    studio: 'photo',
    task: 'ai-image-gen',
    prompt: 'Potret studio',
    selectionMode: 'smart',
    costGuard: baseGuard,
    creditLedger: ledger,
  });
  assert.equal(paidBlocked.allowed, false);
  assert.equal(paidBlocked.fallbackModel, undefined);
  assert.ok(paidBlocked.remainingAfter >= 0);

  // Manual incompatible cross-studio model rejected cleanly
  const wrongStudio = directSmartAI({
    studio: 'clips',
    task: 'video-understanding',
    prompt: 'Analisa video',
    selectionMode: 'manual',
    manualModelId: 'gemini-3.1-flash-lite-image',
    costGuard: { ...baseGuard, allowPaidModels: true },
    creditLedger: ledger,
  });
  assert.equal(wrongStudio.allowed, false);
  assert.match(wrongStudio.reason, /tidak mendukung/i);
});

test('duplicateScene copies scene safely and renumbers scenes cleanly', () => {
  const scenes: StoryboardScene[] = [
    {
      id: 's1',
      sceneNumber: 1,
      title: 'Pembuka',
      visualPrompt: 'Kopi panas',
      motionInstruction: 'zoom-in',
      narration: 'Selamat pagi',
      cameraAngle: 'Close up',
      lightingMood: 'Hangat',
      durationSec: 4,
      colorHex: '#111111',
      referenceImageUrl: '/kopi.jpg',
      transition: 'fade',
    },
  ];
  const duplicated = duplicateScene(scenes, 0);
  assert.equal(duplicated.length, 2);
  assert.equal(duplicated[1].sceneNumber, 2);
  assert.notEqual(duplicated[1].id, duplicated[0].id);
  assert.match(duplicated[1].title, /\(Salinan\)/);
  assert.equal(duplicated[1].referenceImageUrl, '/kopi.jpg');
});

test('Multi-provider catalog and Free-First routing handle Cloudflare, Groq, Fal, Deepgram, and Cost Guard locks cleanly', () => {
  const ledger: CreditLedgerState = {
    freeQuotaUnit: 'request',
    freeQuotaRemaining: 80,
    freeQuotaLimit: 100,
    promoCreditsRemaining: 0,
    promoCreditsStatus: 'unverified',
    apocalInternalCredits: 800,
    localProcessingCostRp: 0,
    resetScheduleLabel: 'Reset harian',
    transactions: [],
  };

  // Unconfigured providers report NEEDS_SETUP
  const unconfiguredCatalog = buildModelCatalog(baseGuard, ledger);
  assert.equal(
    unconfiguredCatalog.find((m) => m.id === 'cloudflare-flux-1-schnell')?.integrationStatus,
    'NEEDS_SETUP'
  );
  assert.equal(
    unconfiguredCatalog.find((m) => m.id === 'fal-flux-2-pro')?.integrationStatus,
    'NEEDS_SETUP'
  );

  // Configured Cloudflare & Groq activate Rp 0 Smart routing
  const freeProvidersGuard: CostGuardState = {
    ...baseGuard,
    providers: {
      gemini: true,
      cloudflare: true,
      groq: true,
      openrouter: true,
      cerebras: true,
      fal: true,
      bfl: false,
      deepgram: true,
    },
  };
  const configuredCatalog = buildModelCatalog(freeProvidersGuard, ledger);
  assert.equal(
    configuredCatalog.find((m) => m.id === 'cloudflare-flux-1-schnell')?.integrationStatus,
    'ACTIVE'
  );
  assert.equal(
    configuredCatalog.find((m) => m.id === 'groq-whisper-v3-turbo')?.integrationStatus,
    'ACTIVE'
  );
  // Even with FAL_KEY set, allowPaidModels: false keeps Fal & Deepgram locked
  assert.equal(
    configuredCatalog.find((m) => m.id === 'fal-flux-2-pro')?.integrationStatus,
    'NEEDS_SETUP'
  );
  assert.equal(
    configuredCatalog.find((m) => m.id === 'fal-hailuo-video')?.integrationStatus,
    'NEEDS_SETUP'
  );

  // Smart Image picks Cloudflare Rp 0 first when configured
  const smartPhotoFree = directSmartAI({
    studio: 'photo',
    task: 'ai-image-gen',
    prompt: 'Foto kopi hangat',
    selectionMode: 'smart',
    costGuard: freeProvidersGuard,
    creditLedger: ledger,
  });
  assert.equal(smartPhotoFree.selectedModel.id, 'cloudflare-flux-1-schnell');
  assert.equal(smartPhotoFree.allowed, true);
  assert.equal(smartPhotoFree.requiresPaidApproval, false);

  // Smart STT picks Groq Whisper Rp 0 first when configured
  const smartSttFree = directSmartAI({
    studio: 'clips',
    task: 'audio-transcription',
    prompt: 'Transkrip video',
    selectionMode: 'smart',
    costGuard: freeProvidersGuard,
    creditLedger: ledger,
  });
  assert.equal(smartSttFree.selectedModel.id, 'groq-whisper-v3-turbo');
  assert.equal(smartSttFree.allowed, true);

  // Generative AI video hard-blocked in Rp 0 mode even if FAL_KEY is configured
  const blockedVideoAi = directSmartAI({
    studio: 'video',
    task: 'ai-video-gen',
    prompt: 'Video sinematik',
    selectionMode: 'smart',
    costGuard: freeProvidersGuard,
    creditLedger: ledger,
  });
  assert.equal(blockedVideoAi.selectedModel.id, 'fal-hailuo-video');
  assert.equal(blockedVideoAi.allowed, false);
  assert.equal(blockedVideoAi.requiresPaidApproval, true);

  // Unlocking allowPaidModels allows Fal Video AI when FAL_KEY is configured
  const unlockedVideoAi = directSmartAI({
    studio: 'video',
    task: 'ai-video-gen',
    prompt: 'Video sinematik',
    selectionMode: 'smart',
    costGuard: { ...freeProvidersGuard, allowPaidModels: true },
    creditLedger: ledger,
  });
  assert.equal(unlockedVideoAi.allowed, true);
});

test('groqVerboseJsonToCues converts timestamp segments cleanly and filters blanks', () => {
  const cues = groqVerboseJsonToCues(
    [
      { start: 0.4, end: 3.2, text: '  Halo semuanya! ' },
      { start: 3.5, end: 4.0, text: '   ' },
      { start: 5.1234, end: 18.0, text: 'Tips penting hari ini.' },
    ],
    15
  );
  assert.equal(cues.length, 2);
  assert.equal(cues[0].startSec, 0.4);
  assert.equal(cues[0].endSec, 3.2);
  assert.equal(cues[0].text, 'Halo semuanya!');
  assert.equal(cues[1].startSec, 5.12);
  assert.equal(cues[1].endSec, 15);
});
