import fs from 'node:fs';
import { GoogleGenAI, Type } from '@google/genai';
import type {
  AspectRatioOption,
  CreativePlan,
  MotionInstruction,
  ReferenceItem,
  StoryboardScene,
  StudioTarget,
  SubtitleCue,
  ViralMoment,
} from '../src/shared/types.ts';
import {
  checkSceneContinuity,
  clampClipWindow,
  matchReferencesForPrompt,
} from '../src/shared/studioLogic.ts';
import {
  refundQuotaSlot,
  reserveQuotaSlot,
  resolveAssetOrMediaPath,
  settleQuotaSlot,
} from './storage.ts';
import {
  completeWithFreeOpenAICompatFallback,
  isCerebrasConfigured,
  isGeminiConfigured,
  isOpenRouterConfigured,
  redactSecrets,
} from './providers/freeProviders.ts';

async function withQuotaTransaction<T>(
  meta: {
    isPaidCall: boolean;
    studio: StudioTarget;
    operation: string;
    model: string;
    allowTextFallbackKey?: boolean;
  },
  fn: () => Promise<{ result: T; tokenCount?: number }>
): Promise<T> {
  const providerKeyOk = meta.allowTextFallbackKey
    ? isGeminiConfigured() || isOpenRouterConfigured() || isCerebrasConfigured()
    : isGeminiConfigured();

  const reservation = await reserveQuotaSlot(
    meta.isPaidCall,
    {
      studio: meta.studio,
      operation: meta.operation,
      model: meta.model,
      provider: meta.isPaidCall ? 'Google Gemini API (Berbayar)' : 'Google Gemini API',
      unit: 'request',
    },
    providerKeyOk
  );
  if (!reservation.allowed) {
    throw new Error(reservation.reason);
  }
  try {
    const { result, tokenCount } = await fn();
    await settleQuotaSlot(reservation.transactionId, tokenCount);
    return result;
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'Eksekusi gagal.';
    await refundQuotaSlot(reservation.transactionId, `Refund otomatis: ${reason.slice(0, 120)}`);
    throw err;
  }
}

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY belum tersedia di server. Silakan atur melalui panel Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function withRetry<T>(fn: () => Promise<T>, attempts = 2): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient =
        msg.includes('503') ||
        msg.includes('500') ||
        msg.includes('429') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('high demand');
      if (!isTransient || i === attempts - 1) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 900 * (i + 1)));
    }
  }
  throw lastErr;
}

async function generateWithFreeFallback(
  buildParams: (model: string) => Parameters<GoogleGenAI['models']['generateContent']>[0],
  textFallback?: { systemInstruction?: string; userPrompt: string; expectJson?: boolean }
): Promise<{ rawText: string; tokenCount?: number; modelUsed: string }> {
  const hasGemini = isGeminiConfigured();
  if (hasGemini) {
    const ai = getClient();
    try {
      const response = await withRetry(() => ai.models.generateContent(buildParams('gemini-4-hydrogen')), 2);
      return {
        rawText: (response.text ?? '{}').trim(),
        tokenCount: response.usageMetadata?.totalTokenCount,
        modelUsed: 'gemini-4-hydrogen',
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const shouldFallback =
        msg.includes('503') ||
        msg.includes('500') ||
        msg.includes('429') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('high demand');
      if (!shouldFallback) throw err;
      try {
        const response = await withRetry(() => ai.models.generateContent(buildParams('gemini-3.1-flash-lite')), 2);
        return {
          rawText: (response.text ?? '{}').trim(),
          tokenCount: response.usageMetadata?.totalTokenCount,
          modelUsed: 'gemini-3.1-flash-lite',
        };
      } catch (err2) {
        if (textFallback) {
          try {
            const freeRes = await completeWithFreeOpenAICompatFallback(textFallback);
            if (freeRes) {
              return { rawText: freeRes.text, modelUsed: freeRes.modelUsed };
            }
          } catch (fallbackErr) {
            const gemMsg = formatGeminiError(err2);
            const fbMsg = fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr);
            throw new Error(`${gemMsg} Fallback AI cadangan juga gagal: ${fbMsg}`);
          }
        }
        throw err2;
      }
    }
  }

  if (textFallback) {
    const freeRes = await completeWithFreeOpenAICompatFallback(textFallback);
    if (freeRes) {
      return { rawText: freeRes.text, modelUsed: freeRes.modelUsed };
    }
  }
  throw new Error('GEMINI_API_KEY belum tersedia di server. Silakan atur melalui panel Secrets.');
}

export function formatGeminiError(err: unknown): string {
  const msg = redactSecrets(err instanceof Error ? err.message : String(err));
  if (
    msg.includes('PERMISSION_DENIED') ||
    msg.includes('API_KEY_INVALID') ||
    /Autentikasi .* ditolak|\b401\b|\b403\b/i.test(msg)
  ) {
    if (/Cloudflare|Groq|OpenRouter|Cerebras|fal\.ai|BFL|Deepgram/i.test(msg)) {
      return msg;
    }
    return 'Kunci API Gemini tidak valid atau belum memiliki izin (401/403). Periksa GEMINI_API_KEY pada Settings > Secrets.';
  }
  if (msg.includes('503') || msg.includes('high demand') || msg.includes('UNAVAILABLE')) {
    return 'Server AI sedang mengalami lonjakan trafik sementara (503). Tunggu beberapa detik lalu coba lagi, atau susun storyboard manual secara langsung.';
  }
  if (msg.includes('RESOURCE_EXHAUSTED') || /\b429\b/.test(msg)) {
    if (/Cloudflare|Groq|OpenRouter|Cerebras/i.test(msg)) {
      return msg;
    }
    return 'Batas kuota Gemini API sementara tercapai (429). Coba lagi beberapa saat atau periksa kuota akun.';
  }
  if (msg.includes('NOT_FOUND') || /\b404\b/.test(msg)) {
    return 'Model Gemini yang diminta tidak ditemukan atau belum tersedia untuk kunci API ini.';
  }
  if (/fetch failed|timeout|timed out|aborted|econnrefused|enotfound|etimedout/i.test(msg)) {
    if (/Gagal terhubung ke server/i.test(msg)) {
      return msg;
    }
    return 'Gagal terhubung ke layanan AI (masalah jaringan atau batas waktu). Periksa koneksi lalu coba lagi.';
  }
  return msg;
}

export async function generateCreativeDirectorPlan(params: {
  prompt: string;
  aspectRatio: AspectRatioOption;
  sceneCount: number;
  selectedReferenceId?: string;
  references: ReferenceItem[];
}): Promise<CreativePlan> {
  return withQuotaTransaction(
    {
      isPaidCall: false,
      studio: 'video',
      operation: 'Sutradara Storyboard & Naskah AI',
      model: 'gemini-4-hydrogen',
      allowTextFallbackKey: true,
    },
    async () => {
  const matchedRefs = matchReferencesForPrompt(params.prompt, params.references);
  const explicitRef = params.selectedReferenceId
    ? params.references.find((r) => r.id === params.selectedReferenceId)
    : undefined;
  const activeRefs = explicitRef
    ? [explicitRef, ...matchedRefs.filter((r) => r.id !== explicitRef.id)]
    : matchedRefs;

  const refContext = activeRefs.length > 0
    ? activeRefs
        .slice(0, 3)
        .map((r) => `- [${r.id}] ${r.name} (${r.category}): ${r.description}. Catatan konsistensi: ${r.consistencyNotes}`)
        .join('\n')
    : 'Tidak ada referensi visual terlampir.';

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

  for (const ref of activeRefs.slice(0, 2)) {
    const refFilePath = resolveAssetOrMediaPath(ref.imageUrl);
    if (refFilePath && fs.existsSync(refFilePath)) {
      const ext = refFilePath.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg';
      parts.push({
        inlineData: {
          mimeType: ext,
          data: fs.readFileSync(refFilePath).toString('base64'),
        },
      });
    }
  }

  const directorInstruction = `Kamu adalah Sutradara Kreatif dan Asisten Produksi di APOCAL STUDIO.
Tugasmu merancang produksi konten video/visual berbahasa Indonesia yang alami, menarik, ringkas, dan siap dirender dari ide pengguna berikut:
"${params.prompt}"

Format target: ${params.aspectRatio}
Jumlah adegan: ${params.sceneCount}
Referensi visual yang cocok:
${refContext}

Hasilkan JSON valid (tanpa markdown fence) berisi field: title, summary, mood, musicDirection, hookSuggestion, captionSuggestion, hashtags (array string), narrationScript, qualityNotes (array string), scenes (array objek dengan sceneNumber, title, visualPrompt, motionInstruction [zoom-in|zoom-out|pan-left|pan-right|static], narration, cameraAngle, lightingMood, durationSec, colorHex, transition [fade|cut|zoom]).`;

  parts.push({ text: directorInstruction });

  const { rawText, tokenCount, modelUsed } = await generateWithFreeFallback(
    (model) => ({
      model,
      contents: { parts },
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          required: [
            'title',
            'summary',
            'mood',
            'musicDirection',
            'hookSuggestion',
            'captionSuggestion',
            'hashtags',
            'narrationScript',
            'qualityNotes',
            'scenes',
          ],
          properties: {
            title: { type: Type.STRING },
            summary: { type: Type.STRING },
            mood: { type: Type.STRING },
            musicDirection: { type: Type.STRING },
            hookSuggestion: { type: Type.STRING },
            captionSuggestion: { type: Type.STRING },
            hashtags: { type: Type.ARRAY, items: { type: Type.STRING } },
            narrationScript: { type: Type.STRING },
            qualityNotes: { type: Type.ARRAY, items: { type: Type.STRING } },
            scenes: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                required: [
                  'sceneNumber',
                  'title',
                  'visualPrompt',
                  'motionInstruction',
                  'narration',
                  'cameraAngle',
                  'lightingMood',
                  'durationSec',
                  'colorHex',
                  'transition',
                ],
                properties: {
                  sceneNumber: { type: Type.INTEGER },
                  title: { type: Type.STRING },
                  visualPrompt: { type: Type.STRING },
                  motionInstruction: { type: Type.STRING },
                  narration: { type: Type.STRING },
                  cameraAngle: { type: Type.STRING },
                  lightingMood: { type: Type.STRING },
                  durationSec: { type: Type.NUMBER },
                  colorHex: { type: Type.STRING },
                  transition: { type: Type.STRING },
                },
              },
            },
          },
        },
      },
    }),
    { userPrompt: directorInstruction, expectJson: true }
  );

  const cleanedJson = rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
  const parsed = JSON.parse(cleanedJson || '{}') as {
    title?: string;
    summary?: string;
    mood?: string;
    musicDirection?: string;
    hookSuggestion?: string;
    captionSuggestion?: string;
    hashtags?: string[];
    narrationScript?: string;
    qualityNotes?: string[];
    scenes?: Array<Partial<StoryboardScene>>;
  };

  const defaultRef = activeRefs[0];
  const validMotions = new Set<MotionInstruction>(['zoom-in', 'zoom-out', 'pan-left', 'pan-right', 'static']);
  const scenes: StoryboardScene[] = (parsed.scenes ?? []).slice(0, 8).map((s, idx) => {
    const tr = s.transition === 'fade' || s.transition === 'zoom' ? s.transition : 'cut';
    const motion: MotionInstruction = validMotions.has(s.motionInstruction as MotionInstruction)
      ? (s.motionInstruction as MotionInstruction)
      : idx % 2 === 0
      ? 'zoom-in'
      : 'pan-right';
    const matched = activeRefs[idx % Math.max(1, activeRefs.length)] ?? defaultRef;
    return {
      id: `sc_${Date.now()}_${idx + 1}`,
      sceneNumber: Number(s.sceneNumber) || idx + 1,
      title: s.title || `Adegan ${idx + 1}`,
      visualPrompt: s.visualPrompt || params.prompt,
      motionInstruction: motion,
      narration: s.narration || '',
      cameraAngle: s.cameraAngle || 'Medium shot',
      lightingMood: s.lightingMood || 'Cahaya alami hangat',
      durationSec: Math.max(2, Math.min(12, Number(s.durationSec) || 4)),
      colorHex: /^#[0-9A-Fa-f]{6}$/.test(s.colorHex || '') ? String(s.colorHex) : '#1E293B',
      referenceId: matched?.id,
      referenceImageUrl: matched?.imageUrl,
      transition: tr,
    };
  });

  const continuityIssues = checkSceneContinuity(scenes);

  return {
    tokenCount,
    result: {
      id: `plan_${Date.now()}`,
      title: parsed.title || 'Proyek Kreatif Baru',
      summary: parsed.summary || 'Rencana produksi video kreatif.',
      targetFormat: params.aspectRatio,
      mood: parsed.mood || 'Hangat dan autentik',
      musicDirection: parsed.musicDirection || 'Akustik santai tempo sedang',
      hookSuggestion: parsed.hookSuggestion || '',
      captionSuggestion: parsed.captionSuggestion || '',
      hashtags: parsed.hashtags ?? ['#ApocalStudio', '#KontenKreatif'],
      narrationScript:
        parsed.narrationScript || scenes.map((s) => s.narration).filter(Boolean).join(' '),
      scenes,
      matchedReferenceIds: activeRefs.map((r) => r.id),
      continuityIssues,
      qualityNotes: parsed.qualityNotes ?? ['Kontinuitas warna dan ritme kalimat siap dirender.'],
      modelUsed,
      capabilityStatus: 'WORKING',
      createdAt: new Date().toISOString(),
    },
  };
    }
  );
}

export async function enhanceCreativePrompt(prompt: string): Promise<{
  enhancedPrompt: string;
  modelUsed: string;
}> {
  return withQuotaTransaction(
    {
      isPaidCall: false,
      studio: 'shared',
      operation: 'Peningkat Prompt (AI)',
      model: 'gemini-4-hydrogen',
      allowTextFallbackKey: true,
    },
    async () => {
      const promptMsg = `Perjelas dan perkaya ide konten kreatif berikut dalam bahasa Indonesia agar lebih visual, memiliki pencahayaan dan sudut pandang kamera yang jelas. Pertahankan maksud asli pengguna dan tulis sebagai 1 paragraf siap pakai (maksimal 90 kata) dalam format JSON {"enhancedPrompt": "..."}.

Ide asli: "${prompt}"`;

      const { rawText, tokenCount, modelUsed } = await generateWithFreeFallback(
        (model) => ({
          model,
          contents: promptMsg,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              required: ['enhancedPrompt'],
              properties: {
                enhancedPrompt: { type: Type.STRING },
              },
            },
          },
        }),
        { userPrompt: promptMsg, expectJson: true }
      );

      const parsed = JSON.parse(rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim() || '{}') as {
        enhancedPrompt?: string;
      };
      return {
        tokenCount,
        result: {
          enhancedPrompt: (parsed.enhancedPrompt || prompt).trim(),
          modelUsed,
        },
      };
    }
  );
}

export async function reviseCreativePlan(params: {
  plan: CreativePlan;
  instruction: string;
  references: ReferenceItem[];
}): Promise<CreativePlan> {
  return withQuotaTransaction(
    {
      isPaidCall: false,
      studio: 'video',
      operation: 'Revisi Cerdas Storyboard',
      model: 'gemini-4-hydrogen',
      allowTextFallbackKey: true,
    },
    async () => {
  const compactScenes = params.plan.scenes.map((s) => ({
    sceneNumber: s.sceneNumber,
    title: s.title,
    visualPrompt: s.visualPrompt,
    motionInstruction: s.motionInstruction,
    narration: s.narration,
    cameraAngle: s.cameraAngle,
    lightingMood: s.lightingMood,
    durationSec: s.durationSec,
    transition: s.transition,
  }));

  const revisionPrompt = `Kamu adalah Sutradara Kreatif di APOCAL STUDIO. Revisi storyboard berikut sesuai permintaan pengguna tanpa mengubah jumlah atau urutan adegan kecuali diminta:

Instruksi revisi: "${params.instruction}"
Judul saat ini: "${params.plan.title}"
Ringkasan saat ini: "${params.plan.summary}"
Suasana saat ini: "${params.plan.mood}"
Adegan saat ini (JSON):
${JSON.stringify(compactScenes)}

Nilai motionInstruction harus salah satu dari: zoom-in, zoom-out, pan-left, pan-right, static.
Nilai transition harus salah satu dari: fade, cut, zoom.
Kembalikan JSON dengan field: title, summary, mood, hookSuggestion, narrationScript, scenes.`;

  const { rawText, tokenCount, modelUsed } = await generateWithFreeFallback(
    (model) => ({
      model,
      contents: revisionPrompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          required: ['title', 'summary', 'mood', 'hookSuggestion', 'narrationScript', 'scenes'],
          properties: {
            title: { type: Type.STRING },
            summary: { type: Type.STRING },
            mood: { type: Type.STRING },
            hookSuggestion: { type: Type.STRING },
            narrationScript: { type: Type.STRING },
            scenes: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                required: [
                  'sceneNumber',
                  'title',
                  'visualPrompt',
                  'motionInstruction',
                  'narration',
                  'cameraAngle',
                  'lightingMood',
                  'durationSec',
                  'transition',
                ],
                properties: {
                  sceneNumber: { type: Type.INTEGER },
                  title: { type: Type.STRING },
                  visualPrompt: { type: Type.STRING },
                  motionInstruction: { type: Type.STRING },
                  narration: { type: Type.STRING },
                  cameraAngle: { type: Type.STRING },
                  lightingMood: { type: Type.STRING },
                  durationSec: { type: Type.NUMBER },
                  transition: { type: Type.STRING },
                },
              },
            },
          },
        },
      },
    }),
    { userPrompt: revisionPrompt, expectJson: true }
  );

  const parsed = JSON.parse(rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim() || '{}') as {
    title?: string;
    summary?: string;
    mood?: string;
    hookSuggestion?: string;
    narrationScript?: string;
    scenes?: Array<Partial<StoryboardScene>>;
  };

  const validMotions = new Set<MotionInstruction>(['zoom-in', 'zoom-out', 'pan-left', 'pan-right', 'static']);
  const nextScenes: StoryboardScene[] = (parsed.scenes && parsed.scenes.length > 0 ? parsed.scenes : params.plan.scenes)
    .slice(0, 8)
    .map((s, idx) => {
      const existing = params.plan.scenes[idx];
      const tr = s.transition === 'fade' || s.transition === 'zoom' ? s.transition : existing?.transition ?? 'cut';
      const motion: MotionInstruction = validMotions.has(s.motionInstruction as MotionInstruction)
        ? (s.motionInstruction as MotionInstruction)
        : existing?.motionInstruction ?? 'zoom-in';
      return {
        id: existing?.id || `sc_${Date.now()}_${idx + 1}`,
        sceneNumber: idx + 1,
        title: s.title || existing?.title || `Adegan ${idx + 1}`,
        visualPrompt: s.visualPrompt || existing?.visualPrompt || '',
        motionInstruction: motion,
        narration: s.narration ?? existing?.narration ?? '',
        cameraAngle: s.cameraAngle || existing?.cameraAngle || 'Medium shot',
        lightingMood: s.lightingMood || existing?.lightingMood || 'Cahaya alami',
        durationSec: Math.max(2, Math.min(12, Number(s.durationSec) || existing?.durationSec || 4)),
        colorHex: existing?.colorHex || '#1E293B',
        referenceId: existing?.referenceId,
        referenceImageUrl: existing?.referenceImageUrl,
        transition: tr,
      };
    });

  return {
    tokenCount,
    result: {
      ...params.plan,
      title: parsed.title || params.plan.title,
      summary: parsed.summary || params.plan.summary,
      mood: parsed.mood || params.plan.mood,
      hookSuggestion: parsed.hookSuggestion || params.plan.hookSuggestion,
      narrationScript:
        parsed.narrationScript || nextScenes.map((s) => s.narration).filter(Boolean).join(' '),
      scenes: nextScenes,
      continuityIssues: checkSceneContinuity(nextScenes),
      modelUsed,
      capabilityStatus: 'WORKING',
    },
  };
    }
  );
}

export async function generateNarrationAudio(params: {
  text: string;
  voiceName: 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr';
  style: string;
  dualSpeaker?: boolean;
}): Promise<{ wavBuffer: Buffer; modelUsed: string }> {
  const model = params.dualSpeaker ? 'gemini-3.8-flash-tts' : 'gemini-3.8-flash-lite-tts';
  return withQuotaTransaction(
    {
      isPaidCall: false,
      studio: 'video',
      operation: params.dualSpeaker ? 'Voice Over Dual-Speaker' : 'Voice Over Narasi AI',
      model,
    },
    async () => {
      const apiKey = process.env.GEMINI_API_KEY?.trim();
      if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
        throw new Error('GEMINI_API_KEY belum tersedia di server. Silakan atur melalui panel Secrets.');
      }
      const aiBeta = new GoogleGenAI({
        apiKey,
        apiVersion: 'v1beta',
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const response = await withRetry(() =>
        aiBeta.models.generateContent({
          model,
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: `${params.style ? `[Gaya: ${params.style}] ` : ''}${params.text.slice(0, 2200)}`,
                },
              ],
            },
          ],
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: params.voiceName || 'Kore' },
              },
            },
          },
        })
      );

      const base64Audio = response.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data)?.inlineData?.data;
      if (!base64Audio) {
        throw new Error('Model TTS tidak mengembalikan data audio.');
      }
      return {
        tokenCount: response.usageMetadata?.totalTokenCount,
        result: {
          wavBuffer: Buffer.from(base64Audio, 'base64'),
          modelUsed: model,
        },
      };
    }
  );
}

export async function transcribeAudioFile(params: {
  filePath: string;
  mimeType: string;
}): Promise<{ transcript: string; modelUsed: string }> {
  return withQuotaTransaction(
    {
      isPaidCall: false,
      studio: 'clips',
      operation: 'Transkripsi Audio/Video',
      model: 'gemini-3.5-transcribe',
    },
    async () => {
      const ai = getClient();
      const base64Audio = fs.readFileSync(params.filePath).toString('base64');
      const response = await withRetry(() =>
        ai.models.generateContent({
          model: 'gemini-3.5-transcribe',
          contents: {
            parts: [
              {
                inlineData: {
                  mimeType: params.mimeType,
                  data: base64Audio,
                },
              },
              {
                text: 'Transkripsikan audio ini secara akurat dalam bahasa aslinya (utamakan bahasa Indonesia bila berbahasa Indonesia). Sertakan tanda baca yang rapi.',
              },
            ],
          },
        })
      );

      return {
        tokenCount: response.usageMetadata?.totalTokenCount,
        result: {
          transcript: (response.text ?? '').trim(),
          modelUsed: 'gemini-3.5-transcribe',
        },
      };
    }
  );
}

export async function analyzeVideoForViralClips(params: {
  durationSec: number;
  transcript: string;
  transcriptCues?: SubtitleCue[];
  frameJpgPaths: Array<{ timeSec: number; path: string }>;
  videoTitle: string;
}): Promise<{
  cues: SubtitleCue[];
  moments: ViralMoment[];
  hookSuggestions: string[];
  titleSuggestions: string[];
  captionSuggestions: string[];
  modelUsed: string;
}> {
  return withQuotaTransaction(
    {
      isPaidCall: false,
      studio: 'clips',
      operation: 'Analisis Momen Klip Video',
      model: 'gemini-4-hydrogen',
      allowTextFallbackKey: true,
    },
    async () => {
      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

  for (const frame of params.frameJpgPaths.slice(0, 6)) {
    if (fs.existsSync(frame.path)) {
      parts.push({
        inlineData: {
          mimeType: 'image/jpeg',
          data: fs.readFileSync(frame.path).toString('base64'),
        },
      });
    }
  }

  const promptText = `Kamu adalah editor video viral berpengalaman di APOCAL STUDIO.
Analisis video berdurasi ${params.durationSec.toFixed(1)} detik dengan judul "${params.videoTitle}".
Transkrip audio (jika tersedia):
"${params.transcript || 'Audio berupa musik/suara latar tanpa dialog panjang; analisis berdasarkan frame visual dan struktur bab.'}"

Waktu frame sampel yang dikirim: ${params.frameJpgPaths.map((f) => `${f.timeSec.toFixed(1)}s`).join(', ')}.

Temukan 3 sampai 5 momen kandidat klip terbaik dengan kategori: "lucu", "emosional", "mengejutkan", atau "informatif".
Pastikan startSec dan endSec berada di antara 0 dan ${params.durationSec.toFixed(1)}, dengan panjang tiap klip minimal 3 detik.
Buat juga subtitle cues berbahasa Indonesia yang sinkron, 4 saran hook 3 detik pertama, 4 saran judul singkat, dan 3 saran caption media sosial. Kembalikan JSON valid.`;

  parts.push({ text: promptText });

  const { rawText, tokenCount, modelUsed } = await generateWithFreeFallback(
    (model) => ({
      model,
      contents: { parts },
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          required: ['hookSuggestions', 'titleSuggestions', 'captionSuggestions', 'cues', 'moments'],
          properties: {
            hookSuggestions: { type: Type.ARRAY, items: { type: Type.STRING } },
            titleSuggestions: { type: Type.ARRAY, items: { type: Type.STRING } },
            captionSuggestions: { type: Type.ARRAY, items: { type: Type.STRING } },
            cues: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                required: ['startSec', 'endSec', 'text'],
                properties: {
                  startSec: { type: Type.NUMBER },
                  endSec: { type: Type.NUMBER },
                  text: { type: Type.STRING },
                },
              },
            },
            moments: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                required: [
                  'startSec',
                  'endSec',
                  'category',
                  'title',
                  'reason',
                  'hookLine',
                  'captionLine',
                  'emotionalPull',
                  'clarityScore',
                ],
                properties: {
                  startSec: { type: Type.NUMBER },
                  endSec: { type: Type.NUMBER },
                  category: { type: Type.STRING },
                  title: { type: Type.STRING },
                  reason: { type: Type.STRING },
                  hookLine: { type: Type.STRING },
                  captionLine: { type: Type.STRING },
                  emotionalPull: { type: Type.INTEGER },
                  clarityScore: { type: Type.INTEGER },
                },
              },
            },
          },
        },
      },
    }),
    { userPrompt: promptText, expectJson: true }
  );

  const parsed = JSON.parse(rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim() || '{}') as {
    hookSuggestions?: string[];
    titleSuggestions?: string[];
    captionSuggestions?: string[];
    cues?: Array<{ startSec?: number; endSec?: number; text?: string }>;
    moments?: Array<Partial<ViralMoment>>;
  };

  const validCats = new Set(['lucu', 'emosional', 'mengejutkan', 'informatif']);
  const moments: ViralMoment[] = (parsed.moments ?? []).map((m, idx) => {
    const clamped = clampClipWindow(
      Number(m.startSec) || 0,
      Number(m.endSec) || (Number(m.startSec) || 0) + 5,
      params.durationSec
    );
    const cat = validCats.has(String(m.category)) ? (m.category as ViralMoment['category']) : 'informatif';
    return {
      id: `mom_${Date.now()}_${idx + 1}`,
      startSec: clamped.startSec,
      endSec: clamped.endSec,
      category: cat,
      title: m.title || `Klip Momen ${idx + 1}`,
      reason: m.reason || 'Momen dengan potensi retensi tinggi.',
      hookLine: m.hookLine || 'Perhatikan bagian ini!',
      captionLine: m.captionLine || 'Simak selengkapnya.',
      emotionalPull: Math.max(1, Math.min(10, Number(m.emotionalPull) || 7)),
      clarityScore: Math.max(1, Math.min(10, Number(m.clarityScore) || 7)),
    };
  });

  const aiCues: SubtitleCue[] = (parsed.cues ?? []).map((c, idx) => ({
    id: `cue_${idx + 1}`,
    startSec: Math.max(0, Number(c.startSec) || idx * 2.5),
    endSec: Math.min(params.durationSec, Math.max((Number(c.startSec) || idx * 2.5) + 0.8, Number(c.endSec) || (idx + 1) * 2.5)),
    text: (c.text || '').trim(),
  })).filter((c) => c.text.length > 0);

  // Prefer timestamp-accurate Whisper/Deepgram cues when non-empty
  const cues = params.transcriptCues && params.transcriptCues.length > 0 ? params.transcriptCues : aiCues;

  return {
    tokenCount,
    result: {
      cues,
      moments,
      hookSuggestions: parsed.hookSuggestions ?? [],
      titleSuggestions: parsed.titleSuggestions ?? [],
      captionSuggestions: parsed.captionSuggestions ?? [],
      modelUsed,
    },
  };
    }
  );
}

export async function chatWithAssistant(params: {
  message: string;
  activeTab: string;
}): Promise<{
  reply: string;
  suggestedTab?: 'photo' | 'video' | 'clips' | 'projects' | 'settings';
  suggestedPrompt?: string;
}> {
  return withQuotaTransaction(
    {
      isPaidCall: false,
      studio: 'shared',
      operation: 'Asisten AI Studio',
      model: 'gemini-4-hydrogen',
      allowTextFallbackKey: true,
    },
    async () => {
      const chatPrompt = `Pengguna sedang berada di tab "${params.activeTab}" di APOCAL STUDIO.
Pesan pengguna: "${params.message}"
Berikan jawaban singkat, hangat, praktis dalam bahasa Indonesia untuk membantu kreator non-teknis. Jika cocok, sarankan tab tujuan (photo, video, clips, projects, settings) dan contoh prompt siap pakai dalam JSON {"reply": "...", "suggestedTab": "...", "suggestedPrompt": "..."}.`;

      const { rawText, tokenCount } = await generateWithFreeFallback(
        (model) => ({
          model,
          contents: chatPrompt,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                reply: { type: Type.STRING },
                suggestedTab: { type: Type.STRING },
                suggestedPrompt: { type: Type.STRING },
              },
            },
          },
        }),
        { userPrompt: chatPrompt, expectJson: true }
      );

      const parsed = JSON.parse(rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim() || '{}') as {
        reply?: string;
        suggestedTab?: string;
        suggestedPrompt?: string;
      };
      const legacyMap: Record<string, 'photo' | 'video' | 'clips' | 'projects' | 'settings'> = {
        creative: 'video',
        viral: 'clips',
        library: 'projects',
        control: 'settings',
      };
      const mapped = parsed.suggestedTab && legacyMap[parsed.suggestedTab] ? legacyMap[parsed.suggestedTab] : parsed.suggestedTab;
      const validTabs = new Set(['photo', 'video', 'clips', 'projects', 'settings']);
      return {
        tokenCount,
        result: {
          reply: parsed.reply || 'Siap! Ceritakan saja foto, video, atau klip apa yang ingin Anda buat hari ini.',
          suggestedTab: validTabs.has(String(mapped))
            ? (mapped as 'photo' | 'video' | 'clips' | 'projects' | 'settings')
            : undefined,
          suggestedPrompt: parsed.suggestedPrompt || undefined,
        },
      };
    }
  );
}

// Gated Paid Adapters (blocked by default unless user explicitly unlocks Free Guard)
export async function generatePaidAiImage(params: {
  prompt: string;
  aspectRatio: AspectRatioOption;
  modelId?: string;
  referenceImageUrls?: string[];
}): Promise<{ base64Data: string; mimeType: string; modelUsed: string }> {
  const chosenModel =
    params.modelId === 'gemini-nano-banana-2.1' ? 'gemini-nano-banana-2.1' : 'gemini-3.1-flash-lite-image';
  return withQuotaTransaction(
    {
      isPaidCall: true,
      studio: 'photo',
      operation: 'Generasi / Edit Foto AI',
      model: chosenModel,
    },
    async () => {
      const ai = getClient();
      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

      for (const imgUrl of (params.referenceImageUrls ?? []).slice(0, 3)) {
        const resolved = resolveAssetOrMediaPath(imgUrl);
        if (resolved && fs.existsSync(resolved)) {
          const lower = resolved.toLowerCase();
          const mimeType = lower.endsWith('.png')
            ? 'image/png'
            : lower.endsWith('.webp')
            ? 'image/webp'
            : 'image/jpeg';
          parts.push({
            inlineData: {
              mimeType,
              data: fs.readFileSync(resolved).toString('base64'),
            },
          });
        }
      }
      parts.push({ text: params.prompt });

      const response = await ai.models.generateContent({
        model: chosenModel,
        contents: { parts },
        config: { imageConfig: { aspectRatio: params.aspectRatio } },
      });

      for (const part of response.candidates?.[0]?.content?.parts ?? []) {
        if (part.inlineData?.data) {
          return {
            tokenCount: response.usageMetadata?.totalTokenCount,
            result: {
              base64Data: part.inlineData.data,
              mimeType: part.inlineData.mimeType ?? 'image/png',
              modelUsed: chosenModel,
            },
          };
        }
      }
      throw new Error('Model gambar tidak mengembalikan hasil visual.');
    }
  );
}

export async function generatePaidLyriaMusic(params: {
  prompt: string;
}): Promise<{ audioBuffer: Buffer; mimeType: string; lyrics: string }> {
  return withQuotaTransaction(
    {
      isPaidCall: true,
      studio: 'video',
      operation: 'Generator Musik Lyria AI',
      model: 'lyria-3-clip-preview',
    },
    async () => {
      const ai = getClient();
      const stream = await ai.models.generateContentStream({
        model: 'lyria-3-clip-preview',
        contents: params.prompt,
      });
      const audioChunks: Buffer[] = [];
      let lyrics = '';
      let mimeType = 'audio/mpeg';
      for await (const chunk of stream) {
        const parts = chunk.candidates?.[0]?.content?.parts;
        if (!parts) continue;
        for (const part of parts) {
          if (part.inlineData?.data) {
            if (audioChunks.length === 0 && part.inlineData.mimeType) {
              mimeType = part.inlineData.mimeType;
            }
            audioChunks.push(Buffer.from(part.inlineData.data, 'base64'));
          }
          if (part.text) {
            lyrics += part.text;
          }
        }
      }
      if (audioChunks.length === 0) {
        throw new Error('Model Lyria tidak mengembalikan data audio.');
      }
      return {
        result: { audioBuffer: Buffer.concat(audioChunks), mimeType, lyrics },
      };
    }
  );
}
