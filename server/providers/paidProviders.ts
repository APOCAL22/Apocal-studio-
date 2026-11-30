import fs from 'node:fs';
import type { AspectRatioOption, PhotoToolMode, SubtitleCue } from '../../src/shared/types.ts';
import { groqVerboseJsonToCues } from '../../src/shared/studioLogic.ts';
import { refundQuotaSlot, reserveQuotaSlot, resolveAssetOrMediaPath, settleQuotaSlot } from '../storage.ts';
import {
  aspectRatioToDimensions,
  assertSafeRemoteMediaUrl,
  fetchSafeRemoteMediaBuffer,
  localImageToDataUri,
} from './providerHelpers.ts';

function readSecret(name: string): string | undefined {
  const val = process.env[name]?.trim();
  if (!val || val.startsWith('MY_')) return undefined;
  return val;
}

export function isFalConfigured(): boolean {
  return Boolean(readSecret('FAL_KEY'));
}

export function isBflConfigured(): boolean {
  return Boolean(readSecret('BFL_API_KEY'));
}

export function isDeepgramConfigured(): boolean {
  return Boolean(readSecret('DEEPGRAM_API_KEY'));
}

interface FalQueueSubmitResponse {
  request_id?: string;
  status_url?: string;
  response_url?: string;
  status?: string;
}

interface FalQueueStatusResponse {
  status?: string;
  response_url?: string;
  error?: string;
}

/**
 * Runs a fal.ai queue job WITHOUT any automatic retry on paid submission
 * to avoid duplicate user billing.
 */
async function executeFalQueueJob<TOutput>(params: {
  endpointPath: string;
  input: Record<string, unknown>;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<TOutput> {
  const falKey = readSecret('FAL_KEY');
  if (!falKey) {
    throw new Error('FAL_KEY belum tersedia di Secrets server.');
  }

  const cleanPath = params.endpointPath.replace(/^\/+/, '');
  const submitRes = await fetch(`https://queue.fal.run/${cleanPath}`, {
    method: 'POST',
    headers: {
      Authorization: `Key ${falKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(params.input),
    signal: params.signal ?? AbortSignal.timeout(30_000),
  });

  if (!submitRes.ok) {
    const txt = await submitRes.text().catch(() => '');
    throw new Error(`fal.ai gagal memulai job (${submitRes.status}): ${txt.slice(0, 180) || submitRes.statusText}`);
  }

  const submitted = (await submitRes.json()) as FalQueueSubmitResponse;
  if (!submitted.status_url || !submitted.response_url) {
    throw new Error('Respons antrean fal.ai tidak lengkap.');
  }

  const statusUrl = assertSafeRemoteMediaUrl(submitted.status_url, ['queue.fal.run', 'fal.run', 'fal.ai']).toString();
  const responseUrl = assertSafeRemoteMediaUrl(submitted.response_url, ['queue.fal.run', 'fal.run', 'fal.ai']).toString();

  const deadline = Date.now() + (params.timeoutMs ?? 120_000);
  while (Date.now() < deadline) {
    if (params.signal?.aborted) {
      throw new Error('Proses dibatalkan oleh pengguna.');
    }
    const statusRes = await fetch(statusUrl, {
      headers: { Authorization: `Key ${falKey}` },
      signal: params.signal ?? AbortSignal.timeout(15_000),
    });
    if (!statusRes.ok) {
      throw new Error(`Gagal memeriksa status fal.ai (${statusRes.status}).`);
    }
    const statusJson = (await statusRes.json()) as FalQueueStatusResponse;
    if (statusJson.status === 'COMPLETED') {
      const resultRes = await fetch(responseUrl, {
        headers: { Authorization: `Key ${falKey}` },
        signal: params.signal ?? AbortSignal.timeout(30_000),
      });
      if (!resultRes.ok) {
        const errBody = await resultRes.text().catch(() => '');
        throw new Error(`Gagal mengambil hasil fal.ai (${resultRes.status}): ${errBody.slice(0, 140)}`);
      }
      return (await resultRes.json()) as TOutput;
    }
    if (statusJson.status === 'FAILED') {
      throw new Error(statusJson.error || 'Pemrosesan pada fal.ai gagal.');
    }
    await new Promise((r) => setTimeout(r, 2000));
  }

  throw new Error('Batas waktu tunggu antrean fal.ai terlampaui.');
}

function resolveFalPhotoEndpoint(modelId: string, mode: PhotoToolMode, hasSourceImg: boolean): {
  endpoint: string;
  normalizedModelId: string;
} {
  if (modelId === 'fal-bria-rmbg' || mode === 'remove-bg') {
    return { endpoint: 'fal-ai/bria/background/remove', normalizedModelId: 'fal-bria-rmbg' };
  }
  if (modelId === 'fal-aurasr' || mode === 'upscale' || mode === 'restore') {
    return { endpoint: 'fal-ai/aura-sr', normalizedModelId: 'fal-aurasr' };
  }
  if (
    modelId === 'fal-flux-kontext' ||
    (hasSourceImg &&
      (mode === 'image-to-image' ||
        mode === 'edit-image' ||
        mode === 'remove-object' ||
        mode === 'style-transfer' ||
        mode === 'variation'))
  ) {
    return { endpoint: 'fal-ai/flux-pro/kontext', normalizedModelId: 'fal-flux-kontext' };
  }
  return { endpoint: 'fal-ai/flux-2-pro', normalizedModelId: 'fal-flux-2-pro' };
}

export async function generateFalPhoto(params: {
  modelId: string;
  mode: PhotoToolMode;
  prompt: string;
  aspectRatio: AspectRatioOption;
  referenceImageUrls?: string[];
}): Promise<{ buffer: Buffer; mimeType: string; modelUsed: string; providerName: string }> {
  const refPath = (params.referenceImageUrls ?? [])
    .map((u) => resolveAssetOrMediaPath(u))
    .find((p): p is string => Boolean(p && fs.existsSync(p)));

  const { endpoint, normalizedModelId } = resolveFalPhotoEndpoint(
    params.modelId,
    params.mode,
    Boolean(refPath)
  );

  if (
    (normalizedModelId === 'fal-bria-rmbg' ||
      normalizedModelId === 'fal-aurasr' ||
      normalizedModelId === 'fal-flux-kontext') &&
    !refPath
  ) {
    throw new Error('Mode atau model ini memerlukan foto sumber / referensi terlebih dahulu.');
  }

  const reservation = await reserveQuotaSlot(
    true,
    {
      studio: 'photo',
      operation: `Foto AI Pro (${params.mode})`,
      provider: 'fal.ai (Berbayar)',
      model: normalizedModelId,
      unit: 'request',
    },
    isFalConfigured()
  );
  if (!reservation.allowed) {
    throw new Error(reservation.reason);
  }

  try {
    const dims = aspectRatioToDimensions(params.aspectRatio);
    let input: Record<string, unknown>;

    if (normalizedModelId === 'fal-bria-rmbg' && refPath) {
      input = { image_url: localImageToDataUri(refPath) };
    } else if (normalizedModelId === 'fal-aurasr' && refPath) {
      input = {
        image_url: localImageToDataUri(refPath),
        upscaling_factor: 4,
      };
    } else if (normalizedModelId === 'fal-flux-kontext' && refPath) {
      input = {
        prompt: params.prompt,
        image_url: localImageToDataUri(refPath),
        aspect_ratio: dims.falKontextAspect,
        output_format: 'png',
      };
    } else {
      input = {
        prompt: params.prompt,
        image_size: dims.falImageSize,
        output_format: 'png',
      };
    }

    const result = await executeFalQueueJob<{
      image?: { url?: string };
      images?: Array<{ url?: string }>;
    }>({
      endpointPath: endpoint,
      input,
      timeoutMs: 90_000,
    });

    const outUrl = result.image?.url || result.images?.[0]?.url;
    if (!outUrl) {
      throw new Error('fal.ai tidak mengembalikan URL gambar hasil.');
    }

    const downloaded = await fetchSafeRemoteMediaBuffer({
      url: outUrl,
      expectedKind: 'image',
      maxBytes: 25 * 1024 * 1024,
    });

    await settleQuotaSlot(reservation.transactionId, undefined, `fal.ai ${normalizedModelId} selesai.`);
    return {
      buffer: downloaded.buffer,
      mimeType: downloaded.mimeType,
      modelUsed: normalizedModelId,
      providerName: 'fal.ai (Berbayar)',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal memproses gambar lewat fal.ai.';
    await refundQuotaSlot(reservation.transactionId, `Refund slot lokal: ${msg.slice(0, 120)}`);
    throw err;
  }
}

export async function generateBflPhoto(params: {
  prompt: string;
  aspectRatio: AspectRatioOption;
}): Promise<{ buffer: Buffer; mimeType: string; modelUsed: string; providerName: string }> {
  const bflKey = readSecret('BFL_API_KEY');
  if (!bflKey) {
    throw new Error('BFL_API_KEY belum tersedia di Secrets server.');
  }

  const reservation = await reserveQuotaSlot(
    true,
    {
      studio: 'photo',
      operation: 'Foto AI Direct (BFL FLUX.2 Pro)',
      provider: 'Black Forest Labs (Berbayar)',
      model: 'bfl-flux-2-pro',
      unit: 'request',
    },
    true
  );
  if (!reservation.allowed) {
    throw new Error(reservation.reason);
  }

  try {
    const dims = aspectRatioToDimensions(params.aspectRatio);
    const submitRes = await fetch('https://api.bfl.ai/v1/flux-2-pro', {
      method: 'POST',
      headers: {
        'x-key': bflKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        prompt: params.prompt,
        width: dims.cfWidth,
        height: dims.cfHeight,
        output_format: 'png',
      }),
      signal: AbortSignal.timeout(30_000),
    });

    if (!submitRes.ok) {
      const txt = await submitRes.text().catch(() => '');
      throw new Error(`BFL API error (${submitRes.status}): ${txt.slice(0, 160)}`);
    }

    const submitJson = (await submitRes.json()) as { polling_url?: string };
    if (!submitJson.polling_url) {
      throw new Error('BFL API tidak mengembalikan polling_url.');
    }

    const pollUrl = assertSafeRemoteMediaUrl(submitJson.polling_url, ['api.bfl.ai', 'bfl.ai']).toString();
    const deadline = Date.now() + 90_000;
    let sampleUrl: string | undefined;

    while (Date.now() < deadline) {
      const pollRes = await fetch(pollUrl, {
        headers: { 'x-key': bflKey },
        signal: AbortSignal.timeout(15_000),
      });
      if (!pollRes.ok) {
        throw new Error(`Gagal polling BFL API (${pollRes.status}).`);
      }
      const pollJson = (await pollRes.json()) as {
        status?: string;
        result?: { sample?: string };
      };
      if (pollJson.status === 'Ready' && pollJson.result?.sample) {
        sampleUrl = pollJson.result.sample;
        break;
      }
      if (pollJson.status === 'Error' || pollJson.status === 'Failed') {
        throw new Error('Pemrosesan BFL API gagal.');
      }
      await new Promise((r) => setTimeout(r, 1500));
    }

    if (!sampleUrl) {
      throw new Error('BFL API timeout sebelum gambar selesai.');
    }

    const downloaded = await fetchSafeRemoteMediaBuffer({
      url: sampleUrl,
      expectedKind: 'image',
      maxBytes: 25 * 1024 * 1024,
    });
    await settleQuotaSlot(reservation.transactionId, undefined, 'BFL FLUX.2 Pro selesai.');
    return {
      buffer: downloaded.buffer,
      mimeType: downloaded.mimeType,
      modelUsed: 'bfl-flux-2-pro',
      providerName: 'Black Forest Labs (Berbayar)',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal membuat gambar via BFL API.';
    await refundQuotaSlot(reservation.transactionId, `Refund slot lokal: ${msg.slice(0, 120)}`);
    throw err;
  }
}

export async function transcribeWithDeepgram(params: {
  filePath: string;
  maxDurationSec?: number;
}): Promise<{ transcript: string; cues: SubtitleCue[]; modelUsed: string }> {
  const apiKey = readSecret('DEEPGRAM_API_KEY');
  if (!apiKey) {
    throw new Error('DEEPGRAM_API_KEY belum tersedia di Secrets server.');
  }

  const reservation = await reserveQuotaSlot(
    true,
    {
      studio: 'clips',
      operation: 'Transkrip Diarization (Deepgram Nova-3)',
      provider: 'Deepgram (Kredit/Berbayar)',
      model: 'deepgram-nova-3',
      unit: 'request',
    },
    true
  );
  if (!reservation.allowed) {
    throw new Error(reservation.reason);
  }

  try {
    const audioBuffer = fs.readFileSync(params.filePath);
    const res = await fetch(
      'https://api.deepgram.com/v1/listen?model=nova-3&smart_format=true&diarize=true&utterances=true&detect_language=true',
      {
        method: 'POST',
        headers: {
          Authorization: `Token ${apiKey}`,
          'Content-Type': 'audio/mpeg',
        },
        body: audioBuffer,
        signal: AbortSignal.timeout(60_000),
      }
    );

    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`Deepgram error (${res.status}): ${txt.slice(0, 160)}`);
    }

    const json = (await res.json()) as {
      results?: {
        channels?: Array<{ alternatives?: Array<{ transcript?: string }> }>;
        utterances?: Array<{ start?: number; end?: number; transcript?: string; speaker?: number }>;
      };
    };

    const transcript = (json.results?.channels?.[0]?.alternatives?.[0]?.transcript || '').trim();
    const rawSegments = (json.results?.utterances ?? []).map((u) => ({
      start: u.start,
      end: u.end,
      text: u.speaker !== undefined ? `[P${u.speaker + 1}] ${u.transcript || ''}` : u.transcript || '',
    }));
    const cues = groqVerboseJsonToCues(rawSegments, params.maxDurationSec ?? 600);

    await settleQuotaSlot(reservation.transactionId, undefined, 'Deepgram Nova-3 selesai.');
    return {
      transcript,
      cues,
      modelUsed: 'deepgram-nova-3',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal mentranskripsi dengan Deepgram.';
    await refundQuotaSlot(reservation.transactionId, `Refund slot lokal: ${msg.slice(0, 120)}`);
    throw err;
  }
}

export async function generateFalAiVideo(params: {
  modelId: 'fal-hailuo-video' | 'fal-wan-video';
  prompt: string;
  aspectRatio: AspectRatioOption;
  referenceImageUrl?: string;
  signal?: AbortSignal;
}): Promise<{ buffer: Buffer; mimeType: string; modelUsed: string }> {
  const refPath = params.referenceImageUrl ? resolveAssetOrMediaPath(params.referenceImageUrl) : null;
  const hasRefImg = Boolean(refPath && fs.existsSync(refPath));

  const endpoint =
    params.modelId === 'fal-wan-video'
      ? hasRefImg
        ? 'fal-ai/wan-25-preview/image-to-video'
        : 'fal-ai/wan-25-preview/text-to-video'
      : hasRefImg
      ? 'fal-ai/minimax/hailuo-02/standard/image-to-video'
      : 'fal-ai/minimax/hailuo-02/standard/text-to-video';

  const reservation = await reserveQuotaSlot(
    true,
    {
      studio: 'video',
      operation: 'Video Generatif AI (Berbayar)',
      provider: 'fal.ai Video (Berbayar)',
      model: params.modelId,
      unit: 'request',
    },
    isFalConfigured()
  );
  if (!reservation.allowed) {
    throw new Error(reservation.reason);
  }

  try {
    const dims = aspectRatioToDimensions(params.aspectRatio);
    const input: Record<string, unknown> = {
      prompt: params.prompt.slice(0, 1500),
    };

    if (params.modelId === 'fal-wan-video') {
      input.aspect_ratio = dims.videoAspect;
      input.duration = '5';
      if (hasRefImg && refPath) {
        input.image_url = localImageToDataUri(refPath);
      }
    } else {
      input.duration = '6';
      if (hasRefImg && refPath) {
        input.image_url = localImageToDataUri(refPath);
      }
    }

    const result = await executeFalQueueJob<{ video?: { url?: string } }>({
      endpointPath: endpoint,
      input,
      timeoutMs: 180_000,
      signal: params.signal,
    });

    const videoUrl = result.video?.url;
    if (!videoUrl) {
      throw new Error('fal.ai tidak mengembalikan URL video MP4 hasil.');
    }

    const downloaded = await fetchSafeRemoteMediaBuffer({
      url: videoUrl,
      expectedKind: 'video',
      maxBytes: 120 * 1024 * 1024,
      signal: params.signal,
    });

    await settleQuotaSlot(reservation.transactionId, undefined, `Video generatif ${params.modelId} selesai.`);
    return {
      buffer: downloaded.buffer,
      mimeType: downloaded.mimeType,
      modelUsed: params.modelId,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal membuat video generatif fal.ai.';
    await refundQuotaSlot(reservation.transactionId, `Refund slot lokal: ${msg.slice(0, 120)}`);
    throw err;
  }
}
