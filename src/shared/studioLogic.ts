import type {
  CapabilityStatus,
  ClipCandidate,
  ContinuityIssue,
  CostGuardState,
  CreditLedgerState,
  ModelCatalogEntry,
  ProviderSelectionMode,
  ReferenceItem,
  StoryboardScene,
  StudioTarget,
  StudioTaskType,
  SubtitleCue,
  ViralMoment,
} from './types.ts';

export type { StudioTaskType };

export interface ModelRouteDecision {
  task: StudioTaskType;
  model: string;
  provider: 'gemini-free' | 'ffmpeg-local' | 'browser-canvas' | 'gemini-paid';
  allowed: boolean;
  requiresPaidApproval: boolean;
  capabilityStatus: CapabilityStatus;
  reason: string;
}

export interface SmartDirectorRequest {
  prompt: string;
  studio: StudioTarget;
  task: StudioTaskType;
  costGuard: CostGuardState;
  creditLedger?: CreditLedgerState;
  selectionMode?: ProviderSelectionMode;
  manualModelId?: string;
}

export interface SmartDirectorPlan {
  studio: StudioTarget;
  task: StudioTaskType;
  selectionMode: ProviderSelectionMode;
  selectedModel: ModelCatalogEntry;
  fallbackModel?: ModelCatalogEntry;
  allowed: boolean;
  requiresPaidApproval: boolean;
  estimatedUsage: number;
  unit: ModelCatalogEntry['billingUnit'];
  remainingBefore: number;
  remainingAfter: number;
  steps: string[];
  optimizedPromptHint: string;
  reason: string;
}

export function buildModelCatalog(
  costGuard: CostGuardState,
  creditLedger?: CreditLedgerState
): ModelCatalogEntry[] {
  const keyOk = costGuard.geminiKeyConfigured;
  const remaining = Math.max(0, costGuard.dailyFreeCallsLimit - costGuard.dailyFreeCallsUsed);
  const quotaStatus: ModelCatalogEntry['quotaStatus'] = !keyOk
    ? 'unverified'
    : remaining > 0
    ? 'available'
    : 'exhausted';
  const paidAllowed = keyOk && costGuard.allowPaidModels;
  const promoInfo =
    creditLedger?.promoCreditsStatus === 'available'
      ? `${creditLedger.promoCreditsRemaining} kredit promosi tercatat (tidak dihitung sebagai kuota API gratis).`
      : 'Belum ada kredit promosi terverifikasi (tidak diasumsikan tersedia).';

  return [
    {
      id: 'gemini-4-hydrogen',
      provider: 'Google Gemini API',
      name: 'Gemini 4 Hydrogen',
      version: 'models/gemini-4-hydrogen',
      studioTargets: ['video', 'clips', 'shared'],
      capabilities: [
        'Sutradara Storyboard & Naskah',
        'Peningkat Prompt & Revisi Adegan',
        'Analisis Momen Video + Hook + Caption',
        'Asisten AI Studio',
      ],
      inputTypes: ['Teks', 'Gambar Referensi (inline)', 'Frame Video JPEG'],
      outputTypes: ['JSON Terstruktur', 'Teks Bahasa Indonesia'],
      durationLimitLabel: 'Analisis video hingga 180 detik per sesi sampel',
      resolutionLimitLabel: 'Frame input hingga 1280×720 / 1080p',
      fileLimitLabel: 'Payload teks + frame hingga 15 MB',
      integrationStatus: keyOk ? 'ACTIVE' : 'NEEDS_SETUP',
      apiStatus: keyOk ? 'ready' : 'missing_key',
      quotaStatus,
      freeUsageInfo: `Menggunakan kuota permintaan gratis (${remaining}/${costGuard.dailyFreeCallsLimit} request tersisa hari ini).`,
      promoCreditInfo: promoInfo,
      rateLimitInfo: 'Maks. 25 permintaan/menit di rute server AI.',
      licenseTerms: 'Ketentuan Gemini API Free Tier Google (tanpa billing otomatis dari server).',
      billingUnit: 'request',
      isPaidModel: false,
      unavailableReason: !keyOk
        ? 'GEMINI_API_KEY belum tersedia di Secrets server.'
        : remaining <= 0
        ? 'Batas aman kuota harian Cost Guard tercapai.'
        : undefined,
    },
    {
      id: 'gemini-3.1-flash-lite',
      provider: 'Google Gemini API',
      name: 'Gemini 3.1 Flash Lite',
      version: 'models/gemini-3.1-flash-lite',
      studioTargets: ['video', 'clips', 'shared'],
      capabilities: ['Alternatif Gratis Saat Model Utama Sibuk (503/429)'],
      inputTypes: ['Teks', 'Gambar Referensi', 'Frame Video'],
      outputTypes: ['JSON Terstruktur', 'Teks'],
      durationLimitLabel: 'Sama dengan batas sesi analisis video',
      resolutionLimitLabel: 'Hingga 1080p',
      fileLimitLabel: 'Payload hingga 15 MB',
      integrationStatus: keyOk ? 'LIMITED' : 'NEEDS_SETUP',
      apiStatus: keyOk ? 'ready' : 'missing_key',
      quotaStatus,
      freeUsageInfo: 'Berbagi kuota permintaan gratis harian dengan Gemini 4 Hydrogen.',
      promoCreditInfo: promoInfo,
      rateLimitInfo: 'Digunakan otomatis hanya sebagai alternatif gratis saat model utama sibuk.',
      licenseTerms: 'Ketentuan Gemini API Free Tier Google.',
      billingUnit: 'request',
      isPaidModel: false,
      unavailableReason: !keyOk
        ? 'GEMINI_API_KEY belum tersedia di Secrets server.'
        : remaining <= 0
        ? 'Kuota harian habis.'
        : undefined,
    },
    {
      id: 'gemini-3.8-flash-lite-tts',
      provider: 'Google Gemini API',
      name: 'Gemini 3.8 Flash Lite TTS',
      version: 'models/gemini-3.8-flash-lite-tts',
      studioTargets: ['video'],
      capabilities: ['Voice Over Narasi Tunggal', 'Audio WAV Siap Gabung Video'],
      inputTypes: ['Teks Naskah (maks. 2.200 karakter)'],
      outputTypes: ['Audio WAV (audio/wav)'],
      durationLimitLabel: 'Sekitar 60–90 detik audio per generasi',
      resolutionLimitLabel: 'Audio 24 kHz mono/PCM',
      fileLimitLabel: 'Teks maks. 2.200 karakter',
      integrationStatus: keyOk ? 'ACTIVE' : 'NEEDS_SETUP',
      apiStatus: keyOk ? 'ready' : 'missing_key',
      quotaStatus,
      freeUsageInfo: `Tersedia dalam batas permintaan harian gratis (${remaining} tersisa).`,
      promoCreditInfo: promoInfo,
      rateLimitInfo: 'Maks. 25 permintaan/menit.',
      licenseTerms: 'Ketentuan Gemini API TTS.',
      billingUnit: 'request',
      isPaidModel: false,
      unavailableReason: !keyOk ? 'GEMINI_API_KEY belum tersedia di Secrets server.' : undefined,
    },
    {
      id: 'gemini-3.8-flash-tts',
      provider: 'Google Gemini API',
      name: 'Gemini 3.8 Flash TTS (Dual/Podcast)',
      version: 'models/gemini-3.8-flash-tts',
      studioTargets: ['video'],
      capabilities: ['Narasi Gaya Podcast / Dual-Speaker'],
      inputTypes: ['Teks Dialog / Naskah (maks. 2.200 karakter)'],
      outputTypes: ['Audio WAV'],
      durationLimitLabel: 'Sekitar 60–90 detik per generasi',
      resolutionLimitLabel: 'Audio 24 kHz',
      fileLimitLabel: 'Teks maks. 2.200 karakter',
      integrationStatus: keyOk ? 'ACTIVE' : 'NEEDS_SETUP',
      apiStatus: keyOk ? 'ready' : 'missing_key',
      quotaStatus,
      freeUsageInfo: `Menggunakan kuota permintaan harian (${remaining} tersisa).`,
      promoCreditInfo: promoInfo,
      rateLimitInfo: 'Maks. 25 permintaan/menit.',
      licenseTerms: 'Ketentuan Gemini API TTS.',
      billingUnit: 'request',
      isPaidModel: false,
      unavailableReason: !keyOk ? 'GEMINI_API_KEY belum tersedia di Secrets server.' : undefined,
    },
    {
      id: 'gemini-3.5-transcribe',
      provider: 'Google Gemini API',
      name: 'Gemini 3.5 Transcribe',
      version: 'models/gemini-3.5-transcribe',
      studioTargets: ['video', 'clips'],
      capabilities: ['Transkripsi Audio & Video Otomatis', 'Ekstraksi Teks Bahasa Indonesia'],
      inputTypes: ['MP3', 'WAV', 'WebM', 'OGG', 'MP4 (trek audio)'],
      outputTypes: ['Teks Transkrip'],
      durationLimitLabel: 'Audio hingga 180 detik per berkas',
      resolutionLimitLabel: 'Audio 16 kHz mono MP3/WAV',
      fileLimitLabel: 'Audio maks. 50 MB / Video maks. 150 MB',
      integrationStatus: keyOk ? 'ACTIVE' : 'NEEDS_SETUP',
      apiStatus: keyOk ? 'ready' : 'missing_key',
      quotaStatus,
      freeUsageInfo: `Menggunakan 1 kuota request gratis per berkas (${remaining} tersisa).`,
      promoCreditInfo: promoInfo,
      rateLimitInfo: 'Maks. 20 permintaan/menit.',
      licenseTerms: 'Ketentuan Gemini API.',
      billingUnit: 'request',
      isPaidModel: false,
      unavailableReason: !keyOk ? 'GEMINI_API_KEY belum tersedia di Secrets server.' : undefined,
    },
    {
      id: 'ffmpeg-local-x264',
      provider: 'Mesin Pemrosesan Lokal Server',
      name: 'FFmpeg & FFprobe Engine',
      version: 'FFmpeg Lokal (H.264 / AAC)',
      studioTargets: ['video', 'clips'],
      capabilities: [
        'Efek Ken Burns (Zoom In/Out, Pan Kiri/Kanan) pada Foto',
        'Merge Adegan, Transisi Fade, Trim & Overlay Judul',
        'Reframing Vertikal 9:16 & Bakar Subtitle .SRT',
        'Ekstraksi Frame Thumbnail & Analisis Audio dB',
      ],
      inputTypes: ['JPG', 'PNG', 'WebP', 'MP4', 'WebM', 'MOV', 'MKV', 'WAV'],
      outputTypes: ['MP4 H.264', 'JPG Frame', 'MP3 Audio'],
      durationLimitLabel: 'Video unggahan hingga 150 MB; adegan storyboard 2–12 detik/adegan',
      resolutionLimitLabel: '720×1280 (9:16), 1280×720 (16:9), 720×720 (1:1)',
      fileLimitLabel: 'Video maks. 150 MB, Gambar maks. 25 MB',
      integrationStatus: 'ACTIVE',
      apiStatus: 'ready',
      quotaStatus: 'local_unlimited',
      freeUsageInfo: '100% gratis lokal (Rp 0 & 0 request AI). Ini mesin editing, bukan AI generatif.',
      promoCreditInfo: 'Tidak memerlukan kredit.',
      rateLimitInfo: 'Maks. 12 render paralel/menit untuk menjaga kestabilan CPU server.',
      licenseTerms: 'Pemrosesan lokal privat pada server milik pengguna.',
      billingUnit: 'gratis lokal',
      isPaidModel: false,
    },
    {
      id: 'html5-canvas-compositor',
      provider: 'Mesin Kanvas Browser Lokal',
      name: 'HTML5 Canvas Foto Editor',
      version: 'Canvas 2D Lokal',
      studioTargets: ['photo', 'clips'],
      capabilities: [
        'Edit Cahaya, Kontras, Warna & Vinyet',
        'Crop Rasio (9:16, 1:1, 4:3, 16:9)',
        'Pembuat Poster & Thumbnail Teks',
      ],
      inputTypes: ['JPG', 'PNG', 'WebP'],
      outputTypes: ['PNG Resolusi Penuh'],
      durationLimitLabel: 'Instan di perangkat',
      resolutionLimitLabel: '540×960 hingga 960×540+',
      fileLimitLabel: 'Ekspor PNG hingga 15 MB',
      integrationStatus: 'ACTIVE',
      apiStatus: 'ready',
      quotaStatus: 'local_unlimited',
      freeUsageInfo: '100% gratis lokal di browser (Rp 0 & 0 kuota AI).',
      promoCreditInfo: 'Tidak memerlukan kredit.',
      rateLimitInfo: 'Tanpa batasan pemakaian lokal; simpan ke server maks. 20/menit.',
      licenseTerms: 'Berjalan sepenuhnya di browser Anda.',
      billingUnit: 'gratis lokal',
      isPaidModel: false,
    },
    {
      id: 'gemini-3.1-flash-lite-image',
      provider: 'Google Gemini API (Berbayar)',
      name: 'Gemini 3.1 Flash Lite Image',
      version: 'models/gemini-3.1-flash-lite-image',
      studioTargets: ['photo'],
      capabilities: [
        'Text to Image Generatif',
        'Image to Image / Variasi / Transfer Gaya (dengan foto referensi)',
        'Edit Gambar Berbasis Instruksi Teks (Penghapusan Objek / Latar via Prompt)',
      ],
      inputTypes: ['Teks Prompt', 'Foto Referensi JPG/PNG/WebP'],
      outputTypes: ['PNG / JPG Generatif'],
      durationLimitLabel: '1 gambar per permintaan',
      resolutionLimitLabel: 'Mengikuti rasio 9:16, 1:1, 4:3, 16:9',
      fileLimitLabel: 'Gambar input hingga 25 MB',
      integrationStatus: paidAllowed ? 'ACTIVE' : 'NEEDS_SETUP',
      apiStatus: !keyOk ? 'missing_key' : paidAllowed ? 'ready' : 'paid_locked',
      quotaStatus: paidAllowed ? quotaStatus : 'locked',
      freeUsageInfo: 'Tidak termasuk Free Tier Rp 0. Membutuhkan API Key berbayar & izin manual Free Guard.',
      promoCreditInfo: promoInfo,
      rateLimitInfo: 'Maks. 15 permintaan/menit; dikunci Cost Guard secara default.',
      licenseTerms: 'Dikenakan biaya sesuai tarif billing Google Gemini API pengguna jika diaktifkan.',
      billingUnit: 'request',
      isPaidModel: true,
      unavailableReason: !keyOk
        ? 'GEMINI_API_KEY belum tersedia di server.'
        : !costGuard.allowPaidModels
        ? 'Terkunci oleh Free Guard (Mode Rp 0). Aktifkan izin model berbayar di Pengaturan jika ingin memakai model ini.'
        : undefined,
    },
    {
      id: 'gemini-nano-banana-2.1',
      provider: 'Google Gemini API (Berbayar)',
      name: 'Gemini Nano Banana 2.1',
      version: 'models/gemini-nano-banana-2.1',
      studioTargets: ['photo'],
      capabilities: [
        'Generasi & Editing Gambar Resolusi Tinggi (1K/2K)',
        'Restorasi & Peningkatan Detail Foto via Prompt',
      ],
      inputTypes: ['Teks Prompt', 'Foto Referensi'],
      outputTypes: ['PNG Resolusi Tinggi'],
      durationLimitLabel: '1 gambar per permintaan',
      resolutionLimitLabel: 'Hingga 2K',
      fileLimitLabel: 'Gambar input hingga 25 MB',
      integrationStatus: paidAllowed ? 'LIMITED' : 'NEEDS_SETUP',
      apiStatus: !keyOk ? 'missing_key' : paidAllowed ? 'ready' : 'paid_locked',
      quotaStatus: paidAllowed ? quotaStatus : 'locked',
      freeUsageInfo: 'Memerlukan API Key dengan billing aktif + persetujuan Free Guard.',
      promoCreditInfo: promoInfo,
      rateLimitInfo: 'Maks. 15 permintaan/menit.',
      licenseTerms: 'Tarif berbayar Google Gemini API berlaku jika diizinkan.',
      billingUnit: 'request',
      isPaidModel: true,
      unavailableReason: !costGuard.allowPaidModels
        ? 'Terkunci oleh Free Guard (Mode Rp 0).'
        : !keyOk
        ? 'GEMINI_API_KEY belum tersedia.'
        : undefined,
    },
    {
      id: 'lyria-3-clip-preview',
      provider: 'Google Gemini API (Berbayar)',
      name: 'Lyria 3 Clip Preview',
      version: 'models/lyria-3-clip-preview',
      studioTargets: ['video'],
      capabilities: ['Musik Latar AI 30 Detik'],
      inputTypes: ['Teks Arahan Musik'],
      outputTypes: ['Audio MP3 / WAV'],
      durationLimitLabel: 'Klip musik ~30 detik',
      resolutionLimitLabel: 'Audio stereo',
      fileLimitLabel: 'Output audio streaming',
      integrationStatus: paidAllowed ? 'LIMITED' : 'NEEDS_SETUP',
      apiStatus: !keyOk ? 'missing_key' : paidAllowed ? 'ready' : 'paid_locked',
      quotaStatus: paidAllowed ? quotaStatus : 'locked',
      freeUsageInfo: 'Memerlukan API Key berbayar. Mode gratis memakai audio latar lembut FFmpeg.',
      promoCreditInfo: promoInfo,
      rateLimitInfo: 'Maks. 15 permintaan/menit.',
      licenseTerms: 'Tarif berbayar Google API berlaku jika diaktifkan.',
      billingUnit: 'request',
      isPaidModel: true,
      unavailableReason: !costGuard.allowPaidModels
        ? 'Terkunci oleh Free Guard (Mode Rp 0).'
        : !keyOk
        ? 'GEMINI_API_KEY belum tersedia.'
        : undefined,
    },
    {
      id: 'gemini-omni-1.2-flash',
      provider: 'Google Gemini Interactions API (Berbayar)',
      name: 'Gemini Omni 1.2 Flash (Veo)',
      version: 'models/gemini-omni-1.2-flash',
      studioTargets: ['video'],
      capabilities: ['Text to Video Generatif', 'Image to Video Generatif'],
      inputTypes: ['Teks Prompt', 'Frame Awal / Akhir'],
      outputTypes: ['Video MP4 Generatif'],
      durationLimitLabel: 'Klip video pendek',
      resolutionLimitLabel: '720p',
      fileLimitLabel: 'Tidak tersedia di mode Rp 0',
      integrationStatus: 'UNAVAILABLE',
      apiStatus: 'not_integrated',
      quotaStatus: 'locked',
      freeUsageInfo: 'Belum diintegrasikan ke endpoint produksi demi menjaga keamanan kuota & biaya Rp 0.',
      promoCreditInfo: promoInfo,
      rateLimitInfo: 'Nonaktif.',
      licenseTerms: 'Memerlukan Interactions API berbayar & persetujuan billing.',
      billingUnit: 'request',
      isPaidModel: true,
      unavailableReason:
        'Video generatif AI belum diaktifkan pada server gratis. Gunakan Storyboard + FFmpeg Ken Burns (Gratis).',
    },
    {
      id: 'speaker-tracking-auto',
      provider: 'Pipeline Analisis Lokal',
      name: 'Pelacakan Pembicara Dinamis (Auto Face Pan)',
      version: 'Belum Tersedia',
      studioTargets: ['clips'],
      capabilities: ['Pelacakan Wajah Pembicara Otomatis'],
      inputTypes: ['Video MP4'],
      outputTypes: ['Video 9:16'],
      durationLimitLabel: '-',
      resolutionLimitLabel: '-',
      fileLimitLabel: '-',
      integrationStatus: 'UNAVAILABLE',
      apiStatus: 'not_integrated',
      quotaStatus: 'locked',
      freeUsageInfo: 'Saat ini Smart Reframe memakai pembingkaian tengah + latar buram FFmpeg yang stabil.',
      promoCreditInfo: 'Tidak berlaku.',
      rateLimitInfo: '-',
      licenseTerms: '-',
      billingUnit: 'gratis lokal',
      isPaidModel: false,
      unavailableReason:
        'Pelacakan wajah dinamis otomatis belum tersedia; gunakan Smart Reframe 9:16 FFmpeg.',
    },
    {
      id: 'ffmpeg-demo-sample',
      provider: 'Generator Contoh Lokal',
      name: 'Generator Video Uji Coba (DEMO)',
      version: 'FFmpeg Lavfi Generator',
      studioTargets: ['clips'],
      capabilities: ['Membuat Video Contoh 14 Detik untuk Uji Klip Video'],
      inputTypes: ['Tanpa Input'],
      outputTypes: ['Video MP4 1280×720 14 detik'],
      durationLimitLabel: '14 detik tetap',
      resolutionLimitLabel: '1280×720',
      fileLimitLabel: 'Sekitar ~0.4 MB',
      integrationStatus: 'DEMO',
      apiStatus: 'ready',
      quotaStatus: 'local_unlimited',
      freeUsageInfo: 'Hanya untuk demonstrasi alur Klip Video, bukan konten produksi nyata.',
      promoCreditInfo: 'Gratis lokal.',
      rateLimitInfo: 'Maks. 12/menit.',
      licenseTerms: 'Hanya untuk uji coba antarmuka.',
      billingUnit: 'gratis lokal',
      isPaidModel: false,
    },
  ];
}

export function directSmartAI(req: SmartDirectorRequest): SmartDirectorPlan {
  const catalog = buildModelCatalog(req.costGuard, req.creditLedger);
  const selectionMode: ProviderSelectionMode = req.selectionMode ?? 'smart';
  const remainingFree = Math.max(0, req.costGuard.dailyFreeCallsLimit - req.costGuard.dailyFreeCallsUsed);

  const taskToModelMap: Record<StudioTaskType, { primary: string; fallback?: string; steps: string[] }> = {
    'creative-direction': {
      primary: 'gemini-4-hydrogen',
      fallback: 'gemini-3.1-flash-lite',
      steps: [
        'Memahami ide dan format video sasaran',
        'Mencocokkan referensi karakter/produk',
        'Menyusun adegan storyboard, gerakan kamera & naskah narasi',
      ],
    },
    'assistant-chat': {
      primary: 'gemini-4-hydrogen',
      fallback: 'gemini-3.1-flash-lite',
      steps: ['Memahami konteks studio aktif', 'Memberikan saran langkah & prompt siap pakai'],
    },
    'video-understanding': {
      primary: 'gemini-4-hydrogen',
      fallback: 'gemini-3.1-flash-lite',
      steps: [
        'Membaca metadata FFprobe video sumber di server',
        'Mengekstrak frame kunci & transkrip suara',
        'Mendeteksi momen kandidat, hook, judul & subtitle',
      ],
    },
    'audio-transcription': {
      primary: 'gemini-3.5-transcribe',
      steps: ['Memvalidasi stream audio/video', 'Mentranskripsi ucapan secara akurat'],
    },
    'voice-tts': {
      primary: 'gemini-3.8-flash-lite-tts',
      steps: ['Menyiapkan naskah & gaya narator', 'Menghasilkan audio WAV siap pakai'],
    },
    'video-render-local': {
      primary: 'ffmpeg-local-x264',
      steps: [
        'Menyiapkan gambar tiap adegan & referensi',
        'Menerapkan efek gerak Ken Burns (FFmpeg lokal)',
        'Menggabungkan narasi & memvalidasi output MP4 via FFprobe',
      ],
    },
    'image-edit-local': {
      primary: 'html5-canvas-compositor',
      steps: ['Memuat foto ke kanvas browser', 'Menerapkan filter warna, rasio & teks overlay'],
    },
    'ai-image-gen': {
      primary: 'gemini-3.1-flash-lite-image',
      steps: [
        'Memeriksa izin Free Guard & kuota',
        'Mengirim prompt + referensi visual ke Gemini Image',
        'Menyimpan hasil ke Galeri Foto & Pusat Unduhan',
      ],
    },
    'ai-video-gen': {
      primary: 'gemini-omni-1.2-flash',
      steps: ['Video generatif AI belum aktif pada mode gratis'],
    },
    'ai-music-gen': {
      primary: 'lyria-3-clip-preview',
      steps: ['Memeriksa izin Free Guard', 'Menghasilkan klip musik Lyria'],
    },
  };

  const spec = taskToModelMap[req.task];
  let selected =
    selectionMode === 'manual' && req.manualModelId
      ? catalog.find((m) => m.id === req.manualModelId)
      : catalog.find((m) => m.id === spec.primary);

  if (!selected) {
    selected = catalog.find((m) => m.id === spec.primary) ?? catalog[0];
  }

  // Enforce compatibility: never allow manual mode to pick an incompatible model for another studio/modality
  const studioCompatible =
    selected.studioTargets.includes(req.studio) || selected.studioTargets.includes('shared');

  const fallback =
    spec.fallback && !selected.isPaidModel
      ? catalog.find((m) => m.id === spec.fallback && !m.isPaidModel)
      : undefined;

  const isLocal = selected.billingUnit === 'gratis lokal';
  const estimatedUsage = isLocal ? 0 : 1;
  const remainingBefore = isLocal ? 0 : remainingFree;
  const remainingAfter = isLocal ? 0 : Math.max(0, remainingBefore - estimatedUsage);

  let allowed = true;
  let reason = `Menggunakan ${selected.name} (${selected.provider}).`;

  if (!studioCompatible) {
    allowed = false;
    reason = `Model ${selected.name} tidak mendukung tugas pada studio ini. Pilih model yang sesuai atau gunakan Smart Mode.`;
  } else if (selected.integrationStatus === 'UNAVAILABLE') {
    allowed = false;
    reason = selected.unavailableReason || 'Model belum tersedia.';
  } else if (selected.isPaidModel && !req.costGuard.allowPaidModels) {
    allowed = false;
    reason = 'Diblokir Free Guard (Mode Rp 0). Fitur berbayar tidak pernah dijalankan secara otomatis.';
  } else if (!isLocal && !req.costGuard.geminiKeyConfigured) {
    allowed = false;
    reason = 'GEMINI_API_KEY belum tersedia di Secrets server.';
  } else if (!isLocal && remainingFree <= 0) {
    allowed = false;
    reason = `Kuota gratis harian (${req.costGuard.dailyFreeCallsLimit} request) telah habis.`;
  }

  const cleanPrompt = req.prompt.trim();
  const optimizedPromptHint = cleanPrompt
    ? cleanPrompt.length < 30
      ? `${cleanPrompt} — sertakan suasana pencahayaan, sudut pandang kamera, dan tujuan audiens agar hasil lebih tajam.`
      : cleanPrompt
    : 'Masukkan deskripsi ide utama agar Smart AI Director dapat mengoptimalkan arahan.';

  return {
    studio: req.studio,
    task: req.task,
    selectionMode,
    selectedModel: selected,
    fallbackModel: fallback,
    allowed,
    requiresPaidApproval: selected.isPaidModel,
    estimatedUsage,
    unit: selected.billingUnit,
    remainingBefore,
    remainingAfter,
    steps: spec.steps,
    optimizedPromptHint,
    reason,
  };
}

export function selectSmartModel(
  task: StudioTaskType,
  costGuard: CostGuardState
): ModelRouteDecision {
  switch (task) {
    case 'creative-direction':
    case 'assistant-chat':
    case 'video-understanding':
      return {
        task,
        model: 'gemini-4-hydrogen',
        provider: 'gemini-free',
        allowed: costGuard.geminiKeyConfigured && costGuard.dailyFreeCallsUsed < costGuard.dailyFreeCallsLimit,
        requiresPaidApproval: false,
        capabilityStatus: costGuard.geminiKeyConfigured ? 'WORKING' : 'NEEDS_CONFIGURATION',
        reason: costGuard.geminiKeyConfigured
          ? 'Model multimodal cepat hemat kuota gratis (Gemini 4 Hydrogen).'
          : 'GEMINI_API_KEY belum tersedia di server.',
      };
    case 'audio-transcription':
      return {
        task,
        model: 'gemini-3.5-transcribe',
        provider: 'gemini-free',
        allowed: costGuard.geminiKeyConfigured && costGuard.dailyFreeCallsUsed < costGuard.dailyFreeCallsLimit,
        requiresPaidApproval: false,
        capabilityStatus: costGuard.geminiKeyConfigured ? 'WORKING' : 'NEEDS_CONFIGURATION',
        reason: costGuard.geminiKeyConfigured
          ? 'Transkripsi audio khusus (Gemini 3.5 Transcribe).'
          : 'GEMINI_API_KEY belum tersedia di server.',
      };
    case 'voice-tts':
      return {
        task,
        model: 'gemini-3.8-flash-lite-tts',
        provider: 'gemini-free',
        allowed: costGuard.geminiKeyConfigured && costGuard.dailyFreeCallsUsed < costGuard.dailyFreeCallsLimit,
        requiresPaidApproval: false,
        capabilityStatus: costGuard.geminiKeyConfigured ? 'WORKING' : 'NEEDS_CONFIGURATION',
        reason: costGuard.geminiKeyConfigured
          ? 'Sintesis suara narasi WAV cepat (Gemini 3.8 Flash Lite TTS).'
          : 'GEMINI_API_KEY belum tersedia di server.',
      };
    case 'video-render-local':
      return {
        task,
        model: 'ffmpeg-local-x264',
        provider: 'ffmpeg-local',
        allowed: true,
        requiresPaidApproval: false,
        capabilityStatus: 'WORKING',
        reason: 'Animasi kamera Ken Burns pada gambar diam & komposisi video lokal gratis dengan FFmpeg.',
      };
    case 'image-edit-local':
      return {
        task,
        model: 'html5-canvas-compositor',
        provider: 'browser-canvas',
        allowed: true,
        requiresPaidApproval: false,
        capabilityStatus: 'WORKING',
        reason: 'Penyuntingan gambar & thumbnail langsung di browser tanpa biaya.',
      };
    case 'ai-image-gen':
      return {
        task,
        model: 'gemini-3.1-flash-lite-image',
        provider: 'gemini-paid',
        allowed: costGuard.allowPaidModels && costGuard.geminiKeyConfigured,
        requiresPaidApproval: true,
        capabilityStatus: costGuard.allowPaidModels && costGuard.geminiKeyConfigured ? 'WORKING' : 'NEEDS_CONFIGURATION',
        reason: costGuard.allowPaidModels
          ? 'Mode berbayar diizinkan pengguna.'
          : 'Diblokir Cost Guard: Gemini Image memerlukan API key berbayar.',
      };
    case 'ai-video-gen':
      return {
        task,
        model: 'gemini-omni-1.2-flash',
        provider: 'gemini-paid',
        allowed: costGuard.allowPaidModels && costGuard.geminiKeyConfigured,
        requiresPaidApproval: true,
        capabilityStatus: costGuard.allowPaidModels && costGuard.geminiKeyConfigured ? 'WORKING' : 'NEEDS_CONFIGURATION',
        reason: costGuard.allowPaidModels
          ? 'Mode berbayar diizinkan pengguna.'
          : 'Diblokir Cost Guard: Video generatif AI memerlukan API key berbayar. Gunakan FFmpeg Ken Burns gratis.',
      };
    case 'ai-music-gen':
      return {
        task,
        model: 'lyria-3-clip-preview',
        provider: 'gemini-paid',
        allowed: costGuard.allowPaidModels && costGuard.geminiKeyConfigured,
        requiresPaidApproval: true,
        capabilityStatus: costGuard.allowPaidModels && costGuard.geminiKeyConfigured ? 'WORKING' : 'NEEDS_CONFIGURATION',
        reason: costGuard.allowPaidModels
          ? 'Mode berbayar diizinkan pengguna.'
          : 'Diblokir Cost Guard: Lyria Music memerlukan API key berbayar.',
      };
  }
}

export function evaluateCostGuard(
  guard: CostGuardState,
  isPaidCall: boolean
): { allowed: boolean; reason: string } {
  if (isPaidCall && !guard.allowPaidModels) {
    return {
      allowed: false,
      reason: 'Fitur ini memerlukan model berbayar dan diblokir oleh Free Guard agar tidak menimbulkan biaya tanpa persetujuan.',
    };
  }
  if (!guard.geminiKeyConfigured) {
    return {
      allowed: false,
      reason: 'Kunci API Gemini belum dikonfigurasi pada lingkungan server.',
    };
  }
  if (guard.dailyFreeCallsUsed >= guard.dailyFreeCallsLimit) {
    return {
      allowed: false,
      reason: `Batas aman harian (${guard.dailyFreeCallsLimit} permintaan) telah tercapai untuk melindungi kuota gratis Anda.`,
    };
  }
  return { allowed: true, reason: 'Aman dijalankan.' };
}

export function clampClipWindow(
  startSec: number,
  endSec: number,
  totalDurationSec: number
): { startSec: number; endSec: number; durationSec: number } {
  const safeTotal = Math.max(1, Number.isFinite(totalDurationSec) ? totalDurationSec : 1);
  const start = Math.max(0, Math.min(startSec, safeTotal - 0.5));
  const rawEnd = Math.max(start + 0.5, endSec);
  const end = Math.min(safeTotal, rawEnd);
  return {
    startSec: Number(start.toFixed(2)),
    endSec: Number(end.toFixed(2)),
    durationSec: Number((end - start).toFixed(2)),
  };
}

export function estimateEngagementLabel(moment: ViralMoment): 'Tinggi' | 'Sedang' | 'Dasar' {
  const avg = (moment.emotionalPull + moment.clarityScore) / 2;
  if (avg >= 7.5) return 'Tinggi';
  if (avg >= 5.5) return 'Sedang';
  return 'Dasar';
}

export function rankClipCandidates(
  moments: ViralMoment[],
  videoTitle = 'Klip'
): ClipCandidate[] {
  const categoryBonus: Record<ViralMoment['category'], number> = {
    mengejutkan: 1.4,
    emosional: 1.3,
    lucu: 1.25,
    informatif: 1.15,
  };

  const sorted = [...moments].sort((a, b) => {
    const durA = Math.max(1, a.endSec - a.startSec);
    const durB = Math.max(1, b.endSec - b.startSec);
    const pacingA = durA >= 6 && durA <= 45 ? 1.2 : 0.9;
    const pacingB = durB >= 6 && durB <= 45 ? 1.2 : 0.9;

    const weightA = (a.emotionalPull * 0.6 + a.clarityScore * 0.4) * categoryBonus[a.category] * pacingA;
    const weightB = (b.emotionalPull * 0.6 + b.clarityScore * 0.4) * categoryBonus[b.category] * pacingB;
    return weightB - weightA;
  });

  const tagMap: Record<ViralMoment['category'], string[]> = {
    lucu: ['#Komedi', '#MomenLucu', '#ReelsIndonesia'],
    emosional: ['#KisahInspiratif', '#Menyentuh', '#ShortsID'],
    mengejutkan: ['#PlotTwist', '#FaktaUnik', '#ViralID'],
    informatif: ['#TipsPraktis', '#Edukasi', '#BelajarCepat'],
  };

  return sorted.map((moment, idx) => ({
    id: `cand_${moment.id}`,
    rank: idx + 1,
    moment,
    engagementEstimate: estimateEngagementLabel(moment),
    recommendedTitle: moment.title || `${videoTitle} — Bagian ${idx + 1}`,
    recommendedCaption: `${moment.hookLine} ${moment.captionLine}`.trim(),
    hashtags: tagMap[moment.category],
    selected: idx < 2,
  }));
}

export function formatSrtTimestamp(seconds: number): string {
  const safe = Math.max(0, seconds);
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = Math.floor(safe % 60);
  const ms = Math.round((safe - Math.floor(safe)) * 1000);
  const pad = (n: number, len = 2) => String(n).padStart(len, '0');
  return `${pad(hrs)}:${pad(mins)}:${pad(secs)},${pad(ms, 3)}`;
}

export function cuesToSrt(cues: SubtitleCue[], offsetSec = 0): string {
  const filtered = cues
    .map((cue) => ({
      ...cue,
      startSec: Number((cue.startSec - offsetSec).toFixed(3)),
      endSec: Number((cue.endSec - offsetSec).toFixed(3)),
    }))
    .filter((cue) => cue.endSec > 0 && cue.text.trim().length > 0);

  return filtered
    .map((cue, index) => {
      const start = Math.max(0, cue.startSec);
      const end = Math.max(start + 0.3, cue.endSec);
      return `${index + 1}\n${formatSrtTimestamp(start)} --> ${formatSrtTimestamp(end)}\n${cue.text.trim()}\n`;
    })
    .join('\n');
}

export function matchReferencesForPrompt(
  prompt: string,
  references: ReferenceItem[]
): ReferenceItem[] {
  const tokens = prompt
    .toLowerCase()
    .split(/[^a-z0-9\u00c0-\u024f]+/i)
    .filter((t) => t.length >= 3);

  if (tokens.length === 0) return [];

  const scored = references
    .map((ref) => {
      const haystack = `${ref.name} ${ref.category} ${ref.description} ${ref.consistencyNotes} ${ref.tags.join(' ')}`.toLowerCase();
      let matches = 0;
      for (const token of tokens) {
        if (haystack.includes(token)) matches += 1;
      }
      return { ref, matches };
    })
    .filter((item) => item.matches > 0)
    .sort((a, b) => b.matches - a.matches);

  return scored.map((s) => s.ref);
}

export function reorderScenes(
  scenes: StoryboardScene[],
  fromIndex: number,
  toIndex: number
): StoryboardScene[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= scenes.length ||
    toIndex >= scenes.length ||
    fromIndex === toIndex
  ) {
    return scenes;
  }
  const copy = [...scenes];
  const [moved] = copy.splice(fromIndex, 1);
  copy.splice(toIndex, 0, moved);
  return copy.map((scene, idx) => ({
    ...scene,
    sceneNumber: idx + 1,
  }));
}

export function duplicateScene(
  scenes: StoryboardScene[],
  index: number
): StoryboardScene[] {
  if (index < 0 || index >= scenes.length || scenes.length >= 8) {
    return scenes;
  }
  const source = scenes[index];
  const copy: StoryboardScene = {
    ...source,
    id: `sc_dup_${Date.now()}_${index}`,
    title: `${source.title} (Salinan)`,
  };
  const next = [...scenes.slice(0, index + 1), copy, ...scenes.slice(index + 1)];
  return next.map((scene, idx) => ({
    ...scene,
    sceneNumber: idx + 1,
  }));
}

export function checkSceneContinuity(scenes: StoryboardScene[]): ContinuityIssue[] {
  const issues: ContinuityIssue[] = [];
  if (scenes.length === 0) return issues;

  let prevRefId: string | undefined;
  let prevLighting = '';

  for (const scene of scenes) {
    if (scene.durationSec < 2) {
      issues.push({
        severity: 'warning',
        sceneNumber: scene.sceneNumber,
        message: `Durasi adegan ${scene.sceneNumber} terlalu singkat (${scene.durationSec} detik).`,
        suggestion: 'Gunakan minimal 3 detik agar penonton sempat membaca visual & narasi.',
      });
    }
    if (prevRefId && scene.referenceId && prevRefId !== scene.referenceId) {
      issues.push({
        severity: 'info',
        sceneNumber: scene.sceneNumber,
        message: `Pergantian referensi karakter/subjek pada adegan ${scene.sceneNumber}.`,
        suggestion: 'Pastikan transisi "fade" dipakai agar perpindahan subjek terasa halus.',
      });
    }
    if (prevLighting && scene.lightingMood && prevLighting !== scene.lightingMood && scene.transition === 'cut') {
      issues.push({
        severity: 'info',
        sceneNumber: scene.sceneNumber,
        message: `Pencahayaan berubah dari "${prevLighting}" ke "${scene.lightingMood}" dengan potongan langsung.`,
        suggestion: 'Pertimbangkan transisi "fade" untuk menjaga kesinambungan suasana.',
      });
    }
    if (scene.narration.trim().split(/\s+/).length > scene.durationSec * 3.5) {
      issues.push({
        severity: 'warning',
        sceneNumber: scene.sceneNumber,
        message: `Teks narasi adegan ${scene.sceneNumber} cukup padat untuk durasi ${scene.durationSec} detik.`,
        suggestion: 'Tambah durasi adegan 1–2 detik atau ringkas kalimat narasi.',
      });
    }
    prevRefId = scene.referenceId ?? prevRefId;
    prevLighting = scene.lightingMood || prevLighting;
  }

  return issues;
}
