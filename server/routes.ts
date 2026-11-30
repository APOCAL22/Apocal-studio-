import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import multer from 'multer';
import type {
  AspectRatioOption,
  ClipCandidate,
  CreativeProject,
  PhotoToolMode,
  ProviderSelectionMode,
  ReferenceCategory,
  StoryboardScene,
  StudioTarget,
  StudioTaskType,
  SubtitleCue,
  UploadedVideoInfo,
  ViralAnalysis,
} from '../src/shared/types.ts';
import {
  buildModelCatalog,
  clampClipWindow,
  cuesToSrt,
  directSmartAI,
  matchReferencesForPrompt,
  rankClipCandidates,
} from '../src/shared/studioLogic.ts';
import {
  analyzeVideoForViralClips,
  chatWithAssistant,
  enhanceCreativePrompt,
  formatGeminiError,
  generateCreativeDirectorPlan,
  generateNarrationAudio,
  generatePaidAiImage,
  generatePaidLyriaMusic,
  reviseCreativePlan,
  transcribeAudioFile,
} from './geminiClient.ts';
import { cancelJob, createJob, isJobCancelled, markJobQueuedForRetry, updateJob } from './jobs.ts';
import {
  analyzeAudioLoudness,
  createDemoSampleVideo,
  extractAudioForTranscription,
  extractFrameThumbnail,
  probeMedia,
  renderMultiSceneVideo,
  renderViralClip,
  validateRenderedVideo,
} from './mediaEngine.ts';
import {
  generateCloudflareFluxImage,
  isCloudflareConfigured,
  isGroqConfigured,
  transcribeWithGroqWhisper,
} from './providers/freeProviders.ts';
import {
  generateBflPhoto,
  generateFalAiVideo,
  generateFalPhoto,
  isBflConfigured,
  isDeepgramConfigured,
  isFalConfigured,
  transcribeWithDeepgram,
} from './providers/paidProviders.ts';
import { inspectBufferSignature, validateUploadedMedia } from './mediaValidation.ts';
import {
  claimInitialOwnerPasscode,
  clearSessionCookie,
  extractTokenFromRequest,
  isAuthConfigured,
  isEnvPasscodeConfigured,
  issueSessionToken,
  rateLimit,
  requireAuth,
  requireOriginAndCsrf,
  revokeSessionToken,
  setSessionCookie,
  verifyOwnerPasscode,
  verifySessionToken,
} from './security.ts';
import {
  MEDIA_FOLDERS,
  addPhotoGalleryItem,
  addReference,
  buildCapabilitiesMatrix,
  buildCreditLedgerState,
  defaultStorage,
  deleteDownloadAsset,
  deletePhotoGalleryItem,
  deleteProject,
  formatBytes,
  loadDb,
  purgeUserMediaAndHistory,
  registerDownload,
  removeReference,
  resolveAssetOrMediaPath,
  resolveSafeMediaPath,
  updateCostGuard,
  upsertProject,
} from './storage.ts';

const ALLOWED_VIDEO_MIMES = new Set([
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/x-matroska',
]);

const ALLOWED_AUDIO_MIMES = new Set([
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/aac',
]);

const ALLOWED_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
const MAX_AUDIO_BYTES = 50 * 1024 * 1024;
const MAX_VIDEO_BYTES = 150 * 1024 * 1024;

const uploadStorage = multer.diskStorage({
  destination: (_req, file, cb) => {
    if (ALLOWED_IMAGE_MIMES.has(file.mimetype)) {
      cb(null, MEDIA_FOLDERS.references);
    } else {
      cb(null, MEDIA_FOLDERS.uploads);
    }
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).replace(/[^a-zA-Z0-9.]/g, '').slice(0, 8) || '.bin';
    cb(null, `file_${Date.now()}_${crypto.randomBytes(4).toString('hex')}${ext}`);
  },
});

const upload = multer({
  storage: uploadStorage,
  limits: { fileSize: MAX_VIDEO_BYTES, files: 1 },
});

function validateClipRangeAgainstProbe(
  rawStart: unknown,
  rawEnd: unknown,
  realDurationSec: number
): { startSec: number; endSec: number; durationSec: number } {
  const start = Number(rawStart);
  const end = Number(rawEnd);
  if (!Number.isFinite(start) || !Number.isFinite(end)) {
    throw new Error('Rentang waktu klip (startSec/endSec) harus berupa angka yang valid.');
  }
  if (start < 0 || end <= start) {
    throw new Error('Waktu mulai tidak boleh negatif dan waktu selesai harus lebih besar dari waktu mulai.');
  }
  if (start >= realDurationSec - 0.4) {
    throw new Error(
      `Waktu mulai klip (${start.toFixed(1)}s) melewati durasi asli video (${realDurationSec.toFixed(1)}s).`
    );
  }
  return clampClipWindow(start, end, realDurationSec);
}

function isCostGuardBlockMessage(msg: string): boolean {
  return /cost guard|free guard|mode berbayar|izin berbayar|batas aman kuota harian|fal_key|bfl_api_key|deepgram_api_key/i.test(
    msg
  );
}

function resolveAiErrorHttpStatus(msg: string, isAborted = false): number {
  if (isAborted) return 409;
  if (isCostGuardBlockMessage(msg)) return 402;
  if (/\(429\)|RESOURCE_EXHAUSTED|kuota.*penuh atau habis|batas kuota .* tercapai/i.test(msg)) {
    return 429;
  }
  return 400;
}

export function createApiRouter(): express.Router {
  const router = express.Router();

  // CSRF & Origin validation on all state-changing API operations
  router.use(requireOriginAndCsrf);

  // Public minimal health & authentication endpoints
  router.get('/health', (_req, res) => {
    res.json({
      ok: true,
      authConfigured: isAuthConfigured(),
    });
  });

  router.get('/auth/status', (req, res) => {
    const db = loadDb();
    const configured = isAuthConfigured(db);
    const token = extractTokenFromRequest(req);
    const session = configured ? verifySessionToken(token) : null;
    res.json({
      authenticated: Boolean(session),
      configured,
      requiresSetup: !configured,
      envPasscodeConfigured: isEnvPasscodeConfigured(),
    });
  });

  router.post('/auth/setup', rateLimit('auth', 15, 60_000), async (req, res) => {
    const passcode = String(req.body?.passcode || '');
    try {
      await claimInitialOwnerPasscode(passcode);
      const { token, expiresAt } = issueSessionToken();
      setSessionCookie(req, res, token);
      res.json({
        authenticated: true,
        configured: true,
        token,
        expiresAt,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mengatur kode sandi pemilik.';
      const status = msg.includes('sudah dikonfigurasi') ? 403 : 400;
      res.status(status).json({ error: msg });
    }
  });

  router.post('/auth/login', rateLimit('auth', 15, 60_000), (req, res) => {
    const db = loadDb();
    if (!isAuthConfigured(db)) {
      res.status(400).json({
        error: 'Kode sandi pemilik belum diatur. Selesaikan pengaturan awal terlebih dahulu.',
        requiresSetup: true,
      });
      return;
    }

    const passcode = String(req.body?.passcode || '');
    if (!verifyOwnerPasscode(passcode, db)) {
      res.status(401).json({ error: 'Kode sandi salah.' });
      return;
    }

    const { token, expiresAt } = issueSessionToken();
    setSessionCookie(req, res, token);
    res.json({
      authenticated: true,
      configured: true,
      token,
      expiresAt,
    });
  });

  router.post('/auth/logout', (req, res) => {
    const token = extractTokenFromRequest(req);
    revokeSessionToken(token);
    clearSessionCookie(req, res);
    res.json({ authenticated: false });
  });

  // Protect ALL remaining API endpoints for single-user studio owner access
  router.use(requireAuth);

  router.get('/studio/bootstrap', rateLimit('general', 180, 60_000), (_req, res) => {
    const db = loadDb();
    const creditLedger = buildCreditLedgerState(db);
    res.json({
      references: db.references,
      projects: db.projects,
      jobs: db.jobs,
      downloads: db.downloads,
      photoGallery: db.photoGallery ?? [],
      costGuard: db.costGuard,
      creditLedger,
      capabilities: buildCapabilitiesMatrix(db.costGuard),
      modelCatalog: buildModelCatalog(db.costGuard, creditLedger),
      recovery: defaultStorage.getRecoveryStatus(),
      envPasscodeConfigured: isEnvPasscodeConfigured(),
    });
  });

  // Smart AI Director pre-execution routing & credit estimate
  router.post('/director/plan-route', rateLimit('general', 120, 60_000), (req, res) => {
    const studio = (req.body?.studio || 'photo') as StudioTarget;
    const task = (req.body?.task || 'creative-direction') as StudioTaskType;
    const prompt = String(req.body?.prompt || '');
    const selectionMode = (req.body?.selectionMode === 'manual' ? 'manual' : 'smart') as ProviderSelectionMode;
    const manualModelId = req.body?.manualModelId ? String(req.body.manualModelId) : undefined;
    const db = loadDb();
    const creditLedger = buildCreditLedgerState(db);
    const plan = directSmartAI({
      studio,
      task,
      prompt,
      selectionMode,
      manualModelId,
      costGuard: db.costGuard,
      creditLedger,
    });
    res.json({ plan, creditLedger });
  });

  router.get('/media/:folder/:filename', (req, res) => {
    const safePath = resolveSafeMediaPath(req.params.folder, req.params.filename);
    if (!safePath || !fs.existsSync(safePath)) {
      res.status(404).json({ error: 'Berkas tidak ditemukan.' });
      return;
    }
    if (req.query.download === '1') {
      res.download(safePath, path.basename(safePath));
      return;
    }
    res.sendFile(safePath);
  });

  // Central AI Assistant
  router.post('/assistant/chat', rateLimit('ai', 25, 60_000), async (req, res) => {
    const message = String(req.body?.message || '').trim();
    const activeTab = String(req.body?.activeTab || 'photo');
    if (!message) {
      res.status(400).json({ error: 'Pesan tidak boleh kosong.' });
      return;
    }
    try {
      const result = await chatWithAssistant({ message, activeTab });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: formatGeminiError(err) });
    }
  });

  // Creative Director & Storyboard Generator
  router.post('/creative/plan', rateLimit('ai', 25, 60_000), async (req, res) => {
    const prompt = String(req.body?.prompt || '').trim();
    const aspectRatio = (req.body?.aspectRatio || '9:16') as AspectRatioOption;
    const sceneCount = Math.max(2, Math.min(6, Number(req.body?.sceneCount) || 4));
    const selectedReferenceId = req.body?.selectedReferenceId ? String(req.body.selectedReferenceId) : undefined;

    if (!prompt) {
      res.status(400).json({ error: 'Tuliskan ide atau deskripsi konten terlebih dahulu.' });
      return;
    }

    const { job } = createJob({
      title: `Sutradara AI: ${prompt.slice(0, 36)}`,
      type: 'creative-plan',
      capabilityStatus: 'WORKING',
      detail: 'Merancang storyboard, naskah narasi, dan kontinuitas adegan...',
    });

    try {
      const db = loadDb();
      const plan = await generateCreativeDirectorPlan({
        prompt,
        aspectRatio,
        sceneCount,
        selectedReferenceId,
        references: db.references,
      });

      updateJob(job.id, {
        status: 'completed',
        progress: 100,
        detail: `${plan.scenes.length} adegan selesai dirancang.`,
      });

      const dbNow = loadDb();
      res.json({ plan, costGuard: dbNow.costGuard, jobId: job.id });
    } catch (err) {
      const msg = formatGeminiError(err);
      updateJob(job.id, { status: 'failed', progress: 100, error: msg, detail: msg });
      res.status(400).json({ error: msg, jobId: job.id });
    }
  });

  // Prompt Enhancement (Free Gemini 4 Hydrogen)
  router.post('/creative/enhance-prompt', rateLimit('ai', 25, 60_000), async (req, res) => {
    const prompt = String(req.body?.prompt || '').trim();
    if (!prompt) {
      res.status(400).json({ error: 'Tuliskan ide awal terlebih dahulu agar bisa diperjelas.' });
      return;
    }
    try {
      const result = await enhanceCreativePrompt(prompt);
      const dbNow = loadDb();
      res.json({ ...result, costGuard: dbNow.costGuard });
    } catch (err) {
      res.status(400).json({ error: formatGeminiError(err) });
    }
  });

  // Smart Storyboard Revision (preserves user-assigned scene images)
  router.post('/creative/revise-plan', rateLimit('ai', 25, 60_000), async (req, res) => {
    const plan = req.body?.plan as Parameters<typeof reviseCreativePlan>[0]['plan'] | undefined;
    const instruction = String(req.body?.instruction || '').trim();
    if (!plan?.scenes?.length || !instruction) {
      res.status(400).json({ error: 'Storyboard aktif dan instruksi revisi wajib diisi.' });
      return;
    }

    const { job } = createJob({
      title: `Revisi Storyboard: ${instruction.slice(0, 32)}`,
      type: 'creative-plan',
      capabilityStatus: 'WORKING',
      detail: 'Menyesuaikan adegan & naskah sesuai permintaan revisi...',
    });

    try {
      const db = loadDb();
      const revised = await reviseCreativePlan({
        plan,
        instruction,
        references: db.references,
      });
      updateJob(job.id, {
        status: 'completed',
        progress: 100,
        detail: 'Revisi adegan berhasil diterapkan.',
      });
      const dbNow = loadDb();
      res.json({ plan: revised, costGuard: dbNow.costGuard, jobId: job.id });
    } catch (err) {
      const msg = formatGeminiError(err);
      updateJob(job.id, { status: 'failed', progress: 100, error: msg, detail: msg });
      res.status(400).json({ error: msg, jobId: job.id });
    }
  });

  // Per-Scene Image Upload (JPG, PNG, WebP) with magic-byte + FFprobe check
  router.post(
    '/creative/upload-scene-image',
    rateLimit('upload', 20, 60_000),
    upload.single('image'),
    async (req, res) => {
      if (!req.file) {
        res.status(400).json({ error: 'Pilih berkas foto (JPG, PNG, atau WebP) terlebih dahulu.' });
        return;
      }
      try {
        await validateUploadedMedia({
          filePath: req.file.path,
          originalName: req.file.originalname,
          declaredMime: req.file.mimetype,
          allowedMimes: ALLOWED_IMAGE_MIMES,
          kind: 'image',
          maxBytes: MAX_IMAGE_BYTES,
        });
        const filename = path.basename(req.file.path);
        const imageUrl = `/api/media/references/${filename}`;
        res.json({ imageUrl, filename, originalName: req.file.originalname });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Format foto tidak valid atau rusak.',
        });
      }
    }
  );

  // Voice & Narration TTS
  router.post('/creative/voice', rateLimit('ai', 25, 60_000), async (req, res) => {
    const text = String(req.body?.text || '').trim();
    const voiceName = (req.body?.voiceName || 'Kore') as 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr';
    const style = String(req.body?.style || 'Hangat dan jelas');
    const dualSpeaker = Boolean(req.body?.dualSpeaker);

    if (!text) {
      res.status(400).json({ error: 'Naskah narasi suara tidak boleh kosong.' });
      return;
    }

    const { job } = createJob({
      title: 'Sintesis Suara Narasi AI',
      type: 'voice',
      capabilityStatus: 'WORKING',
      detail: 'Menghasilkan audio narasi WAV...',
    });

    try {
      const { wavBuffer, modelUsed } = await generateNarrationAudio({
        text,
        voiceName,
        style,
        dualSpeaker,
      });
      const filename = `narasi_${Date.now()}.wav`;
      const outPath = path.join(MEDIA_FOLDERS.audio, filename);
      fs.writeFileSync(outPath, wavBuffer);

      const audioUrl = `/api/media/audio/${filename}`;
      const asset = registerDownload({
        name: filename,
        kind: 'audio',
        url: audioUrl,
        mimeType: 'audio/wav',
        sizeLabel: formatBytes(wavBuffer.byteLength),
        sourceLabel: `Narasi AI (${modelUsed})`,
      });

      updateJob(job.id, {
        status: 'completed',
        progress: 100,
        detail: 'Audio narasi WAV siap diputar & diunduh.',
        outputUrl: audioUrl,
      });

      const dbNow = loadDb();
      res.json({ audioUrl, asset, modelUsed, costGuard: dbNow.costGuard });
    } catch (err) {
      const msg = formatGeminiError(err);
      updateJob(job.id, { status: 'failed', progress: 100, error: msg, detail: msg });
      res.status(400).json({ error: msg });
    }
  });

  // Speech Recognition (Audio/Video file upload -> Transcript) with magic-byte + FFprobe check
  router.post(
    '/creative/transcribe',
    rateLimit('ai', 20, 60_000),
    upload.single('file'),
    async (req, res) => {
      if (!req.file) {
        res.status(400).json({ error: 'Unggah berkas audio atau video terlebih dahulu.' });
        return;
      }

      const mime = req.file.mimetype;
      const isVideo = ALLOWED_VIDEO_MIMES.has(mime);
      const isAudio = ALLOWED_AUDIO_MIMES.has(mime);
      if (!isVideo && !isAudio) {
        fs.rmSync(req.file.path, { force: true });
        res.status(400).json({ error: 'Format berkas tidak didukung. Gunakan MP3, WAV, WebM, atau MP4.' });
        return;
      }

      try {
        await validateUploadedMedia({
          filePath: req.file.path,
          originalName: req.file.originalname,
          declaredMime: mime,
          allowedMimes: isVideo ? ALLOWED_VIDEO_MIMES : ALLOWED_AUDIO_MIMES,
          kind: isVideo ? 'video' : 'audio',
          maxBytes: isVideo ? MAX_VIDEO_BYTES : MAX_AUDIO_BYTES,
        });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Berkas audio/video tidak valid.',
        });
        return;
      }

      const { job, signal } = createJob({
        title: `Transkrip: ${req.file.originalname}`,
        type: 'transcribe',
        capabilityStatus: 'WORKING',
        detail: 'Mengekstrak audio dan membuat transkrip...',
      });

      let tempMp3: string | null = null;
      try {
        let targetPath = req.file.path;
        let targetMime = mime;
        if (isVideo) {
          tempMp3 = path.join(MEDIA_FOLDERS.temp, `tr_${Date.now()}.mp3`);
          const ok = await extractAudioForTranscription(req.file.path, tempMp3, signal);
          if (!ok) {
            throw new Error('Video ini tidak memiliki trek audio yang dapat ditranskripsi.');
          }
          targetPath = tempMp3;
          targetMime = 'audio/mp3';
        }

        const requestedModelId = req.body?.modelId ? String(req.body.modelId).trim() : '';
        let transcript = '';
        let cues: SubtitleCue[] = [];
        let modelUsed = 'gemini-3.5-transcribe';

        if (requestedModelId === 'deepgram-nova-3') {
          const dg = await transcribeWithDeepgram({ filePath: targetPath });
          transcript = dg.transcript;
          cues = dg.cues;
          modelUsed = dg.modelUsed;
        } else if (requestedModelId === 'groq-whisper-v3-turbo' || (!requestedModelId && isGroqConfigured())) {
          try {
            const gq = await transcribeWithGroqWhisper({ filePath: targetPath });
            transcript = gq.transcript;
            cues = gq.cues;
            modelUsed = gq.modelUsed;
          } catch (groqErr) {
            if (requestedModelId === 'groq-whisper-v3-turbo') {
              throw groqErr;
            }
            const gem = await transcribeAudioFile({ filePath: targetPath, mimeType: targetMime });
            transcript = gem.transcript;
            modelUsed = gem.modelUsed;
          }
        } else {
          const gem = await transcribeAudioFile({ filePath: targetPath, mimeType: targetMime });
          transcript = gem.transcript;
          modelUsed = gem.modelUsed;
        }

        updateJob(job.id, {
          status: 'completed',
          progress: 100,
          detail: 'Transkrip selesai dibuat.',
        });

        const dbNow = loadDb();
        res.json({ transcript, cues, modelUsed, costGuard: dbNow.costGuard });
      } catch (err) {
        const msg = formatGeminiError(err);
        updateJob(job.id, { status: 'failed', progress: 100, error: msg, detail: msg });
        const blocked = isCostGuardBlockMessage(msg);
        res.status(resolveAiErrorHttpStatus(msg)).json({ error: msg, blockedByCostGuard: blocked });
      } finally {
        fs.rmSync(req.file.path, { force: true });
        if (tempMp3) fs.rmSync(tempMp3, { force: true });
      }
    }
  );

  // Render Multi-Scene / Image-to-Video MP4 using local FFmpeg (Ken Burns on still images)
  router.post('/creative/render-video', rateLimit('render', 12, 60_000), async (req, res) => {
    const scenes = (req.body?.scenes || []) as StoryboardScene[];
    const aspectRatio = (req.body?.aspectRatio || '9:16') as AspectRatioOption;
    const voiceAudioUrl = req.body?.voiceAudioUrl ? String(req.body.voiceAudioUrl) : undefined;
    const includeAmbientMusic = Boolean(req.body?.includeAmbientMusic);
    const title = String(req.body?.title || 'Video Studio').slice(0, 48);

    if (!Array.isArray(scenes) || scenes.length === 0) {
      res.status(400).json({ error: 'Minimal harus ada 1 adegan untuk dirender.' });
      return;
    }

    const { job, signal } = createJob({
      title: `Render Video Ken Burns: ${title}`,
      type: 'render-video',
      capabilityStatus: 'WORKING',
      detail: 'Merender video MP4 multi-adegan dengan FFmpeg...',
    });

    const filename = `apocal_video_${Date.now()}.mp4`;
    const outPath = path.join(MEDIA_FOLDERS.exports, filename);

    try {
      let voicePath: string | undefined;
      if (voiceAudioUrl) {
        const m = voiceAudioUrl.match(/^\/api\/media\/audio\/([^/?#]+)$/);
        if (m) {
          const resolved = resolveSafeMediaPath('audio', decodeURIComponent(m[1]));
          if (resolved && fs.existsSync(resolved)) {
            voicePath = resolved;
          }
        }
      }

      const probe = await renderMultiSceneVideo({
        scenes: scenes.slice(0, 8),
        aspectRatio,
        voiceAudioPath: voicePath,
        includeAmbientMusic,
        outputPath: outPath,
        signal,
        onProgress: (percent, detail) => {
          updateJob(job.id, { progress: percent, detail });
        },
      });

      if (isJobCancelled(job.id) || signal.aborted) {
        fs.rmSync(outPath, { force: true });
        res.status(409).json({ error: 'Proses render dibatalkan.' });
        return;
      }

      const stats = fs.statSync(outPath);
      const videoUrl = `/api/media/exports/${filename}`;
      const asset = registerDownload({
        name: filename,
        kind: 'video',
        url: videoUrl,
        mimeType: 'video/mp4',
        sizeLabel: formatBytes(stats.size),
        sourceLabel: 'Video Multi-Adegan Ken Burns (FFmpeg)',
      });

      updateJob(job.id, {
        status: 'completed',
        progress: 100,
        detail: `Video MP4 selesai (${probe.durationSec} detik, ${probe.width}x${probe.height}).`,
        outputUrl: videoUrl,
      });

      res.json({ videoUrl, asset, probe, jobId: job.id });
    } catch (err) {
      fs.rmSync(outPath, { force: true });
      const msg = signal.aborted
        ? 'Proses render dibatalkan oleh pengguna.'
        : err instanceof Error
        ? err.message
        : 'Gagal merender video.';
      updateJob(job.id, {
        status: signal.aborted ? 'cancelled' : 'failed',
        progress: 100,
        error: msg,
        detail: msg,
      });
      res.status(signal.aborted ? 409 : 500).json({ error: msg });
    }
  });

  // Basic Video Editor (Trim + Reframe + Text Overlay using local FFmpeg)
  router.post(
    '/creative/edit-video',
    rateLimit('render', 12, 60_000),
    upload.single('video'),
    async (req, res) => {
      const sourceUrl = req.body?.videoUrl ? String(req.body.videoUrl).trim() : '';
      const aspectRatio = (req.body?.aspectRatio || '9:16') as AspectRatioOption;
      const titleOverlay = req.body?.titleOverlay ? String(req.body.titleOverlay).trim() : '';
      const reqStart = Number(req.body?.startSec ?? 0);
      const reqEnd = Number(req.body?.endSec ?? 10);

      let inputPath: string | null = null;
      if (req.file) {
        try {
          await validateUploadedMedia({
            filePath: req.file.path,
            originalName: req.file.originalname,
            declaredMime: req.file.mimetype,
            allowedMimes: ALLOWED_VIDEO_MIMES,
            kind: 'video',
            maxBytes: MAX_VIDEO_BYTES,
          });
          inputPath = req.file.path;
        } catch (err) {
          res.status(400).json({
            error: err instanceof Error ? err.message : 'Format video tidak valid.',
          });
          return;
        }
      } else if (sourceUrl) {
        inputPath = resolveAssetOrMediaPath(sourceUrl);
      }

      if (!inputPath || !fs.existsSync(inputPath)) {
        res.status(400).json({ error: 'Pilih video sumber atau unggah berkas video untuk disunting.' });
        return;
      }

      const { job, signal } = createJob({
        title: `Editor Video: ${titleOverlay || path.basename(inputPath)}`,
        type: 'video-edit',
        capabilityStatus: 'WORKING',
        detail: 'Memotong dan menyunting video dengan FFmpeg...',
      });

      const outFilename = `edit_${aspectRatio.replace(':', 'x')}_${Date.now()}.mp4`;
      const outPath = path.join(MEDIA_FOLDERS.exports, outFilename);

      try {
        const sourceProbe = await probeMedia(inputPath);
        const clamped = validateClipRangeAgainstProbe(reqStart, reqEnd, sourceProbe.durationSec);

        const outProbe = await renderViralClip({
          inputPath,
          outputPath: outPath,
          startSec: clamped.startSec,
          endSec: clamped.endSec,
          aspectRatio,
          titleOverlay: titleOverlay || undefined,
          signal,
        });

        const stats = fs.statSync(outPath);
        const videoUrl = `/api/media/exports/${outFilename}`;
        const asset = registerDownload({
          name: outFilename,
          kind: 'video',
          url: videoUrl,
          mimeType: 'video/mp4',
          sizeLabel: formatBytes(stats.size),
          sourceLabel: `Editor Video (${aspectRatio})`,
        });

        updateJob(job.id, {
          status: 'completed',
          progress: 100,
          detail: `Video hasil suntingan siap (${outProbe.durationSec} detik).`,
          outputUrl: videoUrl,
        });

        res.json({ videoUrl, asset, probe: outProbe, jobId: job.id });
      } catch (err) {
        fs.rmSync(outPath, { force: true });
        const msg = err instanceof Error ? err.message : 'Gagal menyunting video.';
        const isValidationErr = msg.includes('Waktu') || msg.includes('Rentang');
        updateJob(job.id, {
          status: signal.aborted ? 'cancelled' : 'failed',
          progress: 100,
          error: msg,
          detail: msg,
        });
        res.status(isValidationErr ? 400 : 500).json({ error: msg });
      } finally {
        if (req.file) {
          fs.rmSync(req.file.path, { force: true });
        }
      }
    }
  );

  // Save browser-edited canvas PNG/JPG asset to Download Center & Reference Library
  router.post('/creative/save-canvas-asset', rateLimit('upload', 20, 60_000), async (req, res) => {
    const dataUrl = String(req.body?.dataUrl || '');
    const name = String(req.body?.name || `desain_${Date.now()}.png`).replace(/[^a-zA-Z0-9._-]/g, '_');
    const sourceLabel = String(req.body?.sourceLabel || 'Editor Gambar Lokal');

    const match = dataUrl.match(/^data:image\/(png|jpeg|jpg);base64,([A-Za-z0-9+/=]+)$/);
    if (!match) {
      res.status(400).json({ error: 'Format gambar kanvas tidak valid.' });
      return;
    }

    const buffer = Buffer.from(match[2], 'base64');
    if (buffer.byteLength === 0 || buffer.byteLength > 15 * 1024 * 1024) {
      res.status(400).json({ error: 'Ukuran gambar kanvas tidak valid (maksimal 15 MB).' });
      return;
    }

    const signature = inspectBufferSignature(buffer);
    if (signature !== 'png' && signature !== 'jpeg') {
      res.status(400).json({ error: 'Isi biner gambar kanvas tidak valid.' });
      return;
    }

    const ext = signature === 'png' ? '.png' : '.jpg';
    const safeFile = `${path.basename(name, path.extname(name))}_${Date.now()}${ext}`;
    const outPath = path.join(MEDIA_FOLDERS.thumbnails, safeFile);
    fs.writeFileSync(outPath, buffer);

    const url = `/api/media/thumbnails/${safeFile}`;
    const asset = registerDownload({
      name: safeFile,
      kind: 'image',
      url,
      mimeType: ext === '.png' ? 'image/png' : 'image/jpeg',
      sizeLabel: formatBytes(buffer.byteLength),
      sourceLabel,
    });
    res.json({ url, asset });
  });

  // Foto Studio: Save browser Canvas PNG/JPG into Download Center AND Photo Gallery (version history)
  router.post('/photo/save-gallery', rateLimit('upload', 25, 60_000), async (req, res) => {
    const dataUrl = String(req.body?.dataUrl || '');
    const title = String(req.body?.title || 'Foto Studio').trim().slice(0, 80);
    const promptText = String(req.body?.prompt || title).trim().slice(0, 500);
    const mode = (req.body?.mode || 'edit-image') as PhotoToolMode;
    const aspectRatio = (req.body?.aspectRatio || '9:16') as AspectRatioOption;
    const sourceImageUrl = req.body?.sourceImageUrl ? String(req.body.sourceImageUrl) : undefined;
    const parentId = req.body?.parentId ? String(req.body.parentId) : undefined;
    const referenceIds = Array.isArray(req.body?.referenceIds)
      ? req.body.referenceIds.map(String)
      : [];

    const match = dataUrl.match(/^data:image\/(png|jpeg|jpg);base64,([A-Za-z0-9+/=]+)$/);
    if (!match) {
      res.status(400).json({ error: 'Format gambar kanvas tidak valid.' });
      return;
    }
    const buffer = Buffer.from(match[2], 'base64');
    if (buffer.byteLength === 0 || buffer.byteLength > 15 * 1024 * 1024) {
      res.status(400).json({ error: 'Ukuran gambar kanvas tidak valid (maksimal 15 MB).' });
      return;
    }
    const signature = inspectBufferSignature(buffer);
    if (signature !== 'png' && signature !== 'jpeg') {
      res.status(400).json({ error: 'Isi biner gambar kanvas tidak valid.' });
      return;
    }

    const ext = signature === 'png' ? '.png' : '.jpg';
    const safeFile = `foto_kanvas_${aspectRatio.replace(':', 'x')}_${Date.now()}${ext}`;
    const outPath = path.join(MEDIA_FOLDERS.thumbnails, safeFile);
    fs.writeFileSync(outPath, buffer);
    const url = `/api/media/thumbnails/${safeFile}`;

    const dbBefore = loadDb();
    const rootId = parentId || undefined;
    const maxVersion = (dbBefore.photoGallery ?? [])
      .filter((p) => rootId && (p.id === rootId || p.parentId === rootId))
      .reduce((max, p) => Math.max(max, p.version), 0);

    const photoItem = addPhotoGalleryItem({
      title: title || 'Edit Foto Lokal',
      prompt: promptText,
      mode,
      aspectRatio,
      imageUrl: url,
      sourceImageUrl,
      referenceIds,
      modelUsed: 'html5-canvas-compositor',
      providerName: 'HTML5 Canvas Lokal (Rp 0)',
      isLocalProcessing: true,
      parentId: rootId,
      version: rootId ? maxVersion + 1 : 1,
    });

    const asset = registerDownload({
      name: safeFile,
      kind: 'image',
      url,
      mimeType: ext === '.png' ? 'image/png' : 'image/jpeg',
      sizeLabel: formatBytes(buffer.byteLength),
      sourceLabel: `Foto Studio (${mode})`,
      studio: 'photo',
    });

    res.json({ url, photoItem, asset });
  });

  // Foto Studio: Cost-Guarded Generative Image Processing (Text-to-Image, I2I, Edit, Variation, Style Transfer)
  router.post('/photo/process', rateLimit('ai', 15, 60_000), async (req, res) => {
    const prompt = String(req.body?.prompt || '').trim();
    const mode = (req.body?.mode || 'text-to-image') as PhotoToolMode;
    const aspectRatio = (req.body?.aspectRatio || '1:1') as AspectRatioOption;
    const modelId = req.body?.modelId ? String(req.body.modelId) : 'gemini-3.1-flash-lite-image';
    const referenceIds = Array.isArray(req.body?.referenceIds) ? req.body.referenceIds.map(String) : [];
    const sourceImageUrl = req.body?.sourceImageUrl ? String(req.body.sourceImageUrl) : undefined;
    const parentId = req.body?.parentId ? String(req.body.parentId) : undefined;
    const title = String(req.body?.title || prompt.slice(0, 48) || 'Foto AI').trim();

    if (!prompt) {
      res.status(400).json({ error: 'Prompt Foto Studio tidak boleh kosong.' });
      return;
    }

    const db = loadDb();
    const refUrls: string[] = [];
    if (sourceImageUrl) {
      refUrls.push(sourceImageUrl);
    }
    for (const rid of referenceIds) {
      const found = db.references.find((r) => r.id === rid);
      if (found && !refUrls.includes(found.imageUrl)) {
        refUrls.push(found.imageUrl);
      }
    }

    const modeHintMap: Record<PhotoToolMode, string> = {
      'text-to-image': '',
      'image-to-image': 'Transformasikan gambar referensi sesuai instruksi dengan tetap menjaga subjek utama: ',
      'edit-image': 'Lakukan penyuntingan terarah pada gambar terlampir tanpa merusak bagian lain: ',
      'remove-bg': 'Hapus atau bersihkan latar belakang gambar menjadi latar polos bersih sambil mempertahankan subjek utama secara presisi: ',
      'remove-object': 'Hapus objek pengganggu yang diminta pada gambar dan isi area secara natural: ',
      upscale: 'Tingkatkan ketajaman dan detail gambar dengan mempertahankan komposisi asli: ',
      restore: 'Restorasi kualitas foto agar lebih jernih, seimbang pencahayaannya, dan bebas buram: ',
      'style-transfer': 'Terapkan gaya visual yang diminta sambil mempertahankan struktur subjek referensi: ',
      'poster-thumbnail': 'Buat komposisi poster atau thumbnail visual yang kontras, bersih, dan menarik perhatian: ',
      variation: 'Buat variasi komposisi dan pencahayaan baru dengan menjaga identitas karakter/produk referensi: ',
    };
    const effectivePrompt = `${modeHintMap[mode] || ''}${prompt}`;

    const isCfModel = modelId === 'cloudflare-flux-1-schnell';
    const isFalModel =
      modelId === 'fal-flux-2-pro' ||
      modelId === 'fal-flux-kontext' ||
      modelId === 'fal-bria-rmbg' ||
      modelId === 'fal-aurasr';
    const isBflModel = modelId === 'bfl-flux-2-pro';

    const modelReady = isCfModel
      ? isCloudflareConfigured()
      : isFalModel
      ? db.costGuard.allowPaidModels && isFalConfigured()
      : isBflModel
      ? db.costGuard.allowPaidModels && isBflConfigured()
      : db.costGuard.allowPaidModels && db.costGuard.geminiKeyConfigured;

    const { job } = createJob({
      title: `Foto AI (${mode}): ${title.slice(0, 32)}`,
      type: 'photo-gen',
      studio: 'photo',
      modelUsed: modelId,
      capabilityStatus: modelReady ? 'WORKING' : 'NEEDS_CONFIGURATION',
      detail: `Memproses gambar lewat ${modelId}...`,
    });

    try {
      let buffer: Buffer;
      let mimeType: string;
      let modelUsed: string;
      let providerName: string;

      if (isCfModel) {
        if (refUrls.length > 0 && mode !== 'text-to-image') {
          throw new Error(
            'FLUX.1 Schnell (Cloudflare Rp 0) hanya mendukung Text to Image. Untuk edit foto/hapus latar, gunakan Kanvas Lokal Rp 0 atau aktifkan model fal.ai Pro di Pengaturan.'
          );
        }
        const cf = await generateCloudflareFluxImage({
          prompt: effectivePrompt,
          aspectRatio,
        });
        buffer = cf.buffer;
        mimeType = cf.mimeType;
        modelUsed = cf.modelUsed;
        providerName = 'Cloudflare Workers AI (Gratis Harian)';
      } else if (isFalModel) {
        const falOut = await generateFalPhoto({
          modelId,
          mode,
          prompt: effectivePrompt,
          aspectRatio,
          referenceImageUrls: refUrls,
        });
        buffer = falOut.buffer;
        mimeType = falOut.mimeType;
        modelUsed = falOut.modelUsed;
        providerName = falOut.providerName;
      } else if (isBflModel) {
        const bflOut = await generateBflPhoto({
          prompt: effectivePrompt,
          aspectRatio,
        });
        buffer = bflOut.buffer;
        mimeType = bflOut.mimeType;
        modelUsed = bflOut.modelUsed;
        providerName = bflOut.providerName;
      } else {
        const gem = await generatePaidAiImage({
          prompt: effectivePrompt,
          aspectRatio,
          modelId,
          referenceImageUrls: refUrls,
        });
        buffer = Buffer.from(gem.base64Data, 'base64');
        mimeType = gem.mimeType;
        modelUsed = gem.modelUsed;
        providerName = 'Google Gemini API (Berbayar)';
      }

      const sig = inspectBufferSignature(buffer);
      if (sig !== 'png' && sig !== 'jpeg' && sig !== 'webp') {
        throw new Error(`Hasil gambar bukan format JPG/PNG/WebP yang valid (signature: ${sig}).`);
      }
      const ext = sig === 'png' ? '.png' : sig === 'webp' ? '.webp' : '.jpg';
      const filename = `ai_foto_${Date.now()}${ext}`;
      const outPath = path.join(MEDIA_FOLDERS.references, filename);
      fs.writeFileSync(outPath, buffer);
      const imageUrl = `/api/media/references/${filename}`;

      const dbNow = loadDb();
      const rootId = parentId || undefined;
      const maxVersion = (dbNow.photoGallery ?? [])
        .filter((p) => rootId && (p.id === rootId || p.parentId === rootId))
        .reduce((max, p) => Math.max(max, p.version), 0);

      const photoItem = addPhotoGalleryItem({
        title,
        prompt,
        mode,
        aspectRatio,
        imageUrl,
        sourceImageUrl,
        referenceIds,
        modelUsed,
        providerName,
        isLocalProcessing: false,
        parentId: rootId,
        version: rootId ? maxVersion + 1 : 1,
      });

      const asset = registerDownload({
        name: filename,
        kind: 'image',
        url: imageUrl,
        mimeType,
        sizeLabel: formatBytes(buffer.byteLength),
        sourceLabel: `Foto AI (${modelUsed})`,
        studio: 'photo',
      });

      updateJob(job.id, {
        status: 'completed',
        progress: 100,
        detail: `Gambar selesai dibuat menggunakan ${modelUsed}.`,
        outputUrl: imageUrl,
      });

      const latestDb = loadDb();
      const creditLedger = buildCreditLedgerState(latestDb);
      res.json({
        photoItem,
        asset,
        costGuard: latestDb.costGuard,
        creditLedger,
        jobId: job.id,
      });
    } catch (err) {
      const msg = formatGeminiError(err);
      updateJob(job.id, { status: 'failed', progress: 100, error: msg, detail: msg });
      const blocked = isCostGuardBlockMessage(msg);
      res.status(resolveAiErrorHttpStatus(msg)).json({
        error: msg,
        blockedByCostGuard: blocked,
        jobId: job.id,
      });
    }
  });

  router.delete('/photo/gallery/:id', (req, res) => {
    const ok = deletePhotoGalleryItem(req.params.id);
    const db = loadDb();
    res.json({ ok, photoGallery: db.photoGallery ?? [] });
  });

  // Gated Paid Adapters (blocked by Cost Guard unless explicitly unlocked)
  router.post('/creative/generate-image', rateLimit('ai', 15, 60_000), async (req, res) => {
    const prompt = String(req.body?.prompt || '').trim();
    const aspectRatio = (req.body?.aspectRatio || '1:1') as AspectRatioOption;
    const modelId = req.body?.modelId ? String(req.body.modelId) : undefined;
    const referenceImageUrls = Array.isArray(req.body?.referenceImageUrls)
      ? req.body.referenceImageUrls.map(String)
      : undefined;
    if (!prompt) {
      res.status(400).json({ error: 'Prompt gambar tidak boleh kosong.' });
      return;
    }
    try {
      const { base64Data, mimeType, modelUsed } = await generatePaidAiImage({
        prompt,
        aspectRatio,
        modelId,
        referenceImageUrls,
      });
      const buffer = Buffer.from(base64Data, 'base64');
      const sig = inspectBufferSignature(buffer);
      const ext = sig === 'png' ? '.png' : '.jpg';
      const filename = `ai_img_${Date.now()}${ext}`;
      const outPath = path.join(MEDIA_FOLDERS.references, filename);
      fs.writeFileSync(outPath, buffer);
      const imageUrl = `/api/media/references/${filename}`;
      const asset = registerDownload({
        name: filename,
        kind: 'image',
        url: imageUrl,
        mimeType,
        sizeLabel: formatBytes(buffer.byteLength),
        sourceLabel: `${modelUsed} (Berbayar)`,
        studio: 'photo',
      });
      res.json({ imageUrl, asset, modelUsed });
    } catch (err) {
      const msg = formatGeminiError(err);
      const blocked = isCostGuardBlockMessage(msg);
      res.status(resolveAiErrorHttpStatus(msg)).json({ error: msg, blockedByCostGuard: blocked });
    }
  });

  router.post('/creative/generate-music', rateLimit('ai', 15, 60_000), async (req, res) => {
    const prompt = String(req.body?.prompt || '').trim();
    if (!prompt) {
      res.status(400).json({ error: 'Prompt musik tidak boleh kosong.' });
      return;
    }
    try {
      const { audioBuffer, mimeType, lyrics } = await generatePaidLyriaMusic({ prompt });
      const ext = mimeType.includes('wav') ? '.wav' : '.mp3';
      const filename = `lyria_music_${Date.now()}${ext}`;
      const outPath = path.join(MEDIA_FOLDERS.audio, filename);
      fs.writeFileSync(outPath, audioBuffer);
      const audioUrl = `/api/media/audio/${filename}`;
      const asset = registerDownload({
        name: filename,
        kind: 'audio',
        url: audioUrl,
        mimeType,
        sizeLabel: formatBytes(audioBuffer.byteLength),
        sourceLabel: 'Lyria Music AI (Berbayar)',
      });
      res.json({ audioUrl, lyrics, asset });
    } catch (err) {
      const msg = formatGeminiError(err);
      const blocked = isCostGuardBlockMessage(msg);
      res.status(resolveAiErrorHttpStatus(msg)).json({ error: msg, blockedByCostGuard: blocked });
    }
  });

  // Cost-Guarded Generative Video AI (fal.ai Hailuo / Wan 2.5)
  router.post('/creative/generate-video', rateLimit('ai', 10, 60_000), async (req, res) => {
    const prompt = String(req.body?.prompt || '').trim();
    const aspectRatio = (req.body?.aspectRatio || '9:16') as AspectRatioOption;
    const modelId = req.body?.modelId === 'fal-wan-video' ? 'fal-wan-video' : 'fal-hailuo-video';
    const referenceImageUrl = req.body?.referenceImageUrl ? String(req.body.referenceImageUrl).trim() : undefined;

    if (!prompt) {
      res.status(400).json({ error: 'Prompt video AI tidak boleh kosong.' });
      return;
    }

    const dbBefore = loadDb();
    const { job, signal } = createJob({
      title: `Video AI (${modelId}): ${prompt.slice(0, 32)}`,
      type: 'video-gen',
      studio: 'video',
      modelUsed: modelId,
      capabilityStatus: dbBefore.costGuard.allowPaidModels && isFalConfigured() ? 'WORKING' : 'NEEDS_CONFIGURATION',
      detail: 'Memvalidasi Free Guard & mengirim permintaan video generatif...',
    });

    const filename = `ai_vid_${Date.now()}.mp4`;
    const outPath = path.join(MEDIA_FOLDERS.exports, filename);

    try {
      const { buffer, modelUsed } = await generateFalAiVideo({
        modelId,
        prompt,
        aspectRatio,
        referenceImageUrl,
        signal,
      });

      fs.writeFileSync(outPath, buffer);
      const probe = await validateRenderedVideo(outPath);
      if (!probe.width || probe.width <= 0 || !probe.durationSec || probe.durationSec <= 0) {
        throw new Error('Video hasil dari provider tidak valid atau korup.');
      }

      const videoUrl = `/api/media/exports/${filename}`;
      const asset = registerDownload({
        name: filename,
        kind: 'video',
        url: videoUrl,
        mimeType: 'video/mp4',
        sizeLabel: formatBytes(buffer.byteLength),
        sourceLabel: `Video AI Generatif (${modelUsed})`,
        studio: 'video',
      });

      updateJob(job.id, {
        status: 'completed',
        progress: 100,
        detail: `Video AI selesai (${probe.durationSec} detik, ${probe.width}x${probe.height}).`,
        outputUrl: videoUrl,
      });

      const dbNow = loadDb();
      res.json({
        videoUrl,
        asset,
        probe,
        modelUsed,
        costGuard: dbNow.costGuard,
        creditLedger: buildCreditLedgerState(dbNow),
        jobId: job.id,
      });
    } catch (err) {
      if (fs.existsSync(outPath)) {
        fs.rmSync(outPath, { force: true });
      }
      const msg = formatGeminiError(err);
      updateJob(job.id, {
        status: signal.aborted ? 'cancelled' : 'failed',
        progress: 100,
        error: msg,
        detail: msg,
      });
      const blocked = isCostGuardBlockMessage(msg);
      res.status(resolveAiErrorHttpStatus(msg, signal.aborted)).json({
        error: msg,
        blockedByCostGuard: blocked,
        jobId: job.id,
      });
    }
  });

  // Viral Clip Studio: Upload video (magic-byte + FFprobe verified)
  router.post(
    '/viral/upload',
    rateLimit('upload', 20, 60_000),
    upload.single('video'),
    async (req, res) => {
      if (!req.file) {
        res.status(400).json({ error: 'Pilih berkas video MP4, WebM, atau MOV.' });
        return;
      }
      try {
        await validateUploadedMedia({
          filePath: req.file.path,
          originalName: req.file.originalname,
          declaredMime: req.file.mimetype,
          allowedMimes: ALLOWED_VIDEO_MIMES,
          kind: 'video',
          maxBytes: MAX_VIDEO_BYTES,
        });
        const probe = await probeMedia(req.file.path);
        const loudness = probe.hasAudio ? await analyzeAudioLoudness(req.file.path) : undefined;
        const filename = path.basename(req.file.path);
        const info: UploadedVideoInfo = {
          id: `vid_${crypto.randomBytes(4).toString('hex')}`,
          filename,
          originalName: req.file.originalname,
          url: `/api/media/uploads/${filename}`,
          durationSec: probe.durationSec,
          width: probe.width,
          height: probe.height,
          fps: probe.fps,
          hasAudio: probe.hasAudio,
          sizeBytes: req.file.size,
          meanVolumeDb: loudness?.meanVolumeDb,
          maxVolumeDb: loudness?.maxVolumeDb,
          audioRecommendation: loudness?.recommendation,
          isDemoSample: false,
          uploadedAt: new Date().toISOString(),
        };
        res.json({ videoInfo: info });
      } catch (err) {
        fs.rmSync(req.file.path, { force: true });
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Gagal membaca metadata video.',
        });
      }
    }
  );

  // Viral Clip Studio: Generate genuine MP4 sample video via FFmpeg (labeled DEMO)
  router.post('/viral/demo-sample', rateLimit('render', 12, 60_000), async (_req, res) => {
    try {
      const filename = `contoh_viral_demo_${Date.now()}.mp4`;
      const outPath = path.join(MEDIA_FOLDERS.uploads, filename);
      await createDemoSampleVideo(outPath);
      const probe = await probeMedia(outPath);
      const loudness = await analyzeAudioLoudness(outPath);
      const stats = fs.statSync(outPath);

      const info: UploadedVideoInfo = {
        id: `vid_demo_${crypto.randomBytes(3).toString('hex')}`,
        filename,
        originalName: 'Contoh_Video_Edukasi_Konten.mp4 (DEMO)',
        url: `/api/media/uploads/${filename}`,
        durationSec: probe.durationSec,
        width: probe.width,
        height: probe.height,
        fps: probe.fps,
        hasAudio: probe.hasAudio,
        sizeBytes: stats.size,
        meanVolumeDb: loudness.meanVolumeDb,
        maxVolumeDb: loudness.maxVolumeDb,
        audioRecommendation: loudness.recommendation,
        isDemoSample: true,
        uploadedAt: new Date().toISOString(),
      };
      res.json({ videoInfo: info });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal membuat video contoh.' });
    }
  });

  // Viral Clip Studio: Video Understanding (NEVER trusts browser durationSec or hasAudio!)
  router.post('/viral/analyze', rateLimit('ai', 20, 60_000), async (req, res) => {
    const clientVideo = req.body?.videoInfo as Partial<UploadedVideoInfo> | undefined;
    const filename = String(clientVideo?.filename || req.body?.filename || '').trim();
    if (!filename) {
      res.status(400).json({ error: 'Unggah atau muat video terlebih dahulu.' });
      return;
    }

    const videoPath = resolveSafeMediaPath('uploads', filename);
    if (!videoPath || !fs.existsSync(videoPath)) {
      res.status(404).json({ error: 'Berkas video sumber tidak ditemukan di server.' });
      return;
    }

    let realProbe;
    try {
      realProbe = await probeMedia(videoPath);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Gagal memvalidasi berkas video dengan FFprobe.',
      });
      return;
    }

    const safeTitle = String(clientVideo?.originalName || filename).slice(0, 120);
    const videoId = String(clientVideo?.id || `vid_${crypto.randomBytes(4).toString('hex')}`);

    const { job, signal } = createJob({
      title: `Analisis Klip Viral: ${safeTitle}`,
      type: 'viral-analyze',
      capabilityStatus: 'WORKING',
      detail: 'Mengekstrak frame kunci dan audio untuk analisis AI...',
    });

    const tempFiles: string[] = [];
    try {
      const loudness = realProbe.hasAudio ? await analyzeAudioLoudness(videoPath) : undefined;
      const frameTimes = [0.1, 0.35, 0.6, 0.85].map((ratio) => {
        const raw = realProbe.durationSec * ratio;
        return Math.min(Math.max(0.1, Number(raw.toFixed(2))), Math.max(0.15, realProbe.durationSec - 0.1));
      });
      const framePaths: Array<{ timeSec: number; path: string }> = [];
      for (let i = 0; i < frameTimes.length; i++) {
        if (signal.aborted) throw new Error('Analisis dibatalkan.');
        const framePath = path.join(MEDIA_FOLDERS.temp, `frame_${Date.now()}_${i}.jpg`);
        tempFiles.push(framePath);
        await extractFrameThumbnail(videoPath, frameTimes[i], framePath, signal);
        framePaths.push({ timeSec: frameTimes[i], path: framePath });
      }

      const sttModelId = req.body?.sttModelId ? String(req.body.sttModelId).trim() : '';
      let transcript = '';
      let transcriptCues: SubtitleCue[] = [];

      if (realProbe.hasAudio) {
        updateJob(job.id, { progress: 40, detail: 'Mentranskripsi suara dari video...' });
        const audioPath = path.join(MEDIA_FOLDERS.temp, `vaudio_${Date.now()}.mp3`);
        tempFiles.push(audioPath);
        const extracted = await extractAudioForTranscription(videoPath, audioPath, signal);
        if (extracted) {
          if (sttModelId === 'deepgram-nova-3') {
            const dg = await transcribeWithDeepgram({
              filePath: audioPath,
              maxDurationSec: realProbe.durationSec,
            });
            transcript = dg.transcript;
            transcriptCues = dg.cues;
          } else if (sttModelId === 'groq-whisper-v3-turbo' || (!sttModelId && isGroqConfigured())) {
            try {
              const gq = await transcribeWithGroqWhisper({
                filePath: audioPath,
                maxDurationSec: realProbe.durationSec,
              });
              transcript = gq.transcript;
              transcriptCues = gq.cues;
            } catch (groqErr) {
              if (sttModelId === 'groq-whisper-v3-turbo') {
                throw groqErr;
              }
              try {
                const tr = await transcribeAudioFile({ filePath: audioPath, mimeType: 'audio/mp3' });
                transcript = tr.transcript;
              } catch {
                // Continue with visual frame analysis if audio has no speech
              }
            }
          } else {
            try {
              const tr = await transcribeAudioFile({ filePath: audioPath, mimeType: 'audio/mp3' });
              transcript = tr.transcript;
            } catch {
              // Continue with visual frame analysis if audio has no speech
            }
          }
        }
      }

      updateJob(job.id, { progress: 70, detail: 'Mendeteksi momen lucu, emosional, mengejutkan & informatif...' });

      const aiResult = await analyzeVideoForViralClips({
        durationSec: realProbe.durationSec,
        transcript,
        transcriptCues,
        frameJpgPaths: framePaths,
        videoTitle: safeTitle,
      });

      const clampedMoments = aiResult.moments.map((m) => {
        const clamped = clampClipWindow(m.startSec, m.endSec, realProbe.durationSec);
        return { ...m, startSec: clamped.startSec, endSec: clamped.endSec };
      });
      const candidates = rankClipCandidates(clampedMoments, safeTitle);
      const analysis: ViralAnalysis = {
        id: `ana_${Date.now()}`,
        videoId,
        transcript:
          transcript ||
          aiResult.cues.map((c) => c.text).join(' ') ||
          'Analisis berdasarkan frame visual dan struktur adegan.',
        cues: aiResult.cues,
        moments: clampedMoments,
        candidates,
        hookSuggestions: aiResult.hookSuggestions,
        titleSuggestions: aiResult.titleSuggestions,
        captionSuggestions: aiResult.captionSuggestions,
        audioSummary: loudness?.recommendation || 'Audio siap diproses.',
        modelUsed: aiResult.modelUsed,
        capabilityStatus: 'WORKING',
        createdAt: new Date().toISOString(),
      };

      updateJob(job.id, {
        status: 'completed',
        progress: 100,
        detail: `${candidates.length} kandidat klip ditemukan & diurutkan (durasi sumber ${realProbe.durationSec}s).`,
      });

      const dbNow = loadDb();
      res.json({
        analysis,
        authoritativeProbe: realProbe,
        costGuard: dbNow.costGuard,
        jobId: job.id,
      });
    } catch (err) {
      const msg = formatGeminiError(err);
      updateJob(job.id, { status: 'failed', progress: 100, error: msg, detail: msg });
      const blocked = isCostGuardBlockMessage(msg);
      res.status(resolveAiErrorHttpStatus(msg)).json({ error: msg, blockedByCostGuard: blocked, jobId: job.id });
    } finally {
      for (const f of tempFiles) {
        fs.rmSync(f, { force: true });
      }
    }
  });

  // Viral Clip Studio: Batch Clip Processing (Authoritative FFprobe duration validation)
  router.post('/viral/export-batch', rateLimit('render', 12, 60_000), async (req, res) => {
    const clientVideo = req.body?.videoInfo as Partial<UploadedVideoInfo> | undefined;
    const filename = String(clientVideo?.filename || req.body?.filename || '').trim();
    const candidates = req.body?.candidates as ClipCandidate[] | undefined;
    const cues = Array.isArray(req.body?.cues) ? (req.body.cues as SubtitleCue[]) : [];
    const aspectRatio = (req.body?.aspectRatio || '9:16') as AspectRatioOption;
    const burnSubtitles = Boolean(req.body?.burnSubtitles);

    if (!filename || !Array.isArray(candidates) || candidates.length === 0) {
      res.status(400).json({ error: 'Pilih minimal 1 kandidat klip untuk diekspor.' });
      return;
    }

    if (candidates.length > 6) {
      res.status(400).json({ error: 'Maksimal 6 kandidat klip dapat diekspor dalam satu batch.' });
      return;
    }

    const videoPath = resolveSafeMediaPath('uploads', filename);
    if (!videoPath || !fs.existsSync(videoPath)) {
      res.status(404).json({ error: 'Video sumber tidak ditemukan.' });
      return;
    }

    let realProbe;
    try {
      realProbe = await probeMedia(videoPath);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Gagal memeriksa metadata video sumber.',
      });
      return;
    }

    const validatedWindows: Array<{ startSec: number; endSec: number; durationSec: number }> = [];
    try {
      for (const cand of candidates) {
        if (!cand?.moment) {
          throw new Error('Struktur kandidat klip tidak valid.');
        }
        validatedWindows.push(
          validateClipRangeAgainstProbe(cand.moment.startSec, cand.moment.endSec, realProbe.durationSec)
        );
      }
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Rentang klip tidak valid.',
        authoritativeDurationSec: realProbe.durationSec,
      });
      return;
    }

    const { job, signal } = createJob({
      title: `Ekspor Batch ${candidates.length} Klip (${aspectRatio})`,
      type: 'viral-export',
      capabilityStatus: 'WORKING',
      detail: 'Memotong klip, pembingkaian vertikal, dan membakar subtitle...',
    });

    const exportedCandidates: ClipCandidate[] = [];
    const tempFilesToCleanOnAbort: string[] = [];

    try {
      for (let i = 0; i < candidates.length; i++) {
        if (isJobCancelled(job.id) || signal.aborted) {
          for (const p of tempFilesToCleanOnAbort) fs.rmSync(p, { force: true });
          res.status(409).json({ error: 'Ekspor batch dibatalkan.' });
          return;
        }

        const cand = candidates[i];
        const clamped = validatedWindows[i];

        const srtText = cuesToSrt(cues, clamped.startSec);
        const srtFilename = `klip_${cand.rank}_${Date.now()}_${i}.srt`;
        const srtOutPath = path.join(MEDIA_FOLDERS.exports, srtFilename);
        let srtForBurn: string | undefined;

        if (srtText.trim().length > 0) {
          fs.writeFileSync(srtOutPath, srtText, 'utf-8');
          registerDownload({
            name: srtFilename,
            kind: 'subtitle',
            url: `/api/media/exports/${srtFilename}`,
            mimeType: 'application/x-subrip',
            sizeLabel: formatBytes(Buffer.byteLength(srtText)),
            sourceLabel: `Subtitle Klip #${cand.rank}`,
          });
          if (burnSubtitles) {
            srtForBurn = srtOutPath;
          }
        }

        const clipFilename = `klip_${cand.rank}_${aspectRatio.replace(':', 'x')}_${Date.now()}_${i}.mp4`;
        const clipOutPath = path.join(MEDIA_FOLDERS.exports, clipFilename);
        tempFilesToCleanOnAbort.push(clipOutPath);

        const outProbe = await renderViralClip({
          inputPath: videoPath,
          outputPath: clipOutPath,
          startSec: clamped.startSec,
          endSec: clamped.endSec,
          aspectRatio,
          srtPath: srtForBurn,
          titleOverlay: cand.recommendedTitle,
          signal,
        });

        // Double-check rendered duration never exceeds source duration (with 0.5s mux tolerance)
        if (outProbe.durationSec > realProbe.durationSec + 0.5) {
          fs.rmSync(clipOutPath, { force: true });
          throw new Error('Hasil klip melebihi durasi video sumber.');
        }

        const thumbFilename = `thumb_klip_${cand.rank}_${Date.now()}_${i}.jpg`;
        const thumbOutPath = path.join(MEDIA_FOLDERS.thumbnails, thumbFilename);
        const thumbTime = Math.min(
          Math.max(0.1, clamped.startSec + clamped.durationSec * 0.4),
          Math.max(0.1, realProbe.durationSec - 0.1)
        );
        await extractFrameThumbnail(videoPath, thumbTime, thumbOutPath, signal);

        const clipStats = fs.statSync(clipOutPath);
        const clipUrl = `/api/media/exports/${clipFilename}`;
        const thumbUrl = `/api/media/thumbnails/${thumbFilename}`;

        registerDownload({
          name: clipFilename,
          kind: 'video',
          url: clipUrl,
          mimeType: 'video/mp4',
          sizeLabel: formatBytes(clipStats.size),
          sourceLabel: `Klip Viral #${cand.rank} (${aspectRatio})`,
        });

        registerDownload({
          name: thumbFilename,
          kind: 'image',
          url: thumbUrl,
          mimeType: 'image/jpeg',
          sizeLabel: formatBytes(fs.statSync(thumbOutPath).size),
          sourceLabel: `Thumbnail Klip #${cand.rank}`,
        });

        exportedCandidates.push({
          ...cand,
          moment: {
            ...cand.moment,
            startSec: clamped.startSec,
            endSec: clamped.endSec,
          },
          exportedUrl: clipUrl,
          thumbnailUrl: thumbUrl,
          srtUrl: srtText.trim() ? `/api/media/exports/${srtFilename}` : undefined,
        });

        updateJob(job.id, {
          progress: Math.round(((i + 1) / candidates.length) * 95),
          detail: `Selesai mengekspor klip ${i + 1} dari ${candidates.length}...`,
        });
      }

      updateJob(job.id, {
        status: 'completed',
        progress: 100,
        detail: `${exportedCandidates.length} klip siap diputar & diunduh.`,
        outputUrl: exportedCandidates[0]?.exportedUrl,
      });

      const dbNow = loadDb();
      res.json({
        exportedCandidates,
        authoritativeProbe: realProbe,
        downloads: dbNow.downloads,
        jobId: job.id,
      });
    } catch (err) {
      const msg = signal.aborted
        ? 'Ekspor batch dibatalkan.'
        : err instanceof Error
        ? err.message
        : 'Gagal mengekspor klip.';
      updateJob(job.id, {
        status: signal.aborted ? 'cancelled' : 'failed',
        progress: 100,
        error: msg,
        detail: msg,
      });
      res.status(signal.aborted ? 409 : 500).json({ error: msg });
    }
  });

  // Extract single frame thumbnail for Thumbnail Creator (validated via FFprobe duration)
  router.post('/viral/thumbnail', rateLimit('render', 20, 60_000), async (req, res) => {
    const filename = String(req.body?.filename || '').trim();
    const reqTime = Number(req.body?.timeSec);
    if (!filename || !Number.isFinite(reqTime) || reqTime < 0) {
      res.status(400).json({ error: 'Nama video dan waktu frame tidak valid.' });
      return;
    }

    const videoPath = resolveSafeMediaPath('uploads', filename);
    if (!videoPath || !fs.existsSync(videoPath)) {
      res.status(404).json({ error: 'Video sumber tidak ditemukan.' });
      return;
    }

    try {
      const realProbe = await probeMedia(videoPath);
      const safeTime = Math.min(Math.max(0.05, reqTime), Math.max(0.05, realProbe.durationSec - 0.05));
      const thumbFilename = `frame_${Date.now()}.jpg`;
      const outPath = path.join(MEDIA_FOLDERS.thumbnails, thumbFilename);
      await extractFrameThumbnail(videoPath, safeTime, outPath);
      res.json({
        frameUrl: `/api/media/thumbnails/${thumbFilename}`,
        clampedTimeSec: Number(safeTime.toFixed(2)),
        authoritativeDurationSec: realProbe.durationSec,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal mengambil frame video.' });
    }
  });

  // Reference Library CRUD + Matching
  router.post(
    '/references',
    rateLimit('upload', 20, 60_000),
    upload.single('image'),
    async (req, res) => {
      const name = String(req.body?.name || '').trim();
      const category = (req.body?.category || 'karakter') as ReferenceCategory;
      const description = String(req.body?.description || '').trim();
      const consistencyNotes = String(req.body?.consistencyNotes || '').trim();
      const tagsRaw = String(req.body?.tags || '');
      const tags = tagsRaw
        .split(',')
        .map((t) => t.trim().toLowerCase())
        .filter(Boolean);

      if (!name || !req.file) {
        if (req.file) fs.rmSync(req.file.path, { force: true });
        res.status(400).json({ error: 'Nama referensi dan berkas gambar wajib diisi.' });
        return;
      }

      try {
        await validateUploadedMedia({
          filePath: req.file.path,
          originalName: req.file.originalname,
          declaredMime: req.file.mimetype,
          allowedMimes: ALLOWED_IMAGE_MIMES,
          kind: 'image',
          maxBytes: MAX_IMAGE_BYTES,
        });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Gambar referensi harus berupa JPG, PNG, atau WebP yang valid.',
        });
        return;
      }

      const filename = path.basename(req.file.path);
      const created = addReference({
        name,
        category,
        description: description || name,
        consistencyNotes: consistencyNotes || 'Jaga warna, bentuk, dan pencahayaan tetap seragam.',
        tags: tags.length > 0 ? tags : [name.toLowerCase(), category],
        imageUrl: `/api/media/references/${filename}`,
      });
      res.json({ reference: created });
    }
  );

  router.post('/references/from-asset', rateLimit('upload', 25, 60_000), (req, res) => {
    const name = String(req.body?.name || '').trim().slice(0, 80);
    const category = (req.body?.category || 'gaya') as ReferenceCategory;
    const description = String(req.body?.description || name).trim().slice(0, 240);
    const consistencyNotes = String(
      req.body?.consistencyNotes || 'Jaga warna, komposisi, dan subjek tetap seragam.'
    ).trim();
    const imageUrl = String(req.body?.imageUrl || '').trim();
    const resolved = resolveAssetOrMediaPath(imageUrl);
    if (!name || !resolved || !fs.existsSync(resolved)) {
      res.status(400).json({ error: 'Gambar yang dipilih tidak valid atau tidak ditemukan.' });
      return;
    }
    const created = addReference({
      name,
      category,
      description,
      consistencyNotes,
      tags: [name.toLowerCase(), category, 'galeri-foto'],
      imageUrl,
    });
    res.json({ reference: created });
  });

  router.delete('/references/:id', (req, res) => {
    const ok = removeReference(req.params.id);
    res.json({ ok });
  });

  router.post('/references/match', (req, res) => {
    const prompt = String(req.body?.prompt || '');
    const db = loadDb();
    const matches = matchReferencesForPrompt(prompt, db.references);
    res.json({ matches });
  });

  router.delete('/downloads/:id', (req, res) => {
    const ok = deleteDownloadAsset(req.params.id);
    res.json({ ok });
  });

  // Project History & Auto-save
  router.post('/projects', (req, res) => {
    const project = req.body?.project as CreativeProject | undefined;
    if (!project?.id || !project?.title) {
      res.status(400).json({ error: 'Data proyek tidak lengkap.' });
      return;
    }
    const saved = upsertProject(project);
    res.json({ project: saved });
  });

  router.delete('/projects/:id', (req, res) => {
    const ok = deleteProject(req.params.id);
    res.json({ ok });
  });

  // Job Queue cancel & retry
  router.post('/jobs/:id/cancel', (req, res) => {
    const job = cancelJob(req.params.id);
    if (!job) {
      res.status(404).json({ error: 'Pekerjaan tidak ditemukan.' });
      return;
    }
    res.json({ job });
  });

  router.post('/jobs/:id/retry', (req, res) => {
    const job = markJobQueuedForRetry(req.params.id);
    if (!job) {
      res.status(404).json({ error: 'Pekerjaan tidak ditemukan.' });
      return;
    }
    res.json({ job });
  });

  // Control Center: Cost Guard & Privacy
  router.post('/control/cost-guard', rateLimit('control', 15, 60_000), (req, res) => {
    const allowPaidModels = typeof req.body?.allowPaidModels === 'boolean' ? req.body.allowPaidModels : undefined;
    const dailyFreeCallsLimit =
      typeof req.body?.dailyFreeCallsLimit === 'number' ? req.body.dailyFreeCallsLimit : undefined;
    const costGuard = updateCostGuard({ allowPaidModels, dailyFreeCallsLimit });
    const db = loadDb();
    const creditLedger = buildCreditLedgerState(db);
    res.json({
      costGuard,
      creditLedger,
      capabilities: buildCapabilitiesMatrix(costGuard),
      modelCatalog: buildModelCatalog(costGuard, creditLedger),
    });
  });

  router.post('/control/purge-local', rateLimit('control', 5, 60_000), (req, res) => {
    if (req.body?.confirmPurge !== 'HAPUS_SEMUA_DATA_LOKAL') {
      res.status(400).json({
        error: 'Konfirmasi eksplisit (confirmPurge) diperlukan untuk menghapus semua data lokal.',
      });
      return;
    }

    purgeUserMediaAndHistory();
    const db = loadDb();
    const creditLedger = buildCreditLedgerState(db);
    res.json({
      references: db.references,
      projects: db.projects,
      jobs: db.jobs,
      downloads: db.downloads,
      photoGallery: db.photoGallery ?? [],
      costGuard: db.costGuard,
      creditLedger,
      capabilities: buildCapabilitiesMatrix(db.costGuard),
      modelCatalog: buildModelCatalog(db.costGuard, creditLedger),
    });
  });

  return router;
}
