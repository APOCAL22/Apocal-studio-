import fs from 'node:fs';
import path from 'node:path';
import type { AspectRatioOption, ProviderAvailability, SubtitleCue } from '../../src/shared/types.ts';
import { groqVerboseJsonToCues } from '../../src/shared/studioLogic.ts';
import { inspectBufferSignature } from '../mediaValidation.ts';
import { refundQuotaSlot, reserveQuotaSlot, settleQuotaSlot } from '../storage.ts';
import { aspectRatioToDimensions } from './providerHelpers.ts';

function readSecret(name: string): string | undefined {
  const val = process.env[name]?.trim();
  if (!val || val.startsWith('MY_')) return undefined;
  return val;
}

export function isGeminiConfigured(): boolean {
  return Boolean(readSecret('GEMINI_API_KEY'));
}

export function isCloudflareConfigured(): boolean {
  return Boolean(readSecret('CLOUDFLARE_ACCOUNT_ID') && readSecret('CLOUDFLARE_API_TOKEN'));
}

export function isGroqConfigured(): boolean {
  return Boolean(readSecret('GROQ_API_KEY'));
}

export function isOpenRouterConfigured(): boolean {
  return Boolean(readSecret('OPENROUTER_API_KEY'));
}

export function isCerebrasConfigured(): boolean {
  return Boolean(readSecret('CEREBRAS_API_KEY'));
}

export function getProviderAvailability(): ProviderAvailability {
  return {
    gemini: isGeminiConfigured(),
    cloudflare: isCloudflareConfigured(),
    groq: isGroqConfigured(),
    openrouter: isOpenRouterConfigured(),
    cerebras: isCerebrasConfigured(),
    fal: Boolean(readSecret('FAL_KEY')),
    bfl: Boolean(readSecret('BFL_API_KEY')),
    deepgram: Boolean(readSecret('DEEPGRAM_API_KEY')),
  };
}

const NETWORK_ERROR_RE = /fetch failed|timeout|timed out|aborted|aborterror|econnrefused|enotfound|econnreset|etimedout|network/i;

export function redactSecrets(input: string): string {
  return String(input || '')
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, '[REDACTED]')
    .replace(/gsk_[0-9A-Za-z_-]{10,}/g, '[REDACTED]')
    .replace(/sk-or-[0-9A-Za-z_-]{10,}/g, '[REDACTED]')
    .replace(/csk-[0-9A-Za-z_-]{10,}/g, '[REDACTED]')
    .replace(/fal_[0-9A-Za-z_-]{8,}/g, '[REDACTED]')
    .replace(/(Bearer|Key|Token)\s+[0-9A-Za-z._:-]{8,}/gi, '$1 [REDACTED]');
}

function formatUpstreamHttpError(providerLabel: string, status: number, rawBody: string, quotaHint?: string): string {
  const cleanBody = redactSecrets(rawBody).trim().slice(0, 180);
  if (status === 401 || status === 403) {
    return `Autentikasi ${providerLabel} ditolak (${status}). Periksa API key/token pada panel Secrets server.`;
  }
  if (status === 429) {
    return quotaHint || `Kuota gratis ${providerLabel} sementara penuh atau habis (429).`;
  }
  return `${providerLabel} error (${status}): ${cleanBody || 'Gagal memproses permintaan.'}`;
}

function formatNetworkFailure(providerLabel: string, err: unknown): Error {
  const raw = err instanceof Error ? err.message : String(err);
  const name = err instanceof Error ? err.name : '';
  const safe = redactSecrets(raw);
  if (name === 'TimeoutError' || name === 'AbortError' || NETWORK_ERROR_RE.test(`${name} ${safe}`)) {
    return new Error(`Gagal terhubung ke server ${providerLabel} (koneksi atau batas waktu habis).`);
  }
  return err instanceof Error ? new Error(safe) : new Error(safe);
}

export async function generateCloudflareFluxImage(params: {
  prompt: string;
  aspectRatio: AspectRatioOption;
}): Promise<{ buffer: Buffer; mimeType: string; modelUsed: string }> {
  const accountId = readSecret('CLOUDFLARE_ACCOUNT_ID');
  const apiToken = readSecret('CLOUDFLARE_API_TOKEN');
  if (!accountId || !apiToken) {
    throw new Error(
      'CLOUDFLARE_ACCOUNT_ID dan CLOUDFLARE_API_TOKEN belum tersedia di Secrets server.'
    );
  }

  const reservation = await reserveQuotaSlot(
    false,
    {
      studio: 'photo',
      operation: 'Text-to-Image Gratis (Cloudflare FLUX.1)',
      provider: 'Cloudflare Workers AI (Gratis Harian)',
      model: 'cloudflare-flux-1-schnell',
      unit: 'request',
    },
    true
  );
  if (!reservation.allowed) {
    throw new Error(reservation.reason);
  }

  try {
    const dims = aspectRatioToDimensions(params.aspectRatio);
    const endpoint = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(
      accountId
    )}/ai/run/@cf/black-forest-labs/flux-1-schnell`;

    let res: Response;
    try {
      res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          prompt: params.prompt.slice(0, 2000),
          steps: 4,
          width: dims.cfWidth,
          height: dims.cfHeight,
        }),
        signal: AbortSignal.timeout(45_000),
      });
    } catch (netErr) {
      throw formatNetworkFailure('Cloudflare Workers AI', netErr);
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(
        formatUpstreamHttpError(
          'Cloudflare Workers AI',
          res.status,
          errText,
          'Kuota gratis Cloudflare Workers AI (10.000 neurons/hari) sedang penuh atau habis (429).'
        )
      );
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    let buffer: Buffer;
    if (contentType.includes('application/json')) {
      const json = (await res.json()) as {
        success?: boolean;
        result?: { image?: string };
        errors?: Array<{ message?: string }>;
      };
      if (json.success === false || !json.result?.image) {
        const reason = json.errors?.[0]?.message || 'Cloudflare tidak mengembalikan data gambar.';
        throw new Error(redactSecrets(reason));
      }
      buffer = Buffer.from(json.result.image, 'base64');
    } else {
      buffer = Buffer.from(await res.arrayBuffer());
    }

    const sig = inspectBufferSignature(buffer);
    if (sig !== 'jpeg' && sig !== 'png' && sig !== 'webp') {
      throw new Error(`Output Cloudflare bukan format gambar yang valid (signature: ${sig}).`);
    }

    const mimeType = sig === 'png' ? 'image/png' : sig === 'webp' ? 'image/webp' : 'image/jpeg';
    await settleQuotaSlot(reservation.transactionId, undefined, 'Cloudflare FLUX.1 Schnell selesai (Rp 0).');
    return {
      buffer,
      mimeType,
      modelUsed: 'cloudflare-flux-1-schnell',
    };
  } catch (err) {
    const safeErr = formatNetworkFailure('Cloudflare Workers AI', err);
    await refundQuotaSlot(reservation.transactionId, `Refund otomatis: ${safeErr.message.slice(0, 120)}`);
    throw safeErr;
  }
}

export async function transcribeWithGroqWhisper(params: {
  filePath: string;
  maxDurationSec?: number;
}): Promise<{ transcript: string; cues: SubtitleCue[]; modelUsed: string }> {
  const apiKey = readSecret('GROQ_API_KEY');
  if (!apiKey) {
    throw new Error('GROQ_API_KEY belum tersedia di Secrets server.');
  }

  const stat = fs.statSync(params.filePath);
  if (stat.size > 25 * 1024 * 1024) {
    throw new Error('Ukuran audio melebihi batas unggahan 25 MB pada Groq Whisper Free Tier.');
  }

  const reservation = await reserveQuotaSlot(
    false,
    {
      studio: 'clips',
      operation: 'Transkripsi Audio Cepat (Groq Whisper)',
      provider: 'Groq Cloud STT (Gratis Harian)',
      model: 'groq-whisper-v3-turbo',
      unit: 'request',
    },
    true
  );
  if (!reservation.allowed) {
    throw new Error(reservation.reason);
  }

  try {
    const fileBuf = fs.readFileSync(params.filePath);
    const filename = path.basename(params.filePath);
    const ext = path.extname(filename).toLowerCase();
    const mime =
      ext === '.wav' ? 'audio/wav' : ext === '.webm' ? 'audio/webm' : ext === '.ogg' ? 'audio/ogg' : 'audio/mpeg';

    const form = new FormData();
    form.append('file', new Blob([fileBuf], { type: mime }), filename || 'audio.mp3');
    form.append('model', 'whisper-large-v3-turbo');
    form.append('response_format', 'verbose_json');
    form.append('temperature', '0');

    let res: Response;
    try {
      res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
        },
        body: form,
        signal: AbortSignal.timeout(60_000),
      });
    } catch (netErr) {
      throw formatNetworkFailure('Groq Whisper STT', netErr);
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(
        formatUpstreamHttpError(
          'Groq Whisper STT',
          res.status,
          errText,
          'Kuota gratis Groq Whisper sementara penuh atau habis (429).'
        )
      );
    }

    const json = (await res.json()) as {
      text?: string;
      segments?: Array<{ start?: number; end?: number; text?: string }>;
    };

    const transcript = (json.text || '').trim();
    const cues = groqVerboseJsonToCues(json.segments ?? [], params.maxDurationSec ?? 600);

    await settleQuotaSlot(reservation.transactionId, undefined, 'Groq Whisper v3 Turbo selesai (Rp 0).');
    return {
      transcript,
      cues,
      modelUsed: 'groq-whisper-v3-turbo',
    };
  } catch (err) {
    const safeErr = formatNetworkFailure('Groq Whisper STT', err);
    await refundQuotaSlot(reservation.transactionId, `Refund otomatis: ${safeErr.message.slice(0, 120)}`);
    throw safeErr;
  }
}

/**
 * Strictly free-only LLM fallback (OpenRouter :free or Cerebras Free Tier).
 * NEVER uses paid model IDs and never fabricates fallback responses.
 */
export async function completeWithFreeOpenAICompatFallback(params: {
  systemInstruction?: string;
  userPrompt: string;
  expectJson?: boolean;
}): Promise<{ text: string; modelUsed: string } | null> {
  const openRouterKey = readSecret('OPENROUTER_API_KEY');
  const cerebrasKey = readSecret('CEREBRAS_API_KEY');
  if (!openRouterKey && !cerebrasKey) {
    return null;
  }

  const messages = [
    ...(params.systemInstruction
      ? [{ role: 'system', content: params.systemInstruction }]
      : []),
    { role: 'user', content: params.userPrompt },
  ];

  const failures: string[] = [];

  // Try OpenRouter strictly :free router first if configured
  if (openRouterKey) {
    try {
      const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${openRouterKey}`,
          'Content-Type': 'application/json',
          'X-Title': 'APOCAL STUDIO',
        },
        body: JSON.stringify({
          model: 'openrouter/free',
          messages,
          ...(params.expectJson ? { response_format: { type: 'json_object' } } : {}),
        }),
        signal: AbortSignal.timeout(30_000),
      });
      if (res.ok) {
        const json = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const text = (json.choices?.[0]?.message?.content || '').trim();
        if (text) {
          return { text, modelUsed: 'openrouter/free' };
        }
        failures.push('OpenRouter Free mengembalikan respons kosong.');
      } else {
        const errText = await res.text().catch(() => '');
        failures.push(formatUpstreamHttpError('OpenRouter Free', res.status, errText));
      }
    } catch (err) {
      failures.push(formatNetworkFailure('OpenRouter Free', err).message);
    }
  }

  if (cerebrasKey) {
    try {
      const res = await fetch('https://api.cerebras.ai/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cerebrasKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: 'llama-3.3-70b',
          messages,
          ...(params.expectJson ? { response_format: { type: 'json_object' } } : {}),
        }),
        signal: AbortSignal.timeout(30_000),
      });
      if (res.ok) {
        const json = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const text = (json.choices?.[0]?.message?.content || '').trim();
        if (text) {
          return { text, modelUsed: 'cerebras/llama-3.3-70b' };
        }
        failures.push('Cerebras Free mengembalikan respons kosong.');
      } else {
        const errText = await res.text().catch(() => '');
        failures.push(formatUpstreamHttpError('Cerebras Free', res.status, errText));
      }
    } catch (err) {
      failures.push(formatNetworkFailure('Cerebras Free', err).message);
    }
  }

  if (failures.length > 0) {
    throw new Error(failures.join(' | '));
  }
  return null;
}
