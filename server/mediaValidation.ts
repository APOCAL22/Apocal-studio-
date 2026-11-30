import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export type MediaKind = 'image' | 'audio' | 'video';

export type DetectedSignature =
  | 'jpeg'
  | 'png'
  | 'webp'
  | 'mp4'
  | 'webm'
  | 'wav'
  | 'mp3'
  | 'ogg'
  | 'unknown';

export interface MediaValidationOutcome {
  signature: DetectedSignature;
  durationSec?: number;
  width?: number;
  height?: number;
  hasAudio?: boolean;
}

const EXPECTED_SIGNATURES: Record<MediaKind, Set<DetectedSignature>> = {
  image: new Set(['jpeg', 'png', 'webp']),
  video: new Set(['mp4', 'webm']),
  audio: new Set(['wav', 'mp3', 'ogg', 'webm', 'mp4']),
};

const ALLOWED_EXTENSIONS: Record<MediaKind, Set<string>> = {
  image: new Set(['.jpg', '.jpeg', '.png', '.webp']),
  video: new Set(['.mp4', '.mov', '.webm', '.mkv', '.m4v']),
  audio: new Set(['.mp3', '.wav', '.ogg', '.webm', '.m4a', '.aac']),
};

export function inspectBufferSignature(buf: Buffer): DetectedSignature {
  if (buf.length < 4) return 'unknown';

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'png';
  }

  // RIFF container: WEBP or WAVE
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF') {
    const fourcc = buf.toString('ascii', 8, 12);
    if (fourcc === 'WEBP') return 'webp';
    if (fourcc === 'WAVE') return 'wav';
  }

  // ISO BMFF (MP4 / MOV / M4A): 'ftyp' at offset 4..7
  if (buf.length >= 12 && buf.toString('ascii', 4, 8) === 'ftyp') {
    return 'mp4';
  }

  // EBML (WebM / Matroska): 1A 45 DF A3
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) {
    return 'webm';
  }

  // OGG: 'OggS'
  if (buf.toString('ascii', 0, 4) === 'OggS') {
    return 'ogg';
  }

  // MP3: 'ID3' tag or MPEG ADTS/MP3 frame sync
  if (buf.toString('ascii', 0, 3) === 'ID3') {
    return 'mp3';
  }
  if (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0 && (buf[1] & 0x06) !== 0x00) {
    return 'mp3';
  }

  return 'unknown';
}

export function inspectFileSignature(filePath: string): DetectedSignature {
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.alloc(64);
    const bytesRead = fs.readSync(fd, buf, 0, 64, 0);
    return inspectBufferSignature(buf.subarray(0, bytesRead));
  } finally {
    fs.closeSync(fd);
  }
}

async function runFfprobeJson(filePath: string): Promise<{
  format?: { duration?: string; format_name?: string };
  streams?: Array<{ codec_type?: string; width?: number; height?: number }>;
}> {
  const { stdout } = await execFileAsync(
    'ffprobe',
    ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', filePath],
    { timeout: 15000 }
  );
  return JSON.parse(stdout || '{}');
}

export async function validateUploadedMedia(params: {
  filePath: string;
  originalName: string;
  declaredMime: string;
  allowedMimes: Set<string>;
  kind: MediaKind;
  maxBytes: number;
}): Promise<MediaValidationOutcome> {
  const cleanup = () => {
    if (fs.existsSync(params.filePath)) {
      fs.rmSync(params.filePath, { force: true });
    }
  };

  try {
    if (!fs.existsSync(params.filePath)) {
      throw new Error('Berkas unggahan tidak ditemukan di server.');
    }

    const stat = fs.statSync(params.filePath);
    if (stat.size <= 0) {
      throw new Error('Berkas kosong (0 byte) ditolak.');
    }
    if (stat.size > params.maxBytes) {
      throw new Error(`Ukuran berkas melebihi batas maksimal ${Math.round(params.maxBytes / (1024 * 1024))} MB.`);
    }

    if (!params.allowedMimes.has(params.declaredMime)) {
      throw new Error(`Tipe MIME "${params.declaredMime}" tidak diizinkan.`);
    }

    const ext = path.extname(params.originalName || params.filePath).toLowerCase();
    if (ext && !ALLOWED_EXTENSIONS[params.kind].has(ext)) {
      throw new Error(`Ekstensi berkas "${ext}" tidak sesuai untuk kategori ${params.kind}.`);
    }

    const signature = inspectFileSignature(params.filePath);
    if (!EXPECTED_SIGNATURES[params.kind].has(signature)) {
      throw new Error(
        `Isi berkas tidak cocok dengan format ${params.kind} yang valid (signature: ${signature}).`
      );
    }

    const probed = await runFfprobeJson(params.filePath);
    const streams = probed.streams ?? [];

    if (params.kind === 'image') {
      const imgStream = streams.find((s) => s.codec_type === 'video');
      if (!imgStream || !imgStream.width || !imgStream.height || imgStream.width <= 0 || imgStream.height <= 0) {
        throw new Error('Berkas gambar rusak atau tidak memiliki dimensi gambar yang valid.');
      }
      return {
        signature,
        width: imgStream.width,
        height: imgStream.height,
      };
    }

    if (params.kind === 'video') {
      const vidStream = streams.find((s) => s.codec_type === 'video');
      const audStream = streams.find((s) => s.codec_type === 'audio');
      const durationSec = Number(probed.format?.duration || '0');
      if (!vidStream || !vidStream.width || !vidStream.height || !Number.isFinite(durationSec) || durationSec <= 0) {
        throw new Error('Berkas video tidak memiliki stream video atau durasi yang valid.');
      }
      return {
        signature,
        durationSec: Number(durationSec.toFixed(2)),
        width: vidStream.width,
        height: vidStream.height,
        hasAudio: Boolean(audStream),
      };
    }

    // Audio
    const audStream = streams.find((s) => s.codec_type === 'audio');
    const durationSec = Number(probed.format?.duration || '0');
    if (!audStream || !Number.isFinite(durationSec) || durationSec <= 0) {
      throw new Error('Berkas audio tidak memiliki trek suara atau durasi yang valid.');
    }
    return {
      signature,
      durationSec: Number(durationSec.toFixed(2)),
      hasAudio: true,
    };
  } catch (err) {
    cleanup();
    throw err;
  }
}
