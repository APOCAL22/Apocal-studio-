import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import multer from 'multer';
import type {
  AspectRatioOption,
  ClipCandidate,
  CreativeProject,
  ReferenceCategory,
  StoryboardScene,
  SubtitleCue,
  UploadedVideoInfo,
  ViralAnalysis,
} from '../src/shared/types.ts';
import {
  clampClipWindow,
  cuesToSrt,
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
import { cancelJob, createJob, isJobCancelled, updateJob } from './jobs.ts';
import {
  analyzeAudioLoudness,
  createDemoSampleVideo,
  extractAudioForTranscription,
  extractFrameThumbnail,
  probeMedia,
  renderMultiSceneVideo,
  renderViralClip,
} from './mediaEngine.ts';
import {
  MEDIA_FOLDERS,
  addReference,
  buildCapabilitiesMatrix,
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
  limits: { fileSize: 150 * 1024 * 1024 },
});

export function createApiRouter(): express.Router {
  const router = express.Router();

  router.get('/health', (_req, res) => {
    const db = loadDb();
    res.json({
      ok: true,
      geminiKeyConfigured: db.costGuard.geminiKeyConfigured,
      allowPaidModels: db.costGuard.allowPaidModels,
    });
  });

  router.get('/studio/bootstrap', (_req, res) => {
    const db = loadDb();
    res.json({
      references: db.references,
      projects: db.projects,
      jobs: db.jobs,
      downloads: db.downloads,
      costGuard: db.costGuard,
      capabilities: buildCapabilitiesMatrix(db.costGuard),
    });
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
  router.post('/assistant/chat', async (req, res) => {
    const message = String(req.body?.message || '').trim();
    const activeTab = String(req.body?.activeTab || 'creative');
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
  router.post('/creative/plan', async (req, res) => {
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
  router.post('/creative/enhance-prompt', async (req, res) => {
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
  router.post('/creative/revise-plan', async (req, res) => {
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

  // Per-Scene Image Upload (JPG, PNG, WebP)
  router.post('/creative/upload-scene-image', upload.single('image'), (req, res) => {
    if (!req.file) {
      res.status(400).json({ error: 'Pilih berkas foto (JPG, PNG, atau WebP) terlebih dahulu.' });
      return;
    }
    if (!ALLOWED_IMAGE_MIMES.has(req.file.mimetype)) {
      fs.rmSync(req.file.path, { force: true });
      res.status(400).json({ error: 'Format foto tidak didukung. Gunakan JPG, PNG, atau WebP.' });
      return;
    }
    const filename = path.basename(req.file.path);
    const imageUrl = `/api/media/references/${filename}`;
    res.json({ imageUrl, filename, originalName: req.file.originalname });
  });

  // Voice & Narration TTS
  router.post('/creative/voice', async (req, res) => {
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

  // Speech Recognition (Audio/Video file upload -> Transcript)
  router.post('/creative/transcribe', upload.single('file'), async (req, res) => {
    if (!req.file) {
      res.status(400).json({ error: 'Unggah berkas audio atau video terlebih dahulu.' });
      return;
    }

    const mime = req.file.mimetype;
    if (!ALLOWED_AUDIO_MIMES.has(mime) && !ALLOWED_VIDEO_MIMES.has(mime)) {
      fs.rmSync(req.file.path, { force: true });
      res.status(400).json({ error: 'Format berkas tidak didukung. Gunakan MP3, WAV, WebM, atau MP4.' });
      return;
    }

    const { job } = createJob({
      title: `Transkrip: ${req.file.originalname}`,
      type: 'transcribe',
      capabilityStatus: 'WORKING',
      detail: 'Mengekstrak audio dan membuat transkrip...',
    });

    let tempMp3: string | null = null;
    try {
      let targetPath = req.file.path;
      let targetMime = mime;
      if (ALLOWED_VIDEO_MIMES.has(mime)) {
        tempMp3 = path.join(MEDIA_FOLDERS.temp, `tr_${Date.now()}.mp3`);
        const ok = await extractAudioForTranscription(req.file.path, tempMp3);
        if (!ok) {
          throw new Error('Video ini tidak memiliki trek audio yang dapat ditranskripsi.');
        }
        targetPath = tempMp3;
        targetMime = 'audio/mp3';
      }

      const { transcript, modelUsed } = await transcribeAudioFile({
        filePath: targetPath,
        mimeType: targetMime,
      });

      updateJob(job.id, {
        status: 'completed',
        progress: 100,
        detail: 'Transkrip selesai dibuat.',
      });

      const dbNow = loadDb();
      res.json({ transcript, modelUsed, costGuard: dbNow.costGuard });
    } catch (err) {
      const msg = formatGeminiError(err);
      updateJob(job.id, { status: 'failed', progress: 100, error: msg, detail: msg });
      res.status(400).json({ error: msg });
    } finally {
      if (tempMp3) fs.rmSync(tempMp3, { force: true });
    }
  });

  // Render Multi-Scene / Image-to-Video MP4 using local FFmpeg (Ken Burns on still images)
  router.post('/creative/render-video', async (req, res) => {
    const scenes = (req.body?.scenes || []) as StoryboardScene[];
    const aspectRatio = (req.body?.aspectRatio || '9:16') as AspectRatioOption;
    const voiceAudioUrl = req.body?.voiceAudioUrl ? String(req.body.voiceAudioUrl) : undefined;
    const includeAmbientMusic = Boolean(req.body?.includeAmbientMusic);
    const title = String(req.body?.title || 'Video Studio').slice(0, 48);

    if (!Array.isArray(scenes) || scenes.length === 0) {
      res.status(400).json({ error: 'Minimal harus ada 1 adegan untuk dirender.' });
      return;
    }

    const { job } = createJob({
      title: `Render Video Ken Burns: ${title}`,
      type: 'render-video',
      capabilityStatus: 'WORKING',
      detail: 'Merender video MP4 multi-adegan dengan FFmpeg...',
    });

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

      const filename = `apocal_video_${Date.now()}.mp4`;
      const outPath = path.join(MEDIA_FOLDERS.exports, filename);

      const probe = await renderMultiSceneVideo({
        scenes: scenes.slice(0, 8),
        aspectRatio,
        voiceAudioPath: voicePath,
        includeAmbientMusic,
        outputPath: outPath,
        onProgress: (percent, detail) => {
          updateJob(job.id, { progress: percent, detail });
        },
      });

      if (isJobCancelled(job.id)) {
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
      const msg = err instanceof Error ? err.message : 'Gagal merender video.';
      updateJob(job.id, { status: 'failed', progress: 100, error: msg, detail: msg });
      res.status(500).json({ error: msg });
    }
  });

  // Basic Video Editor (Trim + Reframe + Text Overlay using local FFmpeg)
  router.post('/creative/edit-video', upload.single('video'), async (req, res) => {
    const sourceUrl = req.body?.videoUrl ? String(req.body.videoUrl).trim() : '';
    const aspectRatio = (req.body?.aspectRatio || '9:16') as AspectRatioOption;
    const titleOverlay = req.body?.titleOverlay ? String(req.body.titleOverlay).trim() : '';
    const reqStart = Number(req.body?.startSec) || 0;
    const reqEnd = Number(req.body?.endSec) || 10;

    let inputPath: string | null = null;
    if (req.file) {
      if (!ALLOWED_VIDEO_MIMES.has(req.file.mimetype)) {
        fs.rmSync(req.file.path, { force: true });
        res.status(400).json({ error: 'Format video harus MP4, WebM, MOV, atau MKV.' });
        return;
      }
      inputPath = req.file.path;
    } else if (sourceUrl) {
      inputPath = resolveAssetOrMediaPath(sourceUrl);
    }

    if (!inputPath || !fs.existsSync(inputPath)) {
      res.status(400).json({ error: 'Pilih video sumber atau unggah berkas video untuk disunting.' });
      return;
    }

    const { job } = createJob({
      title: `Editor Video: ${titleOverlay || path.basename(inputPath)}`,
      type: 'video-edit',
      capabilityStatus: 'WORKING',
      detail: 'Memotong dan menyunting video dengan FFmpeg...',
    });

    try {
      const sourceProbe = await probeMedia(inputPath);
      const clamped = clampClipWindow(reqStart, reqEnd, sourceProbe.durationSec);
      const outFilename = `edit_${aspectRatio.replace(':', 'x')}_${Date.now()}.mp4`;
      const outPath = path.join(MEDIA_FOLDERS.exports, outFilename);

      await renderViralClip({
        inputPath,
        outputPath: outPath,
        startSec: clamped.startSec,
        endSec: clamped.endSec,
        aspectRatio,
        titleOverlay: titleOverlay || undefined,
      });

      const outProbe = await probeMedia(outPath);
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
      const msg = err instanceof Error ? err.message : 'Gagal menyunting video.';
      updateJob(job.id, { status: 'failed', progress: 100, error: msg, detail: msg });
      res.status(500).json({ error: msg });
    }
  });

  // Save browser-edited canvas PNG/JPG asset to Download Center & Reference Library
  router.post('/creative/save-canvas-asset', async (req, res) => {
    const dataUrl = String(req.body?.dataUrl || '');
    const name = String(req.body?.name || `desain_${Date.now()}.png`).replace(/[^a-zA-Z0-9._-]/g, '_');
    const sourceLabel = String(req.body?.sourceLabel || 'Editor Gambar Lokal');

    const match = dataUrl.match(/^data:image\/(png|jpeg|jpg);base64,([A-Za-z0-9+/=]+)$/);
    if (!match) {
      res.status(400).json({ error: 'Format gambar kanvas tidak valid.' });
      return;
    }

    const ext = match[1] === 'png' ? '.png' : '.jpg';
    const safeFile = `${path.basename(name, path.extname(name))}_${Date.now()}${ext}`;
    const outPath = path.join(MEDIA_FOLDERS.thumbnails, safeFile);
    const buffer = Buffer.from(match[2], 'base64');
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

  // Gated Paid Adapters (blocked by Cost Guard unless explicitly unlocked)
  router.post('/creative/generate-image', async (req, res) => {
    const prompt = String(req.body?.prompt || '').trim();
    const aspectRatio = (req.body?.aspectRatio || '1:1') as AspectRatioOption;
    if (!prompt) {
      res.status(400).json({ error: 'Prompt gambar tidak boleh kosong.' });
      return;
    }
    try {
      const { base64Data, mimeType } = await generatePaidAiImage({ prompt, aspectRatio });
      const ext = mimeType.includes('png') ? '.png' : '.jpg';
      const filename = `ai_img_${Date.now()}${ext}`;
      const outPath = path.join(MEDIA_FOLDERS.references, filename);
      const buffer = Buffer.from(base64Data, 'base64');
      fs.writeFileSync(outPath, buffer);
      const imageUrl = `/api/media/references/${filename}`;
      const asset = registerDownload({
        name: filename,
        kind: 'image',
        url: imageUrl,
        mimeType,
        sizeLabel: formatBytes(buffer.byteLength),
        sourceLabel: 'Gemini Image AI (Berbayar)',
      });
      res.json({ imageUrl, asset });
    } catch (err) {
      res.status(402).json({ error: formatGeminiError(err), blockedByCostGuard: true });
    }
  });

  router.post('/creative/generate-music', async (req, res) => {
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
      res.status(402).json({ error: formatGeminiError(err), blockedByCostGuard: true });
    }
  });

  // Viral Clip Studio: Upload video
  router.post('/viral/upload', upload.single('video'), async (req, res) => {
    if (!req.file) {
      res.status(400).json({ error: 'Pilih berkas video MP4, WebM, atau MOV.' });
      return;
    }
    if (!ALLOWED_VIDEO_MIMES.has(req.file.mimetype)) {
      fs.rmSync(req.file.path, { force: true });
      res.status(400).json({ error: 'Format video harus MP4, WebM, MOV, atau MKV.' });
      return;
    }
    try {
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
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal membaca metadata video.' });
    }
  });

  // Viral Clip Studio: Generate genuine MP4 sample video via FFmpeg (labeled DEMO)
  router.post('/viral/demo-sample', async (_req, res) => {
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

  // Viral Clip Studio: Video Understanding + Transcript + Moments + Candidate Ranking
  router.post('/viral/analyze', async (req, res) => {
    const videoInfo = req.body?.videoInfo as UploadedVideoInfo | undefined;
    if (!videoInfo?.filename) {
      res.status(400).json({ error: 'Unggah atau muat video terlebih dahulu.' });
      return;
    }

    const videoPath = resolveSafeMediaPath('uploads', videoInfo.filename);
    if (!videoPath || !fs.existsSync(videoPath)) {
      res.status(404).json({ error: 'Berkas video sumber tidak ditemukan di server.' });
      return;
    }

    const { job } = createJob({
      title: `Analisis Klip Viral: ${videoInfo.originalName}`,
      type: 'viral-analyze',
      capabilityStatus: 'WORKING',
      detail: 'Mengekstrak frame kunci dan audio untuk analisis AI...',
    });

    const tempFiles: string[] = [];
    try {
      const frameTimes = [0.1, 0.35, 0.6, 0.85].map((ratio) =>
        Math.max(0.2, Number((videoInfo.durationSec * ratio).toFixed(2)))
      );
      const framePaths: Array<{ timeSec: number; path: string }> = [];
      for (let i = 0; i < frameTimes.length; i++) {
        const framePath = path.join(MEDIA_FOLDERS.temp, `frame_${Date.now()}_${i}.jpg`);
        tempFiles.push(framePath);
        await extractFrameThumbnail(videoPath, frameTimes[i], framePath);
        framePaths.push({ timeSec: frameTimes[i], path: framePath });
      }

      let transcript = '';
      if (videoInfo.hasAudio) {
        updateJob(job.id, { progress: 40, detail: 'Mentranskripsi suara dari video...' });
        const audioPath = path.join(MEDIA_FOLDERS.temp, `vaudio_${Date.now()}.mp3`);
        tempFiles.push(audioPath);
        const extracted = await extractAudioForTranscription(videoPath, audioPath);
        if (extracted) {
          try {
            const tr = await transcribeAudioFile({ filePath: audioPath, mimeType: 'audio/mp3' });
            transcript = tr.transcript;
          } catch {
            // Continue with visual frame analysis if audio has no speech
          }
        }
      }

      updateJob(job.id, { progress: 70, detail: 'Mendeteksi momen lucu, emosional, mengejutkan & informatif...' });

      const aiResult = await analyzeVideoForViralClips({
        durationSec: videoInfo.durationSec,
        transcript,
        frameJpgPaths: framePaths,
        videoTitle: videoInfo.originalName,
      });

      const clampedMoments = aiResult.moments.map((m) => {
        const clamped = clampClipWindow(m.startSec, m.endSec, videoInfo.durationSec);
        return { ...m, startSec: clamped.startSec, endSec: clamped.endSec };
      });
      const candidates = rankClipCandidates(clampedMoments, videoInfo.originalName);
      const analysis: ViralAnalysis = {
        id: `ana_${Date.now()}`,
        videoId: videoInfo.id,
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
        audioSummary: videoInfo.audioRecommendation || 'Audio siap diproses.',
        modelUsed: aiResult.modelUsed,
        capabilityStatus: 'WORKING',
        createdAt: new Date().toISOString(),
      };

      updateJob(job.id, {
        status: 'completed',
        progress: 100,
        detail: `${candidates.length} kandidat klip ditemukan & diurutkan.`,
      });

      const dbNow = loadDb();
      res.json({ analysis, costGuard: dbNow.costGuard, jobId: job.id });
    } catch (err) {
      const msg = formatGeminiError(err);
      updateJob(job.id, { status: 'failed', progress: 100, error: msg, detail: msg });
      res.status(400).json({ error: msg, jobId: job.id });
    } finally {
      for (const f of tempFiles) {
        fs.rmSync(f, { force: true });
      }
    }
  });

  // Viral Clip Studio: Batch Clip Processing (9:16 Reframe + Subtitles + Thumbnail)
  router.post('/viral/export-batch', async (req, res) => {
    const videoInfo = req.body?.videoInfo as UploadedVideoInfo | undefined;
    const candidates = (req.body?.candidates || []) as ClipCandidate[];
    const cues = (req.body?.cues || []) as SubtitleCue[];
    const aspectRatio = (req.body?.aspectRatio || '9:16') as AspectRatioOption;
    const burnSubtitles = Boolean(req.body?.burnSubtitles);

    if (!videoInfo?.filename || !Array.isArray(candidates) || candidates.length === 0) {
      res.status(400).json({ error: 'Pilih minimal 1 kandidat klip untuk diekspor.' });
      return;
    }

    const videoPath = resolveSafeMediaPath('uploads', videoInfo.filename);
    if (!videoPath || !fs.existsSync(videoPath)) {
      res.status(404).json({ error: 'Video sumber tidak ditemukan.' });
      return;
    }

    const { job } = createJob({
      title: `Ekspor Batch ${candidates.length} Klip (${aspectRatio})`,
      type: 'viral-export',
      capabilityStatus: 'WORKING',
      detail: 'Memotong klip, pembingkaian vertikal, dan membakar subtitle...',
    });

    const exportedCandidates: ClipCandidate[] = [];
    const tempSrts: string[] = [];

    try {
      for (let i = 0; i < candidates.length; i++) {
        if (isJobCancelled(job.id)) {
          res.status(409).json({ error: 'Ekspor batch dibatalkan.' });
          return;
        }
        const cand = candidates[i];
        const clamped = clampClipWindow(
          cand.moment.startSec,
          cand.moment.endSec,
          videoInfo.durationSec
        );

        const srtText = cuesToSrt(cues, clamped.startSec);
        const srtFilename = `klip_${cand.rank}_${Date.now()}.srt`;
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

        const clipFilename = `klip_${cand.rank}_${aspectRatio.replace(':', 'x')}_${Date.now()}.mp4`;
        const clipOutPath = path.join(MEDIA_FOLDERS.exports, clipFilename);

        await renderViralClip({
          inputPath: videoPath,
          outputPath: clipOutPath,
          startSec: clamped.startSec,
          endSec: clamped.endSec,
          aspectRatio,
          srtPath: srtForBurn,
          titleOverlay: cand.recommendedTitle,
        });

        const thumbFilename = `thumb_klip_${cand.rank}_${Date.now()}.jpg`;
        const thumbOutPath = path.join(MEDIA_FOLDERS.thumbnails, thumbFilename);
        await extractFrameThumbnail(videoPath, clamped.startSec + clamped.durationSec * 0.4, thumbOutPath);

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
      res.json({ exportedCandidates, downloads: dbNow.downloads, jobId: job.id });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mengekspor klip.';
      updateJob(job.id, { status: 'failed', progress: 100, error: msg, detail: msg });
      res.status(500).json({ error: msg });
    } finally {
      for (const s of tempSrts) {
        fs.rmSync(s, { force: true });
      }
    }
  });

  // Extract single frame thumbnail for Thumbnail Creator
  router.post('/viral/thumbnail', async (req, res) => {
    const filename = String(req.body?.filename || '');
    const timeSec = Number(req.body?.timeSec) || 1;
    const videoPath = resolveSafeMediaPath('uploads', filename);
    if (!videoPath || !fs.existsSync(videoPath)) {
      res.status(404).json({ error: 'Video sumber tidak ditemukan.' });
      return;
    }
    try {
      const thumbFilename = `frame_${Date.now()}.jpg`;
      const outPath = path.join(MEDIA_FOLDERS.thumbnails, thumbFilename);
      await extractFrameThumbnail(videoPath, timeSec, outPath);
      res.json({ frameUrl: `/api/media/thumbnails/${thumbFilename}` });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal mengambil frame video.' });
    }
  });

  // Reference Library CRUD + Matching
  router.post('/references', upload.single('image'), (req, res) => {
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
    if (!ALLOWED_IMAGE_MIMES.has(req.file.mimetype)) {
      fs.rmSync(req.file.path, { force: true });
      res.status(400).json({ error: 'Gambar referensi harus berupa JPG, PNG, atau WebP.' });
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

  // Job Queue cancel
  router.post('/jobs/:id/cancel', (req, res) => {
    const job = cancelJob(req.params.id);
    if (!job) {
      res.status(404).json({ error: 'Pekerjaan tidak ditemukan.' });
      return;
    }
    res.json({ job });
  });

  // Control Center: Cost Guard & Privacy
  router.post('/control/cost-guard', (req, res) => {
    const allowPaidModels = typeof req.body?.allowPaidModels === 'boolean' ? req.body.allowPaidModels : undefined;
    const dailyFreeCallsLimit =
      typeof req.body?.dailyFreeCallsLimit === 'number' ? req.body.dailyFreeCallsLimit : undefined;
    const costGuard = updateCostGuard({ allowPaidModels, dailyFreeCallsLimit });
    res.json({
      costGuard,
      capabilities: buildCapabilitiesMatrix(costGuard),
    });
  });

  router.post('/control/purge-local', (_req, res) => {
    purgeUserMediaAndHistory();
    const db = loadDb();
    res.json({
      references: db.references,
      projects: db.projects,
      jobs: db.jobs,
      downloads: db.downloads,
      costGuard: db.costGuard,
      capabilities: buildCapabilitiesMatrix(db.costGuard),
    });
  });

  return router;
}
