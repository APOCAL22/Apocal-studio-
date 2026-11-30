import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkSceneContinuity,
  clampClipWindow,
  cuesToSrt,
  evaluateCostGuard,
  formatSrtTimestamp,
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
import type { CostGuardState, ReferenceItem, StoryboardScene, ViralMoment } from './types.ts';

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

test('Navigation stack tracks exact previous submenu instead of forcing dashboard reset', () => {
  let stack = [ROOT_ROUTE];
  assert.equal(isRootRoute(stack[0]), true);

  stack = pushRoute(stack, { tab: 'creative', creativeSubTab: 'audio' });
  stack = pushRoute(stack, { tab: 'library', creativeSubTab: 'storyboard' });
  assert.equal(stack.length, 3);

  const step1 = popRoute(stack);
  assert.equal(step1.current.tab, 'creative');
  assert.equal(step1.current.creativeSubTab, 'audio');

  const step2 = popRoute(step1.nextStack);
  assert.equal(isRootRoute(step2.current), true);

  const hash = routeToHash({ tab: 'creative', creativeSubTab: 'editor' });
  assert.deepEqual(hashToRoute(hash), {
    tab: 'creative',
    creativeSubTab: 'editor',
    viralThumbnailOpen: false,
  });
});
