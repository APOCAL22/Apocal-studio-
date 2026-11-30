import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { AspectRatioOption, StoryboardScene } from '../src/shared/types.ts';
import { MEDIA_FOLDERS, resolveAssetOrMediaPath } from './storage.ts';

const execFileAsync = promisify(execFile);

export interface MediaProbeResult {
  durationSec: number;
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
}

export interface LoudnessResult {
  meanVolumeDb: number;
  maxVolumeDb: number;
  recommendation: string;
}

function parseFrameRate(raw?: string): number {
  if (!raw) return 30;
  const [numStr, denStr] = raw.split('/');
  const num = Number(numStr);
  const den = Number(denStr || '1');
  if (!Number.isFinite(num) || !Number.isFinite(den) || den === 0) return 30;
  return Math.round((num / den) * 100) / 100;
}

export async function probeMedia(filePath: string): Promise<MediaProbeResult> {
  const { stdout } = await execFileAsync(
    'ffprobe',
    ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', filePath],
    { timeout: 15000 }
  );
  const parsed = JSON.parse(stdout || '{}') as {
    format?: { duration?: string };
    streams?: Array<{
      codec_type?: string;
      width?: number;
      height?: number;
      r_frame_rate?: string;
    }>;
  };
  const videoStream = parsed.streams?.find((s) => s.codec_type === 'video');
  const audioStream = parsed.streams?.find((s) => s.codec_type === 'audio');
  if (!videoStream && !audioStream) {
    throw new Error('Berkas media tidak memiliki stream video atau audio yang valid.');
  }
  const rawDuration = Number(parsed.format?.duration || '0');
  if (!Number.isFinite(rawDuration) || rawDuration <= 0) {
    throw new Error('Durasi berkas media tidak valid atau bernilai nol.');
  }

  return {
    durationSec: Number(rawDuration.toFixed(2)),
    width: videoStream?.width || 0,
    height: videoStream?.height || 0,
    fps: parseFrameRate(videoStream?.r_frame_rate),
    hasAudio: Boolean(audioStream),
  };
}

export async function analyzeAudioLoudness(filePath: string): Promise<LoudnessResult> {
  try {
    const { stderr } = await execFileAsync('ffmpeg', [
      '-i', filePath,
      '-af', 'volumedetect',
      '-vn',
      '-sn',
      '-dn',
      '-f', 'null',
      '-',
    ]);
    const meanMatch = stderr.match(/mean_volume:\s*([-\d.]+)\s*dB/);
    const maxMatch = stderr.match(/max_volume:\s*([-\d.]+)\s*dB/);
    const meanVolumeDb = meanMatch ? Number(meanMatch[1]) : -20;
    const maxVolumeDb = maxMatch ? Number(maxMatch[1]) : -3;

    let recommendation = 'Level audio seimbang dan siap diproses.';
    if (meanVolumeDb < -28) {
      recommendation = 'Volume suara agak pelan; disarankan normalisasi audio otomatis saat ekspor.';
    } else if (maxVolumeDb > -0.5) {
      recommendation = 'Puncak suara mendekati distorsi (clipping); jaga penguatan di bawah 0 dB.';
    }

    return { meanVolumeDb, maxVolumeDb, recommendation };
  } catch {
    return {
      meanVolumeDb: -20,
      maxVolumeDb: -3,
      recommendation: 'Tidak ada trek audio atau analisis volume dilewati.',
    };
  }
}

export async function extractAudioForTranscription(
  videoPath: string,
  outMp3Path: string,
  signal?: AbortSignal
): Promise<boolean> {
  try {
    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-i', videoPath,
        '-vn',
        '-ac', '1',
        '-ar', '16000',
        '-b:a', '48k',
        '-t', '180',
        outMp3Path,
      ],
      { timeout: 60000, signal }
    );
    return fs.existsSync(outMp3Path) && fs.statSync(outMp3Path).size > 500;
  } catch (err) {
    if (fs.existsSync(outMp3Path)) fs.rmSync(outMp3Path, { force: true });
    if (signal?.aborted) throw err;
    return false;
  }
}

export async function extractFrameThumbnail(
  videoPath: string,
  timeSec: number,
  outJpgPath: string,
  signal?: AbortSignal
): Promise<void> {
  const safeTime = Math.max(0.05, timeSec);
  try {
    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-ss', safeTime.toFixed(2),
        '-i', videoPath,
        '-vframes', '1',
        '-q:v', '2',
        outJpgPath,
      ],
      { timeout: 20000, signal }
    );
  } catch (err) {
    if (fs.existsSync(outJpgPath)) fs.rmSync(outJpgPath, { force: true });
    throw err;
  }
}

export async function createDemoSampleVideo(outputPath: string): Promise<void> {
  // Generates a genuine 14s 1280x720 MP4 with 3 visually distinct chapters and harmonic audio
  const filterComplex = [
    'color=c=#1E293B:s=1280x720:d=5[c1]',
    'color=c=#7C2D12:s=1280x720:d=5[c2]',
    'color=c=#14532D:s=1280x720:d=4[c3]',
    '[c1]drawtext=text=\'BAB 1 - KENAPA KONTEN PAGI RAMAI?\':fontcolor=white:fontsize=44:x=(w-text_w)/2:y=(h-text_h)/2-20,drawtext=text=\'00.00 - Hook Pembuka\':fontcolor=#FDBA74:fontsize=28:x=(w-text_w)/2:y=(h-text_h)/2+40[v1]',
    '[c2]drawtext=text=\'BAB 2 - FAKTA MENGEJUTKAN ALGORITMA\':fontcolor=white:fontsize=42:x=(w-text_w)/2:y=(h-text_h)/2-20,drawtext=text=\'3 Detik Pertama Menentukan Retensi\':fontcolor=#FED7AA:fontsize=28:x=(w-text_w)/2:y=(h-text_h)/2+40[v2]',
    '[c3]drawtext=text=\'BAB 3 - TIPS PRAKTIS HARI INI\':fontcolor=white:fontsize=44:x=(w-text_w)/2:y=(h-text_h)/2-20,drawtext=text=\'Simpan dan bagikan ke tim kreatifmu\':fontcolor=#BBF7D0:fontsize=28:x=(w-text_w)/2:y=(h-text_h)/2+40[v3]',
    '[v1][v2][v3]concat=n=3:v=1:a=0,format=yuv420p[vout]',
  ].join(';');

  await execFileAsync('ffmpeg', [
    '-y',
    '-f', 'lavfi',
    '-i', 'sine=frequency=330:duration=14:sample_rate=44100',
    '-filter_complex', filterComplex,
    '-map', '[vout]',
    '-map', '0:a',
    '-af', 'volume=0.12',
    '-c:v', 'libx264',
    '-preset', 'ultrafast',
    '-pix_fmt', 'yuv420p',
    '-c:a', 'aac',
    '-shortest',
    outputPath,
  ]);
}

function getDimensionsForAspect(aspect: AspectRatioOption): { width: number; height: number } {
  switch (aspect) {
    case '9:16':
      return { width: 720, height: 1280 };
    case '1:1':
      return { width: 720, height: 720 };
    case '4:3':
      return { width: 960, height: 720 };
    case '16:9':
    default:
      return { width: 1280, height: 720 };
  }
}

function escapeDrawtext(input: string): string {
  return input
    .replace(/\\/g, '\\\\')
    .replace(/:/g, '\\:')
    .replace(/'/g, "\\'")
    .replace(/%/g, '\\%')
    .replace(/\n/g, ' ')
    .slice(0, 90);
}

function escapeFilterPath(filePath: string): string {
  return filePath.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
}

export async function renderViralClip(params: {
  inputPath: string;
  outputPath: string;
  startSec: number;
  endSec: number;
  aspectRatio: AspectRatioOption;
  srtPath?: string;
  titleOverlay?: string;
  signal?: AbortSignal;
}): Promise<MediaProbeResult> {
  const { width, height } = getDimensionsForAspect(params.aspectRatio);
  const duration = Math.max(0.5, params.endSec - params.startSec);

  // Smart reframe: blurred background fill + sharp centered subject so any input ratio fits cleanly without clipping faces awkwardly
  const steps: string[] = [
    `[0:v]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},boxblur=18:3[bg]`,
    `[0:v]scale=${width}:${height}:force_original_aspect_ratio=decrease[fg]`,
    `[bg][fg]overlay=(W-w)/2:(H-h)/2[framed]`,
  ];

  let currentLabel = '[framed]';

  if (params.titleOverlay && params.titleOverlay.trim()) {
    const safeTitle = escapeDrawtext(params.titleOverlay.trim());
    steps.push(
      `${currentLabel}drawtext=text='${safeTitle}':fontcolor=white:fontsize=30:box=1:boxcolor=black@0.65:boxborderw=12:x=(w-text_w)/2:y=72[titled]`
    );
    currentLabel = '[titled]';
  }

  if (params.srtPath && fs.existsSync(params.srtPath)) {
    const safeSrt = escapeFilterPath(params.srtPath);
    steps.push(
      `${currentLabel}subtitles='${safeSrt}':force_style='Fontsize=20,PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000,BorderStyle=3,Outline=2,MarginV=56'[subbed]`
    );
    currentLabel = '[subbed]';
  }

  steps.push(`${currentLabel}format=yuv420p[vout]`);

  const args = [
    '-y',
    '-ss', params.startSec.toFixed(2),
    '-t', duration.toFixed(2),
    '-i', params.inputPath,
    '-filter_complex', steps.join(';'),
    '-map', '[vout]',
    '-map', '0:a?',
    '-c:v', 'libx264',
    '-preset', 'veryfast',
    '-crf', '23',
    '-c:a', 'aac',
    '-movflags', '+faststart',
    params.outputPath,
  ];

  try {
    await execFileAsync('ffmpeg', args, { timeout: 120000, signal: params.signal });
    return await validateRenderedVideo(params.outputPath);
  } catch (err) {
    if (fs.existsSync(params.outputPath)) {
      fs.rmSync(params.outputPath, { force: true });
    }
    throw err;
  }
}

export async function validateRenderedVideo(outputPath: string): Promise<MediaProbeResult> {
  if (!fs.existsSync(outputPath)) {
    throw new Error('Berkas video hasil render tidak ditemukan setelah FFmpeg selesai.');
  }
  const size = fs.statSync(outputPath).size;
  if (size < 1024) {
    throw new Error('Berkas video hasil render rusak atau kosong.');
  }
  const probe = await probeMedia(outputPath);
  if (!probe.durationSec || probe.durationSec <= 0) {
    throw new Error('Durasi video hasil render tidak valid.');
  }
  return probe;
}

function buildMotionFilter(
  motion: StoryboardScene['motionInstruction'] | undefined,
  totalFrames: number,
  width: number,
  height: number
): string {
  switch (motion) {
    case 'zoom-out':
      return `zoompan=z='max(1.14-on*0.0012,1.0)':d=${totalFrames}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=${width}x${height}:fps=25`;
    case 'pan-left':
      return `zoompan=z='1.12':d=${totalFrames}:x='max(0,(iw-iw/zoom)*(1-on/${totalFrames}))':y='ih/2-(ih/zoom/2)':s=${width}x${height}:fps=25`;
    case 'pan-right':
      return `zoompan=z='1.12':d=${totalFrames}:x='min(iw-iw/zoom,(iw-iw/zoom)*(on/${totalFrames}))':y='ih/2-(ih/zoom/2)':s=${width}x${height}:fps=25`;
    case 'static':
      return `zoompan=z='1.0':d=${totalFrames}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=${width}x${height}:fps=25`;
    case 'zoom-in':
    default:
      return `zoompan=z='min(zoom+0.0012,1.14)':d=${totalFrames}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=${width}x${height}:fps=25`;
  }
}

export async function renderMultiSceneVideo(params: {
  scenes: StoryboardScene[];
  aspectRatio: AspectRatioOption;
  voiceAudioPath?: string;
  includeAmbientMusic: boolean;
  outputPath: string;
  signal?: AbortSignal;
  onProgress?: (percent: number, detail: string) => void;
}): Promise<MediaProbeResult> {
  const { width, height } = getDimensionsForAspect(params.aspectRatio);
  const tempClips: string[] = [];
  let concatListPath: string | null = null;

  try {
    for (let i = 0; i < params.scenes.length; i++) {
      if (params.signal?.aborted) {
        throw new Error('Proses render dibatalkan oleh pengguna.');
      }
      const scene = params.scenes[i];
      const dur = Math.max(2, Math.min(12, Math.round(scene.durationSec || 4)));
      const clipPath = path.join(MEDIA_FOLDERS.temp, `scene_${Date.now()}_${i}.mp4`);
      tempClips.push(clipPath);

      params.onProgress?.(
        Math.round(15 + (i / Math.max(1, params.scenes.length)) * 55),
        `Merender adegan ${i + 1} dari ${params.scenes.length}: ${scene.title}...`
      );

      const resolvedImg = scene.referenceImageUrl
        ? resolveAssetOrMediaPath(scene.referenceImageUrl)
        : null;

      const caption = escapeDrawtext(scene.narration || scene.title);
      const header = escapeDrawtext(`Adegan ${scene.sceneNumber} - ${scene.title}`);
      const fadeFilter =
        scene.transition === 'fade'
          ? `,fade=t=in:st=0:d=0.35,fade=t=out:st=${Math.max(0.5, dur - 0.35).toFixed(2)}:d=0.35`
          : '';

      if (resolvedImg) {
        const totalFrames = dur * 25;
        const motionFilter = buildMotionFilter(scene.motionInstruction, totalFrames, width, height);
        const vf = [
          `scale=${width * 2}:${height * 2}:force_original_aspect_ratio=increase`,
          `crop=${width * 2}:${height * 2}`,
          motionFilter,
          `drawtext=text='${header}':fontcolor=white@0.88:fontsize=22:box=1:boxcolor=black@0.45:boxborderw=8:x=32:y=36`,
          `drawtext=text='${caption}':fontcolor=white:fontsize=26:box=1:boxcolor=black@0.68:boxborderw=14:x=(w-text_w)/2:y=h-120${fadeFilter}`,
          `format=yuv420p`,
        ].join(',');

        await execFileAsync('ffmpeg', [
          '-y',
          '-loop', '1',
          '-i', resolvedImg,
          '-t', String(dur),
          '-vf', vf,
          '-c:v', 'libx264',
          '-preset', 'veryfast',
          '-pix_fmt', 'yuv420p',
          clipPath,
        ], { timeout: 60000, signal: params.signal });
      } else {
        const hex = /^#[0-9A-Fa-f]{6}$/.test(scene.colorHex) ? scene.colorHex : '#1E293B';
        const vf = [
          `drawtext=text='${header}':fontcolor=white@0.9:fontsize=30:x=(w-text_w)/2:y=h*0.36`,
          `drawtext=text='${caption}':fontcolor=#F8FAFC:fontsize=24:box=1:boxcolor=black@0.45:boxborderw=14:x=(w-text_w)/2:y=h*0.56${fadeFilter}`,
          `format=yuv420p`,
        ].join(',');

        await execFileAsync('ffmpeg', [
          '-y',
          '-f', 'lavfi',
          '-i', `color=c=${hex}:s=${width}x${height}:d=${dur}:r=25`,
          '-vf', vf,
          '-c:v', 'libx264',
          '-preset', 'veryfast',
          '-pix_fmt', 'yuv420p',
          clipPath,
        ], { timeout: 60000, signal: params.signal });
      }
    }

    if (params.signal?.aborted) {
      throw new Error('Proses render dibatalkan oleh pengguna.');
    }

    params.onProgress?.(80, 'Menggabungkan adegan, narasi, dan audio latar...');

    concatListPath = path.join(MEDIA_FOLDERS.temp, `concat_${Date.now()}.txt`);
    const listBody = tempClips.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join('\n');
    fs.writeFileSync(concatListPath, listBody, 'utf-8');

    const totalSec = params.scenes.reduce((acc, s) => acc + Math.max(2, Math.min(12, Math.round(s.durationSec || 4))), 0);
    const hasVoice = Boolean(params.voiceAudioPath && fs.existsSync(params.voiceAudioPath));

    const args: string[] = ['-y', '-f', 'concat', '-safe', '0', '-i', concatListPath];

    if (hasVoice && params.voiceAudioPath) {
      args.push('-i', params.voiceAudioPath);
      if (params.includeAmbientMusic) {
        args.push('-f', 'lavfi', '-i', `sine=frequency=220:duration=${totalSec}:sample_rate=44100`);
        args.push(
          '-filter_complex',
          '[1:a]aresample=44100,volume=1.0[vo];[2:a]volume=0.05[amb];[vo][amb]amix=inputs=2:duration=first:dropout_transition=2[aout]',
          '-map', '0:v',
          '-map', '[aout]'
        );
      } else {
        args.push('-map', '0:v', '-map', '1:a');
      }
    } else if (params.includeAmbientMusic) {
      args.push('-f', 'lavfi', '-i', `sine=frequency=261.63:duration=${totalSec}:sample_rate=44100`);
      args.push('-af', 'volume=0.07', '-map', '0:v', '-map', '1:a');
    } else {
      args.push('-f', 'lavfi', '-i', `anullsrc=channel_layout=stereo:sample_rate=44100`);
      args.push('-map', '0:v', '-map', '1:a', '-t', String(totalSec));
    }

    args.push(
      '-c:v', 'libx264',
      '-preset', 'veryfast',
      '-pix_fmt', 'yuv420p',
      '-c:a', 'aac',
      '-shortest',
      '-movflags', '+faststart',
      params.outputPath
    );

    await execFileAsync('ffmpeg', args, { timeout: 120000, signal: params.signal });
    params.onProgress?.(95, 'Memvalidasi berkas MP4 hasil render...');
    return await validateRenderedVideo(params.outputPath);
  } catch (err) {
    if (fs.existsSync(params.outputPath)) {
      fs.rmSync(params.outputPath, { force: true });
    }
    throw err;
  } finally {
    if (concatListPath) {
      fs.rmSync(concatListPath, { force: true });
    }
    for (const c of tempClips) {
      fs.rmSync(c, { force: true });
    }
  }
}
