import fs from 'node:fs';
import net from 'node:net';
import type { AspectRatioOption } from '../../src/shared/types.ts';
import { inspectBufferSignature, type MediaKind } from '../mediaValidation.ts';

export const TRUSTED_MEDIA_HOST_SUFFIXES = [
  'fal.media',
  'v3.fal.media',
  'fal-cdn.net',
  'fal.ai',
  'bfl.ai',
  'bfl.ml',
  'delivery.bfl.ai',
  'cloudflarestorage.com',
  'storage.googleapis.com',
];

function isPrivateOrLoopbackIp(host: string): boolean {
  const clean = host.replace(/^\[|\]$/g, '').toLowerCase();
  const ipVer = net.isIP(clean);
  if (ipVer === 4) {
    const parts = clean.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (ipVer === 6) {
    if (clean === '::' || clean === '::1') return true;
    if (clean.startsWith('fc') || clean.startsWith('fd') || clean.startsWith('fe80')) return true;
    if (clean.startsWith('::ffff:')) {
      return isPrivateOrLoopbackIp(clean.slice(7));
    }
    return false;
  }
  return false;
}

export function assertSafeRemoteMediaUrl(
  rawUrl: string,
  allowedDomainSuffixes: string[] = TRUSTED_MEDIA_HOST_SUFFIXES
): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('URL media eksternal tidak valid.');
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('Hanya URL HTTPS yang diizinkan untuk mengunduh hasil media.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('URL media dengan kredensial tersemat ditolak.');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (
    !hostname ||
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    net.isIP(hostname.replace(/^\[|\]$/g, '')) !== 0 ||
    isPrivateOrLoopbackIp(hostname)
  ) {
    throw new Error('Alamat host media lokal atau privat ditolak demi keamanan.');
  }

  const allowed = allowedDomainSuffixes.some((suffix) => {
    const cleanSuffix = suffix.toLowerCase();
    return hostname === cleanSuffix || hostname.endsWith(`.${cleanSuffix}`);
  });
  if (!allowed) {
    throw new Error(`Host media "${hostname}" tidak termasuk daftar CDN provider resmi.`);
  }

  return parsed;
}

export async function fetchSafeRemoteMediaBuffer(params: {
  url: string;
  expectedKind: Extract<MediaKind, 'image' | 'video'>;
  maxBytes: number;
  allowedDomains?: string[];
  signal?: AbortSignal;
}): Promise<{ buffer: Buffer; mimeType: string; signature: string }> {
  const allowedDomains = params.allowedDomains ?? TRUSTED_MEDIA_HOST_SUFFIXES;
  let currentUrl = assertSafeRemoteMediaUrl(params.url, allowedDomains).toString();
  let response: Response | null = null;

  for (let hop = 0; hop < 3; hop++) {
    const res = await fetch(currentUrl, {
      method: 'GET',
      redirect: 'manual',
      signal: params.signal ?? AbortSignal.timeout(45_000),
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) {
        throw new Error('Redirect unduhan media tidak memiliki tujuan.');
      }
      const nextUrl = new URL(location, currentUrl).toString();
      currentUrl = assertSafeRemoteMediaUrl(nextUrl, allowedDomains).toString();
      continue;
    }

    response = res;
    break;
  }

  if (!response || !response.ok) {
    throw new Error(`Gagal mengunduh media hasil provider (HTTP ${response?.status ?? 'ERR'}).`);
  }

  const contentLen = Number(response.headers.get('content-length') || '0');
  if (Number.isFinite(contentLen) && contentLen > params.maxBytes) {
    throw new Error(`Ukuran media hasil melebihi batas aman ${Math.round(params.maxBytes / (1024 * 1024))} MB.`);
  }

  const arrayBuf = await response.arrayBuffer();
  const buffer = Buffer.from(arrayBuf);
  if (buffer.byteLength === 0 || buffer.byteLength > params.maxBytes) {
    throw new Error('Ukuran berkas hasil provider kosong atau melebihi batas izin.');
  }

  const sig = inspectBufferSignature(buffer);
  if (params.expectedKind === 'image' && sig !== 'jpeg' && sig !== 'png' && sig !== 'webp') {
    throw new Error(`Hasil gambar dari provider bukan JPG/PNG/WebP yang valid (signature: ${sig}).`);
  }
  if (params.expectedKind === 'video' && sig !== 'mp4' && sig !== 'webm') {
    throw new Error(`Hasil video dari provider bukan MP4/WebM yang valid (signature: ${sig}).`);
  }

  const mimeMap: Record<string, string> = {
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
    mp4: 'video/mp4',
    webm: 'video/webm',
  };

  return {
    buffer,
    mimeType: mimeMap[sig] || response.headers.get('content-type') || 'application/octet-stream',
    signature: sig,
  };
}

export function aspectRatioToDimensions(aspectRatio: AspectRatioOption): {
  cfWidth: number;
  cfHeight: number;
  falImageSize: 'square_hd' | 'portrait_16_9' | 'landscape_16_9' | 'landscape_4_3';
  falKontextAspect: '1:1' | '9:16' | '16:9' | '4:3';
  videoAspect: '9:16' | '16:9' | '1:1';
} {
  switch (aspectRatio) {
    case '9:16':
      return {
        cfWidth: 768,
        cfHeight: 1344,
        falImageSize: 'portrait_16_9',
        falKontextAspect: '9:16',
        videoAspect: '9:16',
      };
    case '16:9':
      return {
        cfWidth: 1344,
        cfHeight: 768,
        falImageSize: 'landscape_16_9',
        falKontextAspect: '16:9',
        videoAspect: '16:9',
      };
    case '4:3':
      return {
        cfWidth: 1024,
        cfHeight: 768,
        falImageSize: 'landscape_4_3',
        falKontextAspect: '4:3',
        videoAspect: '16:9',
      };
    case '1:1':
    default:
      return {
        cfWidth: 1024,
        cfHeight: 1024,
        falImageSize: 'square_hd',
        falKontextAspect: '1:1',
        videoAspect: '1:1',
      };
  }
}

export function localImageToDataUri(filePath: string): string {
  const raw = fs.readFileSync(filePath);
  const sig = inspectBufferSignature(raw);
  const mime = sig === 'png' ? 'image/png' : sig === 'webp' ? 'image/webp' : 'image/jpeg';
  return `data:${mime};base64,${raw.toString('base64')}`;
}
