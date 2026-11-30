import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type {
  CapabilityMatrixItem,
  CostGuardState,
  CreativeProject,
  DownloadAsset,
  JobItem,
  ReferenceItem,
} from '../src/shared/types.ts';

export const DATA_ROOT = path.resolve(process.cwd(), 'data');
export const MEDIA_FOLDERS = {
  uploads: path.join(DATA_ROOT, 'uploads'),
  exports: path.join(DATA_ROOT, 'exports'),
  audio: path.join(DATA_ROOT, 'audio'),
  thumbnails: path.join(DATA_ROOT, 'thumbnails'),
  references: path.join(DATA_ROOT, 'references'),
  temp: path.join(DATA_ROOT, 'temp'),
} as const;

export type MediaFolderKey = keyof typeof MEDIA_FOLDERS;

const DB_PATH = path.join(DATA_ROOT, 'studio-db.json');

interface StudioDatabase {
  references: ReferenceItem[];
  projects: CreativeProject[];
  jobs: JobItem[];
  downloads: DownloadAsset[];
  costGuard: CostGuardState;
}

function ensureDirectories(): void {
  if (!fs.existsSync(DATA_ROOT)) {
    fs.mkdirSync(DATA_ROOT, { recursive: true });
  }
  for (const dir of Object.values(MEDIA_FOLDERS)) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
}

export function resolveSafeMediaPath(folder: string, filename: string): string | null {
  if (!(folder in MEDIA_FOLDERS)) {
    return null;
  }
  const baseDir = MEDIA_FOLDERS[folder as MediaFolderKey];
  const cleanName = path.basename(filename);
  if (!cleanName || cleanName !== filename || cleanName.includes('..')) {
    return null;
  }
  const resolved = path.resolve(baseDir, cleanName);
  if (!resolved.startsWith(baseDir + path.sep)) {
    return null;
  }
  return resolved;
}

export function resolveAssetOrMediaPath(urlPath: string): string | null {
  if (urlPath.startsWith('/src/assets/images/')) {
    const clean = path.basename(urlPath);
    const baseDir = path.resolve(process.cwd(), 'src', 'assets', 'images');
    const resolved = path.resolve(baseDir, clean);
    if (resolved.startsWith(baseDir + path.sep) && fs.existsSync(resolved)) {
      return resolved;
    }
  }
  const match = urlPath.match(/^\/api\/media\/([a-z]+)\/([^/?#]+)$/);
  if (match) {
    const resolved = resolveSafeMediaPath(match[1], decodeURIComponent(match[2]));
    if (resolved && fs.existsSync(resolved)) {
      return resolved;
    }
  }
  return null;
}

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function isGeminiKeyAvailable(): boolean {
  const key = process.env.GEMINI_API_KEY?.trim();
  return Boolean(key && key !== 'MY_GEMINI_API_KEY');
}

function createInitialDb(): StudioDatabase {
  const now = new Date().toISOString();
  return {
    references: [
      {
        id: 'ref_maya_karakter',
        name: 'Maya — Presenter Studio',
        category: 'karakter',
        description: 'Perempuan Indonesia muda mengenakan jaket linen zaitun dan kaus krem di studio cahaya alami.',
        consistencyNotes: 'Pertahankan warna jaket zaitun, ekspresi ramah, rambut sebahu bergelombang, dan pencahayaan hangat.',
        tags: ['maya', 'presenter', 'karakter', 'ramah', 'studio', 'edukasi'],
        imageUrl: '/src/assets/images/ref_character_maya_1796001770100.jpg',
        createdAt: now,
      },
      {
        id: 'ref_kopi_jakarta',
        name: 'Kafe Pagi Jakarta',
        category: 'lokasi',
        description: 'Barista menyeduh kopi pour-over di meja kayu jati dekat jendela saat hujan pagi di Jakarta.',
        consistencyNotes: 'Pertahankan nuansa kayu hangat, uap kopi, tetesan hujan di kaca, dan gaya dokumenter 35mm.',
        tags: ['kopi', 'barista', 'jakarta', 'hujan', 'kafe', 'pagi'],
        imageUrl: '/src/assets/images/preset_coffee_jakarta_1796001770380.jpg',
        createdAt: now,
      },
      {
        id: 'ref_produk_serum',
        name: 'Serum Botani Amber',
        category: 'produk',
        description: 'Botol kaca serum amber dengan pipet hitam di atas batu travertine pucat dan daun hijau segar.',
        consistencyNotes: 'Jaga bentuk botol amber tanpa label teks, bayangan jendela lembut, dan aksen daun alami.',
        tags: ['produk', 'skincare', 'serum', 'botol', 'alami', 'iklan'],
        imageUrl: '/src/assets/images/ref_product_skincare_1796001770034.jpg',
        createdAt: now,
      },
    ],
    projects: [],
    jobs: [],
    downloads: [],
    costGuard: {
      allowPaidModels: false,
      dailyFreeCallsLimit: 120,
      dailyFreeCallsUsed: 0,
      maxUploadMb: 150,
      lastResetDate: todayIsoDate(),
      geminiKeyConfigured: isGeminiKeyAvailable(),
    },
  };
}

export function loadDb(): StudioDatabase {
  ensureDirectories();
  let db: StudioDatabase;
  if (!fs.existsSync(DB_PATH)) {
    db = createInitialDb();
    saveDb(db);
  } else {
    try {
      const raw = fs.readFileSync(DB_PATH, 'utf-8');
      db = JSON.parse(raw) as StudioDatabase;
    } catch {
      db = createInitialDb();
      saveDb(db);
    }
  }
  const today = todayIsoDate();
  if (db.costGuard.lastResetDate !== today) {
    db.costGuard.dailyFreeCallsUsed = 0;
    db.costGuard.lastResetDate = today;
  }
  db.costGuard.geminiKeyConfigured = isGeminiKeyAvailable();
  return db;
}

export function saveDb(db: StudioDatabase): void {
  ensureDirectories();
  db.costGuard.geminiKeyConfigured = isGeminiKeyAvailable();
  fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2), 'utf-8');
}

export function incrementFreeCallUsage(): CostGuardState {
  const db = loadDb();
  db.costGuard.dailyFreeCallsUsed += 1;
  saveDb(db);
  return db.costGuard;
}

export function addReference(item: Omit<ReferenceItem, 'id' | 'createdAt'>): ReferenceItem {
  const db = loadDb();
  const created: ReferenceItem = {
    ...item,
    id: `ref_${crypto.randomBytes(5).toString('hex')}`,
    createdAt: new Date().toISOString(),
  };
  db.references.unshift(created);
  saveDb(db);
  return created;
}

export function removeReference(id: string): boolean {
  const db = loadDb();
  const prevLen = db.references.length;
  db.references = db.references.filter((r) => r.id !== id);
  saveDb(db);
  return db.references.length < prevLen;
}

export function upsertProject(project: CreativeProject): CreativeProject {
  const db = loadDb();
  const idx = db.projects.findIndex((p) => p.id === project.id);
  const updated: CreativeProject = { ...project, updatedAt: new Date().toISOString() };
  if (idx >= 0) {
    db.projects[idx] = updated;
  } else {
    db.projects.unshift(updated);
  }
  db.projects = db.projects.slice(0, 40);
  saveDb(db);
  return updated;
}

export function deleteProject(id: string): boolean {
  const db = loadDb();
  const prev = db.projects.length;
  db.projects = db.projects.filter((p) => p.id !== id);
  saveDb(db);
  return db.projects.length < prev;
}

export function registerDownload(asset: Omit<DownloadAsset, 'id' | 'createdAt'>): DownloadAsset {
  const db = loadDb();
  const created: DownloadAsset = {
    ...asset,
    id: `dl_${crypto.randomBytes(5).toString('hex')}`,
    createdAt: new Date().toISOString(),
  };
  db.downloads.unshift(created);
  db.downloads = db.downloads.slice(0, 60);
  saveDb(db);
  return created;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function updateCostGuard(patch: Partial<Pick<CostGuardState, 'allowPaidModels' | 'dailyFreeCallsLimit'>>): CostGuardState {
  const db = loadDb();
  if (typeof patch.allowPaidModels === 'boolean') {
    db.costGuard.allowPaidModels = patch.allowPaidModels;
  }
  if (typeof patch.dailyFreeCallsLimit === 'number' && patch.dailyFreeCallsLimit >= 10 && patch.dailyFreeCallsLimit <= 1000) {
    db.costGuard.dailyFreeCallsLimit = Math.round(patch.dailyFreeCallsLimit);
  }
  saveDb(db);
  return db.costGuard;
}

export function purgeUserMediaAndHistory(): void {
  ensureDirectories();
  for (const folderKey of ['uploads', 'exports', 'audio', 'thumbnails', 'temp'] as MediaFolderKey[]) {
    const dir = MEDIA_FOLDERS[folderKey];
    for (const entry of fs.readdirSync(dir)) {
      fs.rmSync(path.join(dir, entry), { force: true, recursive: true });
    }
  }
  const fresh = createInitialDb();
  saveDb(fresh);
}

export function buildCapabilitiesMatrix(costGuard: CostGuardState): CapabilityMatrixItem[] {
  const keyOk = costGuard.geminiKeyConfigured;
  const paidOk = keyOk && costGuard.allowPaidModels;

  return [
    {
      id: 'cap-director',
      name: 'Sutradara Kreatif, Storyboard, Peningkat Prompt & Revisi Cerdas',
      category: 'creative',
      provider: 'Gemini 4 Hydrogen (Gratis)',
      status: keyOk ? 'WORKING' : 'NEEDS_CONFIGURATION',
      note: keyOk
        ? 'Menghasilkan dan merevisi naskah, adegan, kontinuitas, dan saran ide nyata dari deskripsi.'
        : 'Memerlukan GEMINI_API_KEY aktif di server.',
    },
    {
      id: 'cap-tts',
      name: 'Suara & Narasi AI (Tunggal & Dual-Pembicara)',
      category: 'creative',
      provider: 'Gemini 3.8 Flash TTS',
      status: keyOk ? 'WORKING' : 'NEEDS_CONFIGURATION',
      note: keyOk
        ? 'Menghasilkan berkas audio narasi WAV nyata yang langsung bisa digabung ke video.'
        : 'Memerlukan GEMINI_API_KEY aktif di server.',
    },
    {
      id: 'cap-transcribe',
      name: 'Pengenalan Ucapan & Transkrip Audio/Video',
      category: 'viral',
      provider: 'Gemini 3.5 Transcribe + Web Speech API',
      status: keyOk ? 'WORKING' : 'NEEDS_CONFIGURATION',
      note: keyOk
        ? 'Transkrip berkas audio/video di server serta dikte mikrofon langsung di browser.'
        : 'Dikte mikrofon browser tersedia; transkrip berkas menunggu GEMINI_API_KEY.',
    },
    {
      id: 'cap-video-local',
      name: 'Video Ken Burns Multi-Adegan & Editor Video Dasar',
      category: 'creative',
      provider: 'FFmpeg Server Engine (Gratis Lokal)',
      status: 'WORKING',
      note: 'Animasi kamera Ken Burns pada gambar diam pengguna, transisi fade, narasi WAV, trim, dan ekspor MP4 tervalidasi (bukan video generatif AI).',
    },
    {
      id: 'cap-viral-clip',
      name: 'Pemahaman Video, Deteksi Momen & Ekspor Klip 9:16',
      category: 'viral',
      provider: 'Gemini 4 Hydrogen + FFmpeg Server',
      status: keyOk ? 'WORKING' : 'NEEDS_CONFIGURATION',
      note: keyOk
        ? 'Memotong klip vertikal 9:16, membakar subtitle SRT, dan mengestimasi peringkat potensi keterlibatan.'
        : 'Pemotongan manual & reframing FFmpeg siap; analisis momen AI menunggu GEMINI_API_KEY.',
    },
    {
      id: 'cap-image-edit-local',
      name: 'Editor Gambar, Filter Warna & Pembuat Thumbnail',
      category: 'creative',
      provider: 'HTML5 Canvas + FFmpeg Frame Extractor',
      status: 'WORKING',
      note: 'Menyunting foto, crop rasio, teks thumbnail, dan ekspor PNG secara lokal tanpa biaya.',
    },
    {
      id: 'cap-demo-sample',
      name: 'Video Contoh Uji Coba Klip Viral',
      category: 'viral',
      provider: 'FFmpeg Sample Generator',
      status: 'DEMO',
      note: 'Video MP4 sintetis untuk mencoba alur Klip Viral tanpa harus menyiapkan rekaman terlebih dahulu.',
    },
    {
      id: 'cap-char-synth',
      name: 'Konsistensi Karakter Generatif Multi-Pose Otomatis',
      category: 'shared',
      provider: 'Mode Lokal / Tanpa Generator Gambar Berbayar',
      status: 'UNAVAILABLE',
      note: 'Pada mode gratis, konsistensi karakter dilakukan dengan memakai ulang foto referensi pilihan Anda dan catatan arahan visual antar adegan.',
    },
    {
      id: 'cap-image-ai',
      name: 'Generator Gambar AI Generatif',
      category: 'creative',
      provider: 'Gemini 3.1 Flash Lite Image (Berbayar)',
      status: paidOk ? 'WORKING' : 'NEEDS_CONFIGURATION',
      note: paidOk
        ? 'Diaktifkan oleh persetujuan Anda di Cost Guard.'
        : 'Terkunci oleh Cost Guard (memerlukan API berbayar). Gunakan foto sendiri atau Pustaka Referensi.',
    },
    {
      id: 'cap-omni-video',
      name: 'Generator Video AI Generatif (Omni Flash)',
      category: 'creative',
      provider: 'Gemini Omni 1.2 Flash (Berbayar)',
      status: paidOk ? 'WORKING' : 'NEEDS_CONFIGURATION',
      note: paidOk
        ? 'Diaktifkan oleh persetujuan Anda di Cost Guard.'
        : 'Terkunci oleh Cost Guard. Gunakan Video Ken Burns FFmpeg gratis dari gambar Anda.',
    },
    {
      id: 'cap-music-ai',
      name: 'Generator Musik AI (Lyria)',
      category: 'creative',
      provider: 'Lyria 3 Clip Preview (Berbayar)',
      status: paidOk ? 'WORKING' : 'NEEDS_CONFIGURATION',
      note: paidOk
        ? 'Diaktifkan oleh persetujuan Anda di Cost Guard.'
        : 'Terkunci oleh Cost Guard. Gunakan audio latar lembut bawaan FFmpeg.',
    },
  ];
}
