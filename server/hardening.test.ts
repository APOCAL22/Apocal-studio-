import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import http from 'node:http';
import express from 'express';
import {
  StudioStorage,
  createInitialDb,
  defaultStorage,
  validateStudioDatabase,
} from './storage.ts';
import {
  SlidingWindowRateLimiter,
  isSameOriginUrl,
  issueSessionToken,
  revokeSessionToken,
  verifySessionToken,
} from './security.ts';
import { inspectBufferSignature, validateUploadedMedia } from './mediaValidation.ts';
import { extractAudioForTranscription, probeMedia, validateRenderedVideo } from './mediaEngine.ts';
import { assertSafeRemoteMediaUrl } from './providers/providerHelpers.ts';
import {
  completeWithFreeOpenAICompatFallback,
  generateCloudflareFluxImage,
  redactSecrets,
  transcribeWithGroqWhisper,
} from './providers/freeProviders.ts';
import {
  generateBflPhoto,
  generateFalAiVideo,
  generateFalPhoto,
  transcribeWithDeepgram,
} from './providers/paidProviders.ts';
import {
  formatGeminiError,
  generateCreativeDirectorPlan,
  generatePaidAiImage,
  generatePaidLyriaMusic,
} from './geminiClient.ts';
import { createApiRouter } from './routes.ts';
import { evaluateCostGuard } from '../src/shared/studioLogic.ts';

const execFileAsync = promisify(execFile);

test('Database corruption creates unique quarantine backup and recovers projects, references, jobs, downloads, and costGuard', () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'apocal-db-test-'));
  try {
    const storage = new StudioStorage(tempRoot);
    const db = createInitialDb();
    db.projects.push({
      id: 'proj_recovery_1',
      title: 'Proyek Penting Pemilik',
      mode: 'creative',
      prompt: 'Video kopi pagi',
      updatedAt: new Date().toISOString(),
    });
    db.downloads.push({
      id: 'dl_recovery_1',
      name: 'video_penting.mp4',
      kind: 'video',
      url: '/api/media/exports/video_penting.mp4',
      mimeType: 'video/mp4',
      sizeLabel: '2.4 MB',
      sourceLabel: 'Test',
      createdAt: new Date().toISOString(),
    });
    db.jobs.push({
      id: 'job_recovery_1',
      title: 'Render test',
      type: 'render-video',
      status: 'completed',
      progress: 100,
      detail: 'Selesai',
      capabilityStatus: 'WORKING',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    db.costGuard.dailyFreeCallsUsed = 17;
    storage.saveDb(db);

    // Corrupt main studio-db.json simulating crash / partial write
    fs.writeFileSync(storage.dbPath, '{"references": [CORRUPT_TRUNCATED', 'utf-8');

    const loaded = storage.loadDb();
    assert.equal(loaded.projects.length, 1);
    assert.equal(loaded.projects[0].id, 'proj_recovery_1');
    assert.equal(loaded.downloads.length, 1);
    assert.equal(loaded.jobs.length, 1);
    assert.equal(loaded.costGuard.dailyFreeCallsUsed, 17);
    assert.equal(loaded.references.length, 3);

    const status = storage.getRecoveryStatus();
    assert.equal(status.recoveredFromBackup, true);
    assert.ok(status.lastCorruptBackupPath);
    assert.ok(fs.existsSync(status.lastCorruptBackupPath!));
    assert.match(path.basename(status.lastCorruptBackupPath!), /^studio-db\.corrupt\./);
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('validateStudioDatabase rejects malformed schema objects', () => {
  assert.equal(validateStudioDatabase(null), false);
  assert.equal(validateStudioDatabase({}), false);
  assert.equal(validateStudioDatabase({ references: [], projects: [], jobs: [], downloads: [] }), false);
  assert.equal(validateStudioDatabase(createInitialDb()), true);
});

test('Cost Guard reserveQuotaSlot prevents concurrent race bypass across parallel requests', async () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'apocal-quota-test-'));
  const prevKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'test-key-for-quota-lock';
  try {
    const storage = new StudioStorage(tempRoot);
    const db = createInitialDb();
    db.costGuard.dailyFreeCallsLimit = 10;
    db.costGuard.dailyFreeCallsUsed = 8;
    storage.saveDb(db);

    const results = await Promise.all(
      Array.from({ length: 8 }, () => storage.reserveQuotaSlot(false))
    );
    const allowedCount = results.filter((r) => r.allowed).length;
    const deniedCount = results.filter((r) => !r.allowed).length;

    assert.equal(allowedCount, 2);
    assert.equal(deniedCount, 6);

    const finalDb = storage.loadDb();
    assert.equal(finalDb.costGuard.dailyFreeCallsUsed, 10);
  } finally {
    if (prevKey === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = prevKey;
    }
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('Session token issuance, verification, revocation, Origin check, and rate limiter work accurately', () => {
  const { token } = issueSessionToken();
  const payload = verifySessionToken(token);
  assert.ok(payload);
  revokeSessionToken(token);
  assert.equal(verifySessionToken(token), null);

  assert.equal(isSameOriginUrl('http://localhost:3000', 'localhost:3000'), true);
  assert.equal(isSameOriginUrl('http://127.0.0.1:3000', 'localhost:3000'), true);
  assert.equal(isSameOriginUrl('https://evil.example.com', 'localhost:3000'), false);

  const limiter = new SlidingWindowRateLimiter();
  assert.equal(limiter.check('ip:ai', 2, 1000, 100).allowed, true);
  assert.equal(limiter.check('ip:ai', 2, 1000, 200).allowed, true);
  assert.equal(limiter.check('ip:ai', 2, 1000, 300).allowed, false);
  assert.equal(limiter.check('ip:ai', 2, 1000, 1200).allowed, true);
});

test('Magic-byte inspector and validateUploadedMedia reject spoofed MIME files and delete temp files', async () => {
  assert.equal(inspectBufferSignature(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), 'jpeg');
  assert.equal(inspectBufferSignature(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), 'png');
  assert.equal(inspectBufferSignature(Buffer.from('<html>not an image</html>')), 'unknown');

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'apocal-upload-test-'));
  try {
    const spoofedImg = path.join(tempDir, 'fake.jpg');
    fs.writeFileSync(spoofedImg, '#!/bin/sh\necho pwned\n', 'utf-8');

    await assert.rejects(
      validateUploadedMedia({
        filePath: spoofedImg,
        originalName: 'fake.jpg',
        declaredMime: 'image/jpeg',
        allowedMimes: new Set(['image/jpeg', 'image/png', 'image/webp']),
        kind: 'image',
        maxBytes: 1024 * 1024,
      }),
      /signature: unknown/i
    );
    assert.equal(fs.existsSync(spoofedImg), false, 'Spoofed file must be deleted immediately');

    const spoofedVid = path.join(tempDir, 'fake.mp4');
    fs.writeFileSync(spoofedVid, 'NOT_AN_MP4_HEADER_BYTES', 'utf-8');
    await assert.rejects(
      validateUploadedMedia({
        filePath: spoofedVid,
        originalName: 'fake.mp4',
        declaredMime: 'video/mp4',
        allowedMimes: new Set(['video/mp4', 'video/webm']),
        kind: 'video',
        maxBytes: 1024 * 1024,
      }),
      /signature: unknown/i
    );
    assert.equal(fs.existsSync(spoofedVid), false, 'Spoofed video must be deleted immediately');
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('FFprobe validates genuine generated MP4 and rejects invalid media', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'apocal-ffprobe-test-'));
  try {
    const sampleMp4 = path.join(tempDir, 'sample.mp4');
    await execFileAsync('ffmpeg', [
      '-y',
      '-f', 'lavfi',
      '-i', 'color=c=#1E293B:s=320x240:d=2:r=25',
      '-f', 'lavfi',
      '-i', 'sine=frequency=440:duration=2:sample_rate=44100',
      '-c:v', 'libx264',
      '-preset', 'ultrafast',
      '-c:a', 'aac',
      '-shortest',
      sampleMp4,
    ]);

    const probe = await validateRenderedVideo(sampleMp4);
    assert.ok(probe.durationSec >= 1.8 && probe.durationSec <= 2.3);
    assert.equal(probe.width, 320);
    assert.equal(probe.height, 240);
    assert.equal(probe.hasAudio, true);

    const corruptMp4 = path.join(tempDir, 'corrupt.mp4');
    fs.writeFileSync(corruptMp4, Buffer.alloc(2048, 0));
    await assert.rejects(probeMedia(corruptMp4));
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('Credit ledger atomic reserve -> settle and reserve -> refund prevent negative balances and reconcile usage', async () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'apocal-ledger-test-'));
  const prevKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'test-key-ledger';
  try {
    const storage = new StudioStorage(tempRoot);
    const db = createInitialDb();
    db.costGuard.dailyFreeCallsLimit = 50;
    db.costGuard.dailyFreeCallsUsed = 0;
    storage.saveDb(db);

    const res1 = await storage.reserveQuotaSlot(false, {
      studio: 'video',
      operation: 'Storyboard AI',
      model: 'gemini-4-hydrogen',
    });
    assert.equal(res1.allowed, true);
    assert.ok(res1.transactionId);
    assert.equal(storage.loadDb().costGuard.dailyFreeCallsUsed, 1);

    await storage.settleQuotaSlot(res1.transactionId, 345, 'Berhasil');
    const afterSettle = storage.loadDb();
    const tx1 = afterSettle.creditTransactions?.find((t) => t.id === res1.transactionId);
    assert.equal(tx1?.status, 'settled');
    assert.equal(tx1?.tokenCount, 345);
    assert.equal(afterSettle.costGuard.dailyFreeCallsUsed, 1);

    const res2 = await storage.reserveQuotaSlot(false, {
      studio: 'clips',
      operation: 'Analisis Video',
      model: 'gemini-4-hydrogen',
    });
    assert.equal(res2.allowed, true);
    assert.equal(storage.loadDb().costGuard.dailyFreeCallsUsed, 2);

    await storage.refundQuotaSlot(res2.transactionId, 'Timeout simulasi');
    const afterRefund = storage.loadDb();
    const tx2 = afterRefund.creditTransactions?.find((t) => t.id === res2.transactionId);
    assert.equal(tx2?.status, 'refunded');
    assert.equal(tx2?.actualAmount, 0);
    assert.equal(afterRefund.costGuard.dailyFreeCallsUsed, 1);

    // Ensure refund when 0 never produces negative count
    await storage.refundQuotaSlot(undefined, 'Extra refund');
    await storage.refundQuotaSlot(undefined, 'Extra refund beyond zero');
    assert.equal(storage.loadDb().costGuard.dailyFreeCallsUsed, 0);
  } finally {
    if (prevKey === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = prevKey;
    }
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('assertSafeRemoteMediaUrl blocks SSRF/HTTP/private IPs and allows trusted provider CDNs', () => {
  assert.throws(() => assertSafeRemoteMediaUrl('http://v3.fal.media/files/test.png'), /HTTPS/i);
  assert.throws(() => assertSafeRemoteMediaUrl('https://127.0.0.1/secret'), /lokal atau privat/i);
  assert.throws(() => assertSafeRemoteMediaUrl('https://localhost/secret'), /lokal atau privat/i);
  assert.throws(() => assertSafeRemoteMediaUrl('https://169.254.169.254/latest/meta-data'), /lokal atau privat/i);
  assert.throws(() => assertSafeRemoteMediaUrl('https://10.0.0.5/internal.mp4'), /lokal atau privat/i);
  assert.throws(() => assertSafeRemoteMediaUrl('https://evil.example.com/payload.png'), /daftar CDN/i);
  assert.throws(() => assertSafeRemoteMediaUrl('https://user:pass@v3.fal.media/a.png'), /kredensial/i);

  const safeFal = assertSafeRemoteMediaUrl('https://v3.fal.media/files/panda/abc123.png');
  assert.equal(safeFal.hostname, 'v3.fal.media');
  const safeBfl = assertSafeRemoteMediaUrl('https://delivery.bfl.ai/images/out.png');
  assert.equal(safeBfl.hostname, 'delivery.bfl.ai');
});

test('evaluateCostGuard honors providerKeyConfigured and blocks paid providers in Rp 0 mode', () => {
  const db = createInitialDb();
  db.costGuard.allowPaidModels = false;
  db.costGuard.geminiKeyConfigured = false;

  // Custom free provider (Cloudflare/Groq) works even without GEMINI_API_KEY when providerKeyConfigured=true
  const freeCustomOk = evaluateCostGuard(db.costGuard, false, true);
  assert.equal(freeCustomOk.allowed, true);

  // Paid provider (fal.ai/BFL/Deepgram) is blocked in Rp 0 mode even if providerKeyConfigured=true
  const paidBlocked = evaluateCostGuard(db.costGuard, true, true);
  assert.equal(paidBlocked.allowed, false);

  // Paid provider allowed only when allowPaidModels=true AND providerKeyConfigured=true
  db.costGuard.allowPaidModels = true;
  assert.equal(evaluateCostGuard(db.costGuard, true, false).allowed, false);
  assert.equal(evaluateCostGuard(db.costGuard, true, true).allowed, true);
});

async function withRestoredDefaultDb(fn: () => Promise<void>): Promise<void> {
  const dbExisted = fs.existsSync(defaultStorage.dbPath);
  const dbBackup = dbExisted ? fs.readFileSync(defaultStorage.dbPath, 'utf-8') : null;
  const validExisted = fs.existsSync(defaultStorage.lastValidBackupPath);
  const validBackup = validExisted ? fs.readFileSync(defaultStorage.lastValidBackupPath, 'utf-8') : null;
  try {
    await fn();
  } finally {
    if (dbBackup !== null) {
      fs.writeFileSync(defaultStorage.dbPath, dbBackup, 'utf-8');
    } else {
      fs.rmSync(defaultStorage.dbPath, { force: true });
    }
    if (validBackup !== null) {
      fs.writeFileSync(defaultStorage.lastValidBackupPath, validBackup, 'utf-8');
    } else {
      fs.rmSync(defaultStorage.lastValidBackupPath, { force: true });
    }
  }
}

async function withTempEnv(
  vars: Record<string, string | undefined>,
  fn: () => Promise<void>
): Promise<void> {
  const prev: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(vars)) {
    prev[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  try {
    await fn();
  } finally {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

test('Cloudflare FLUX.1 Schnell produces genuine PNG, handles 401/429/network/fake-body errors, and refunds quota cleanly', async () => {
  await withRestoredDefaultDb(async () => {
    const db = createInitialDb();
    db.costGuard.allowPaidModels = false;
    db.costGuard.dailyFreeCallsUsed = 0;
    defaultStorage.saveDb(db);

    await withTempEnv(
      {
        CLOUDFLARE_ACCOUNT_ID: 'cf-acc-test',
        CLOUDFLARE_API_TOKEN: 'cf-secret-token-123456',
      },
      async () => {
        const origFetch = globalThis.fetch;
        const validPng = Buffer.from([
          0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
        ]);

        try {
          // 1. Success binary PNG
          globalThis.fetch = (async () =>
            new Response(validPng, {
              status: 200,
              headers: { 'Content-Type': 'image/png' },
            })) as typeof fetch;

          const okRes = await generateCloudflareFluxImage({
            prompt: 'Kopi panas di meja kayu',
            aspectRatio: '9:16',
          });
          assert.equal(okRes.mimeType, 'image/png');
          assert.equal(okRes.modelUsed, 'cloudflare-flux-1-schnell');
          assert.equal(inspectBufferSignature(okRes.buffer), 'png');
          assert.equal(defaultStorage.loadDb().costGuard.dailyFreeCallsUsed, 1);

          // 2. Auth error (401) -> clear Indonesian message + quota refunded
          globalThis.fetch = (async () =>
            new Response('{"error":"Bearer cf-secret-token-123456 invalid"}', {
              status: 401,
            })) as typeof fetch;
          await assert.rejects(
            generateCloudflareFluxImage({ prompt: 'test auth', aspectRatio: '1:1' }),
            /Autentikasi Cloudflare Workers AI ditolak \(401\)/i
          );
          assert.equal(defaultStorage.loadDb().costGuard.dailyFreeCallsUsed, 1);

          // 3. Quota error (429) -> clear Indonesian quota error + refund
          globalThis.fetch = (async () =>
            new Response('rate limited', { status: 429 })) as typeof fetch;
          await assert.rejects(
            generateCloudflareFluxImage({ prompt: 'test 429', aspectRatio: '16:9' }),
            /Kuota gratis Cloudflare Workers AI.*\(429\)/i
          );
          assert.equal(defaultStorage.loadDb().costGuard.dailyFreeCallsUsed, 1);

          // 4. Network failure -> clean error + refund
          globalThis.fetch = (async () => {
            throw new TypeError('fetch failed');
          }) as typeof fetch;
          await assert.rejects(
            generateCloudflareFluxImage({ prompt: 'test net', aspectRatio: '1:1' }),
            /Gagal terhubung ke server Cloudflare Workers AI/i
          );
          assert.equal(defaultStorage.loadDb().costGuard.dailyFreeCallsUsed, 1);

          // 5. Fake/HTML image body -> rejected by magic-byte inspector + refund
          globalThis.fetch = (async () =>
            new Response('<html>not a png</html>', {
              status: 200,
              headers: { 'Content-Type': 'image/png' },
            })) as typeof fetch;
          await assert.rejects(
            generateCloudflareFluxImage({ prompt: 'test fake', aspectRatio: '1:1' }),
            /bukan format gambar yang valid/i
          );
          assert.equal(defaultStorage.loadDb().costGuard.dailyFreeCallsUsed, 1);
        } finally {
          globalThis.fetch = origFetch;
        }
      }
    );
  });
});

test('Groq Whisper v3 Turbo transcribes verbose_json cues, enforces 25 MB limit, and extracts FFmpeg audio cleanly', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'apocal-groq-test-'));
  try {
    const sampleMp4 = path.join(tempDir, 'sample.mp4');
    const sampleMp3 = path.join(tempDir, 'sample.mp3');
    await execFileAsync('ffmpeg', [
      '-y',
      '-f', 'lavfi',
      '-i', 'color=c=#1E293B:s=320x240:d=2:r=25',
      '-f', 'lavfi',
      '-i', 'sine=frequency=440:duration=2:sample_rate=44100',
      '-c:v', 'libx264',
      '-preset', 'ultrafast',
      '-c:a', 'aac',
      '-shortest',
      sampleMp4,
    ]);

    const extracted = await extractAudioForTranscription(sampleMp4, sampleMp3);
    assert.equal(extracted, true);
    assert.ok(fs.existsSync(sampleMp3));
    assert.ok(fs.statSync(sampleMp3).size > 1000);

    // Oversized sparse file (> 25 MB) must be rejected before calling fetch
    const bigMp3 = path.join(tempDir, 'oversized.mp3');
    const fd = fs.openSync(bigMp3, 'w');
    fs.ftruncateSync(fd, 26 * 1024 * 1024);
    fs.closeSync(fd);

    await withRestoredDefaultDb(async () => {
      const db = createInitialDb();
      db.costGuard.dailyFreeCallsUsed = 0;
      defaultStorage.saveDb(db);

      await withTempEnv({ GROQ_API_KEY: 'gsk_test_groq_key_123456' }, async () => {
        const origFetch = globalThis.fetch;
        try {
          await assert.rejects(
            transcribeWithGroqWhisper({ filePath: bigMp3, maxDurationSec: 30 }),
            /melebihi batas unggahan 25 MB/i
          );
          assert.equal(defaultStorage.loadDb().costGuard.dailyFreeCallsUsed, 0);

          // Valid transcription + SRT cue mapping
          globalThis.fetch = (async () =>
            new Response(
              JSON.stringify({
                text: 'Halo kreator Indonesia selamat datang di Apocal Studio.',
                segments: [
                  { start: 0.0, end: 1.5, text: 'Halo kreator Indonesia' },
                  { start: 1.5, end: 3.2, text: 'selamat datang di Apocal Studio.' },
                ],
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            )) as typeof fetch;

          const tr = await transcribeWithGroqWhisper({ filePath: sampleMp3, maxDurationSec: 10 });
          assert.equal(tr.modelUsed, 'groq-whisper-v3-turbo');
          assert.match(tr.transcript, /Apocal Studio/);
          assert.equal(tr.cues.length, 2);
          assert.equal(defaultStorage.loadDb().costGuard.dailyFreeCallsUsed, 1);

          // Auth failure (401) -> refunds slot
          globalThis.fetch = (async () =>
            new Response('{"error":"invalid api key"}', { status: 401 })) as typeof fetch;
          await assert.rejects(
            transcribeWithGroqWhisper({ filePath: sampleMp3, maxDurationSec: 10 }),
            /Autentikasi Groq Whisper STT ditolak \(401\)/i
          );
          assert.equal(defaultStorage.loadDb().costGuard.dailyFreeCallsUsed, 1);
        } finally {
          globalThis.fetch = origFetch;
        }
      });
    });
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('OpenRouter & Cerebras free fallback switches only on failure, uses bounded calls, and never returns fake text', async () => {
  await withTempEnv(
    {
      GEMINI_API_KEY: undefined,
      OPENROUTER_API_KEY: 'sk-or-v1-test1234567890',
      CEREBRAS_API_KEY: 'csk-test-1234567890',
    },
    async () => {
      const origFetch = globalThis.fetch;
      const calls: Array<{ url: string; model?: string }> = [];
      try {
        // 1. OpenRouter :free succeeds on first call -> Cerebras NOT called
        globalThis.fetch = (async (url, init) => {
          const parsedBody = init?.body ? JSON.parse(String(init.body)) : {};
          calls.push({ url: String(url), model: parsedBody.model });
          return new Response(
            JSON.stringify({
              choices: [{ message: { content: '{"ok":true,"via":"openrouter"}' } }],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }) as typeof fetch;

        const r1 = await completeWithFreeOpenAICompatFallback({
          userPrompt: 'test prompt',
          expectJson: true,
        });
        assert.equal(r1?.modelUsed, 'openrouter/free');
        assert.equal(calls.length, 1);
        assert.equal(calls[0].model, 'openrouter/free');

        // 2. OpenRouter fails (429) -> switches once to Cerebras llama-3.3-70b
        calls.length = 0;
        globalThis.fetch = (async (url, init) => {
          const parsedBody = init?.body ? JSON.parse(String(init.body)) : {};
          calls.push({ url: String(url), model: parsedBody.model });
          if (String(url).includes('openrouter.ai')) {
            return new Response('rate limit', { status: 429 });
          }
          return new Response(
            JSON.stringify({
              choices: [{ message: { content: '{"ok":true,"via":"cerebras"}' } }],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }) as typeof fetch;

        const r2 = await completeWithFreeOpenAICompatFallback({
          userPrompt: 'test prompt',
          expectJson: true,
        });
        assert.equal(r2?.modelUsed, 'cerebras/llama-3.3-70b');
        assert.equal(calls.length, 2);
        assert.equal(calls[1].model, 'llama-3.3-70b');

        // 3. Both OpenRouter (401) and Cerebras (network fail) fail -> throws honest diagnostic error, no fake response
        calls.length = 0;
        globalThis.fetch = (async (url) => {
          calls.push({ url: String(url) });
          if (String(url).includes('openrouter.ai')) {
            return new Response('{"error":"unauthorized sk-or-v1-test1234567890"}', { status: 401 });
          }
          throw new TypeError('fetch failed');
        }) as typeof fetch;

        await assert.rejects(
          completeWithFreeOpenAICompatFallback({ userPrompt: 'test prompt', expectJson: true }),
          /Autentikasi OpenRouter Free ditolak \(401\).*Gagal terhubung ke server Cerebras Free/i
        );
        assert.equal(calls.length, 2);
      } finally {
        globalThis.fetch = origFetch;
      }
    }
  );
});

test('Cost Guard Rp 0 blocks all paid providers without external fetch, and redactSecrets strips sensitive tokens', async () => {
  // Secret redaction checks
  const rawErr =
    'Authorization: Bearer gsk_secret1234567890 failed with key AIzaSyAbCdEfGhIjKlMnOpQrStUvWxYz and sk-or-v1-abc123456789';
  const redacted = redactSecrets(rawErr);
  assert.equal(redacted.includes('gsk_secret1234567890'), false);
  assert.equal(redacted.includes('AIzaSyAbCdEfGhIjKlMnOpQrStUvWxYz'), false);
  assert.equal(redacted.includes('sk-or-v1-abc123456789'), false);
  assert.equal(formatGeminiError(new Error('403 API_KEY_INVALID AIzaSyTestSecretKey12345')).includes('AIzaSyTestSecretKey12345'), false);

  await withRestoredDefaultDb(async () => {
    const db = createInitialDb();
    db.costGuard.allowPaidModels = false;
    db.costGuard.dailyFreeCallsUsed = 0;
    defaultStorage.saveDb(db);

    await withTempEnv(
      {
        GEMINI_API_KEY: 'AIzaSyTestDummyKey1234567890',
        FAL_KEY: 'fal_dummy_key_1234567890',
        BFL_API_KEY: 'bfl_dummy_key_1234567890',
        DEEPGRAM_API_KEY: 'dg_dummy_key_1234567890',
      },
      async () => {
        const origFetch = globalThis.fetch;
        let fetchCount = 0;
        globalThis.fetch = (async () => {
          fetchCount++;
          throw new Error('Paid provider fetch must NEVER execute while allowPaidModels=false!');
        }) as typeof fetch;

        try {
          await assert.rejects(
            generateFalPhoto({
              modelId: 'fal-flux-2-pro',
              mode: 'text-to-image',
              prompt: 'test',
              aspectRatio: '1:1',
            }),
            /Free Guard|Cost Guard/i
          );
          await assert.rejects(
            generateBflPhoto({ prompt: 'test', aspectRatio: '1:1' }),
            /Free Guard|Cost Guard/i
          );
          await assert.rejects(
            generateFalAiVideo({ modelId: 'fal-hailuo-video', prompt: 'test', aspectRatio: '9:16' }),
            /Free Guard|Cost Guard/i
          );
          await assert.rejects(
            generatePaidAiImage({ prompt: 'test', aspectRatio: '1:1' }),
            /Free Guard|Cost Guard/i
          );
          await assert.rejects(
            generatePaidLyriaMusic({ prompt: 'test' }),
            /Free Guard|Cost Guard/i
          );
          await assert.rejects(
            transcribeWithDeepgram({ filePath: path.join(process.cwd(), 'package.json') }),
            /Free Guard|Cost Guard/i
          );
          await assert.rejects(
            generateCreativeDirectorPlan({
              prompt: 'test',
              aspectRatio: '9:16',
              sceneCount: 2,
              references: [],
            }),
            (err) => Boolean(err)
          );
          assert.equal(fetchCount, 0, 'Zero external paid HTTP requests allowed when Cost Guard Rp 0 is active');
          assert.equal(defaultStorage.loadDb().costGuard.dailyFreeCallsUsed, 0);
        } finally {
          globalThis.fetch = origFetch;
        }
      }
    );
  });
});

test('Express API security: auth, CSRF/Origin, zero secret exposure in bootstrap, and accurate HTTP 402 vs 400 status', async () => {
  await withRestoredDefaultDb(async () => {
    const db = createInitialDb();
    defaultStorage.saveDb(db);

    const app = express();
    app.use(express.json());
    app.use('/api', createApiRouter());

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      // 1. Unauthenticated access blocked (401)
      const unauthRes = await fetch(`${baseUrl}/api/studio/bootstrap`);
      assert.equal(unauthRes.status, 401);

      // 2. Missing CSRF header on state-changing POST blocked (403)
      const noCsrfRes = await fetch(`${baseUrl}/api/auth/setup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: 'secret123' }),
      });
      assert.equal(noCsrfRes.status, 403);

      // 3. Cross-origin request blocked (403)
      const crossOriginRes = await fetch(`${baseUrl}/api/auth/setup`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'ApocalStudio',
          Origin: 'https://evil.example.com',
        },
        body: JSON.stringify({ passcode: 'secret123' }),
      });
      assert.equal(crossOriginRes.status, 403);

      // 4. Valid setup + session token retrieval
      const setupRes = await fetch(`${baseUrl}/api/auth/setup`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'ApocalStudio',
          Origin: baseUrl,
        },
        body: JSON.stringify({ passcode: 'apocal-test-1234' }),
      });
      assert.equal(setupRes.status, 200);
      const setupJson = (await setupRes.json()) as { token?: string };
      assert.ok(setupJson.token);

      // 5. Authenticated bootstrap returns valid catalog & ZERO actual secret values
      const bootRes = await fetch(`${baseUrl}/api/studio/bootstrap`, {
        headers: { Authorization: `Bearer ${setupJson.token}` },
      });
      assert.equal(bootRes.status, 200);
      const bootText = await bootRes.text();
      assert.equal(bootText.includes('passcodeHash'), false);
      const bootJson = JSON.parse(bootText) as {
        costGuard: { allowPaidModels: boolean };
        modelCatalog: Array<{ id: string; estimatedCostLabel: string }>;
      };
      assert.equal(bootJson.costGuard.allowPaidModels, false);
      assert.ok(bootJson.modelCatalog.every((m) => Boolean(m.estimatedCostLabel)));

      // 6. Paid endpoint in Rp 0 mode -> 402 + blockedByCostGuard: true
      const paidBlockedRes = await fetch(`${baseUrl}/api/photo/process`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'ApocalStudio',
          Origin: baseUrl,
          Authorization: `Bearer ${setupJson.token}`,
        },
        body: JSON.stringify({
          prompt: 'kopi susu',
          mode: 'text-to-image',
          modelId: 'fal-flux-2-pro',
        }),
      });
      assert.equal(paidBlockedRes.status, 402);
      const paidBlockedJson = (await paidBlockedRes.json()) as { blockedByCostGuard?: boolean };
      assert.equal(paidBlockedJson.blockedByCostGuard, true);

      // 7. Missing free secret (Cloudflare) -> 400 + blockedByCostGuard: false (NOT misclassified as 402!)
      const missingFreeRes = await fetch(`${baseUrl}/api/photo/process`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'ApocalStudio',
          Origin: baseUrl,
          Authorization: `Bearer ${setupJson.token}`,
        },
        body: JSON.stringify({
          prompt: 'kopi susu',
          mode: 'text-to-image',
          modelId: 'cloudflare-flux-1-schnell',
        }),
      });
      assert.equal(missingFreeRes.status, 400);
      const missingFreeJson = (await missingFreeRes.json()) as { blockedByCostGuard?: boolean; error?: string };
      assert.equal(missingFreeJson.blockedByCostGuard, false);
      assert.match(missingFreeJson.error || '', /CLOUDFLARE_ACCOUNT_ID/i);
    } finally {
      server.close();
    }
  });
});
