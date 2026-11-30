import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  StudioStorage,
  createInitialDb,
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
import { probeMedia, validateRenderedVideo } from './mediaEngine.ts';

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
