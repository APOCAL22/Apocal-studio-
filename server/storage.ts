import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  CapabilityMatrixItem,
  CostGuardState,
  CreativeProject,
  CreditLedgerState,
  CreditTransaction,
  DownloadAsset,
  JobItem,
  PhotoGalleryItem,
  ProviderAvailability,
  ReferenceItem,
  StudioTarget,
} from '../src/shared/types.ts';
import { evaluateCostGuard } from '../src/shared/studioLogic.ts';

export const DATA_ROOT = path.resolve(process.cwd(), 'data');

export function buildMediaFolders(root: string) {
  return {
    uploads: path.join(root, 'uploads'),
    exports: path.join(root, 'exports'),
    audio: path.join(root, 'audio'),
    thumbnails: path.join(root, 'thumbnails'),
    references: path.join(root, 'references'),
    temp: path.join(root, 'temp'),
  } as const;
}

export const MEDIA_FOLDERS = buildMediaFolders(DATA_ROOT);
export type MediaFolderKey = keyof typeof MEDIA_FOLDERS;

export interface AuthRecord {
  passcodeHash: string;
  passcodeSalt: string;
  updatedAt: string;
}

export interface StudioDatabase {
  references: ReferenceItem[];
  projects: CreativeProject[];
  jobs: JobItem[];
  downloads: DownloadAsset[];
  photoGallery?: PhotoGalleryItem[];
  creditTransactions?: CreditTransaction[];
  costGuard: CostGuardState;
  auth?: AuthRecord;
}

export interface RecoveryStatus {
  lastLoadedAt: string;
  recoveredFromBackup: boolean;
  lastCorruptBackupPath?: string;
}

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function hasEnvSecret(name: string): boolean {
  const val = process.env[name]?.trim();
  return Boolean(val && !val.startsWith('MY_'));
}

export function isGeminiKeyAvailable(): boolean {
  return hasEnvSecret('GEMINI_API_KEY');
}

export function getServerProviderAvailability(): ProviderAvailability {
  return {
    gemini: isGeminiKeyAvailable(),
    cloudflare: hasEnvSecret('CLOUDFLARE_ACCOUNT_ID') && hasEnvSecret('CLOUDFLARE_API_TOKEN'),
    groq: hasEnvSecret('GROQ_API_KEY'),
    openrouter: hasEnvSecret('OPENROUTER_API_KEY'),
    cerebras: hasEnvSecret('CEREBRAS_API_KEY'),
    fal: hasEnvSecret('FAL_KEY'),
    bfl: hasEnvSecret('BFL_API_KEY'),
    deepgram: hasEnvSecret('DEEPGRAM_API_KEY'),
  };
}

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

export function validateStudioDatabase(raw: unknown): raw is StudioDatabase {
  if (!isPlainObject(raw)) return false;

  const { references, projects, jobs, downloads, costGuard, auth } = raw;
  if (
    !Array.isArray(references) ||
    !Array.isArray(projects) ||
    !Array.isArray(jobs) ||
    !Array.isArray(downloads)
  ) {
    return false;
  }

  for (const r of references) {
    if (!isPlainObject(r) || typeof r.id !== 'string' || typeof r.name !== 'string' || typeof r.imageUrl !== 'string') {
      return false;
    }
  }
  for (const p of projects) {
    if (!isPlainObject(p) || typeof p.id !== 'string' || typeof p.title !== 'string') {
      return false;
    }
  }
  for (const j of jobs) {
    if (!isPlainObject(j) || typeof j.id !== 'string' || typeof j.status !== 'string') {
      return false;
    }
  }
  for (const d of downloads) {
    if (!isPlainObject(d) || typeof d.id !== 'string' || typeof d.url !== 'string') {
      return false;
    }
  }

  if (!isPlainObject(costGuard)) return false;
  if (
    typeof costGuard.allowPaidModels !== 'boolean' ||
    typeof costGuard.dailyFreeCallsLimit !== 'number' ||
    !Number.isFinite(costGuard.dailyFreeCallsLimit) ||
    costGuard.dailyFreeCallsLimit < 1 ||
    typeof costGuard.dailyFreeCallsUsed !== 'number' ||
    !Number.isFinite(costGuard.dailyFreeCallsUsed) ||
    costGuard.dailyFreeCallsUsed < 0 ||
    typeof costGuard.maxUploadMb !== 'number' ||
    !Number.isFinite(costGuard.maxUploadMb) ||
    typeof costGuard.lastResetDate !== 'string'
  ) {
    return false;
  }

  if (auth !== undefined) {
    if (!isPlainObject(auth)) return false;
    if (
      typeof auth.passcodeHash !== 'string' ||
      auth.passcodeHash.length === 0 ||
      typeof auth.passcodeSalt !== 'string' ||
      auth.passcodeSalt.length === 0
    ) {
      return false;
    }
  }

  return true;
}

export function createInitialDb(): StudioDatabase {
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
    photoGallery: [],
    creditTransactions: [],
    costGuard: {
      allowPaidModels: false,
      dailyFreeCallsLimit: 120,
      dailyFreeCallsUsed: 0,
      maxUploadMb: 150,
      lastResetDate: todayIsoDate(),
      geminiKeyConfigured: isGeminiKeyAvailable(),
      providers: getServerProviderAvailability(),
    },
  };
}

function atomicWriteJson(targetPath: string, payload: unknown): void {
  const dir = path.dirname(targetPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const serialized = JSON.stringify(payload, null, 2);
  const tmpPath = `${targetPath}.tmp.${process.pid}.${crypto.randomBytes(4).toString('hex')}`;
  let fd: number | null = null;
  try {
    fd = fs.openSync(tmpPath, 'w', 0o600);
    fs.writeSync(fd, serialized, 0, 'utf-8');
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = null;
    fs.renameSync(tmpPath, targetPath);
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore close error
      }
    }
    if (fs.existsSync(tmpPath)) {
      fs.rmSync(tmpPath, { force: true });
    }
  }
}

export class StudioStorage {
  readonly dataRoot: string;
  readonly dbPath: string;
  readonly backupDir: string;
  readonly lastValidBackupPath: string;
  readonly folders: ReturnType<typeof buildMediaFolders>;
  private lockQueue: Promise<unknown> = Promise.resolve();
  private recoveryStatus: RecoveryStatus = {
    lastLoadedAt: new Date().toISOString(),
    recoveredFromBackup: false,
  };

  constructor(dataRoot = DATA_ROOT) {
    this.dataRoot = path.resolve(dataRoot);
    this.dbPath = path.join(this.dataRoot, 'studio-db.json');
    this.backupDir = path.join(this.dataRoot, 'backups');
    this.lastValidBackupPath = path.join(this.backupDir, 'studio-db.last-valid.json');
    this.folders = buildMediaFolders(this.dataRoot);
  }

  ensureDirectories(): void {
    if (!fs.existsSync(this.dataRoot)) {
      fs.mkdirSync(this.dataRoot, { recursive: true });
    }
    if (!fs.existsSync(this.backupDir)) {
      fs.mkdirSync(this.backupDir, { recursive: true });
    }
    for (const dir of Object.values(this.folders)) {
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
    }
  }

  getRecoveryStatus(): RecoveryStatus {
    return { ...this.recoveryStatus };
  }

  withLock<T>(fn: () => T | Promise<T>): Promise<T> {
    const next = this.lockQueue.then(
      () => fn(),
      () => fn()
    );
    this.lockQueue = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }

  private tryReadValidatedFile(filePath: string): StudioDatabase | null {
    if (!fs.existsSync(filePath)) return null;
    try {
      const raw = fs.readFileSync(filePath, 'utf-8');
      const parsed: unknown = JSON.parse(raw);
      if (!validateStudioDatabase(parsed)) {
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }

  private quarantineCorruptDb(): string | undefined {
    if (!fs.existsSync(this.dbPath)) return undefined;
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const corruptBackup = path.join(
      this.backupDir,
      `studio-db.corrupt.${stamp}.${crypto.randomBytes(3).toString('hex')}.json`
    );
    fs.copyFileSync(this.dbPath, corruptBackup);
    this.recoveryStatus.lastCorruptBackupPath = corruptBackup;
    console.warn(`[APOCAL STORAGE] Database utama rusak/tidak valid. Backup disimpan di: ${corruptBackup}`);
    return corruptBackup;
  }

  loadDb(): StudioDatabase {
    this.ensureDirectories();
    let db: StudioDatabase | null = null;

    if (fs.existsSync(this.dbPath)) {
      db = this.tryReadValidatedFile(this.dbPath);
      if (!db) {
        this.quarantineCorruptDb();
        const recovered = this.tryReadValidatedFile(this.lastValidBackupPath);
        if (recovered) {
          db = recovered;
          this.recoveryStatus.recoveredFromBackup = true;
          atomicWriteJson(this.dbPath, db);
          console.info('[APOCAL STORAGE] Database berhasil dipulihkan dari backup valid terakhir.');
        } else {
          db = createInitialDb();
          atomicWriteJson(this.dbPath, db);
          console.warn('[APOCAL STORAGE] Tidak ada backup valid. Membuat struktur awal baru tanpa menghapus file korup.');
        }
      }
    } else {
      const recovered = this.tryReadValidatedFile(this.lastValidBackupPath);
      if (recovered) {
        db = recovered;
        this.recoveryStatus.recoveredFromBackup = true;
        atomicWriteJson(this.dbPath, db);
      } else {
        db = createInitialDb();
        atomicWriteJson(this.dbPath, db);
        atomicWriteJson(this.lastValidBackupPath, db);
      }
    }

    if (!Array.isArray(db.photoGallery)) {
      db.photoGallery = [];
    }
    if (!Array.isArray(db.creditTransactions)) {
      db.creditTransactions = [];
    }

    const today = todayIsoDate();
    let mutated = false;
    if (db.costGuard.lastResetDate !== today) {
      db.costGuard.dailyFreeCallsUsed = 0;
      db.costGuard.lastResetDate = today;
      mutated = true;
    }
    db.costGuard.geminiKeyConfigured = isGeminiKeyAvailable();
    db.costGuard.providers = getServerProviderAvailability();
    if (mutated) {
      this.saveDb(db);
    }

    this.recoveryStatus.lastLoadedAt = new Date().toISOString();
    return db;
  }

  saveDb(db: StudioDatabase): void {
    this.ensureDirectories();
    db.costGuard.geminiKeyConfigured = isGeminiKeyAvailable();
    db.costGuard.providers = getServerProviderAvailability();
    if (!validateStudioDatabase(db)) {
      throw new Error('Gagal menyimpan database: struktur data tidak memenuhi skema yang valid.');
    }
    atomicWriteJson(this.dbPath, db);
    atomicWriteJson(this.lastValidBackupPath, db);
  }

  async reserveQuotaSlot(
    isPaidCall: boolean,
    meta?: {
      studio?: StudioTarget;
      operation?: string;
      provider?: string;
      model?: string;
      unit?: CreditTransaction['unit'];
    },
    providerKeyConfigured?: boolean
  ): Promise<{
    allowed: boolean;
    reason: string;
    costGuard: CostGuardState;
    transactionId?: string;
  }> {
    return this.withLock(() => {
      const db = this.loadDb();
      const decision = evaluateCostGuard(db.costGuard, isPaidCall, providerKeyConfigured);
      if (!decision.allowed) {
        return {
          allowed: false,
          reason: decision.reason,
          costGuard: db.costGuard,
        };
      }
      db.costGuard.dailyFreeCallsUsed = Math.max(0, db.costGuard.dailyFreeCallsUsed + 1);
      const txId = `tx_${crypto.randomBytes(4).toString('hex')}`;
      const tx: CreditTransaction = {
        id: txId,
        timestamp: new Date().toISOString(),
        studio: meta?.studio ?? 'shared',
        operation: meta?.operation ?? 'Permintaan AI',
        provider: meta?.provider ?? (isPaidCall ? 'Google Gemini API (Berbayar)' : 'Google Gemini API'),
        model: meta?.model ?? 'gemini-4-hydrogen',
        unit: meta?.unit ?? 'request',
        estimatedAmount: 1,
        actualAmount: 0,
        status: 'reserved',
        note: 'Slot kuota direservasi sebelum eksekusi.',
      };
      db.creditTransactions = [tx, ...(db.creditTransactions ?? [])].slice(0, 80);
      this.saveDb(db);
      return {
        allowed: true,
        reason: decision.reason,
        costGuard: db.costGuard,
        transactionId: txId,
      };
    });
  }

  async settleQuotaSlot(transactionId: string | undefined, tokenCount?: number, note?: string): Promise<void> {
    if (!transactionId) return;
    return this.withLock(() => {
      const db = this.loadDb();
      const list = db.creditTransactions ?? [];
      const idx = list.findIndex((t) => t.id === transactionId);
      if (idx >= 0 && list[idx].status === 'reserved') {
        list[idx] = {
          ...list[idx],
          actualAmount: 1,
          status: 'settled',
          tokenCount: typeof tokenCount === 'number' && Number.isFinite(tokenCount) ? tokenCount : undefined,
          note: note || 'Selesai dengan rekonsiliasi penggunaan aktual.',
        };
        db.creditTransactions = list;
        this.saveDb(db);
      }
    });
  }

  async refundQuotaSlot(transactionId: string | undefined, reason?: string): Promise<void> {
    return this.withLock(() => {
      const db = this.loadDb();
      const list = db.creditTransactions ?? [];
      if (transactionId) {
        const idx = list.findIndex((t) => t.id === transactionId);
        if (idx >= 0 && list[idx].status === 'reserved') {
          list[idx] = {
            ...list[idx],
            actualAmount: 0,
            status: 'refunded',
            note: reason || 'Dikembalikan otomatis karena proses gagal sebelum selesai.',
          };
          db.creditTransactions = list;
          db.costGuard.dailyFreeCallsUsed = Math.max(0, db.costGuard.dailyFreeCallsUsed - 1);
          this.saveDb(db);
          return;
        }
      }
      if (db.costGuard.dailyFreeCallsUsed > 0) {
        db.costGuard.dailyFreeCallsUsed = Math.max(0, db.costGuard.dailyFreeCallsUsed - 1);
        this.saveDb(db);
      }
    });
  }

  async releaseQuotaSlot(): Promise<void> {
    return this.refundQuotaSlot(undefined, 'Dilepaskan secara manual.');
  }
}

export const defaultStorage = new StudioStorage(DATA_ROOT);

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

export function loadDb(): StudioDatabase {
  return defaultStorage.loadDb();
}

export function saveDb(db: StudioDatabase): void {
  defaultStorage.saveDb(db);
}

export function reserveQuotaSlot(
  isPaidCall: boolean,
  meta?: Parameters<StudioStorage['reserveQuotaSlot']>[1],
  providerKeyConfigured?: boolean
) {
  return defaultStorage.reserveQuotaSlot(isPaidCall, meta, providerKeyConfigured);
}

export function settleQuotaSlot(transactionId: string | undefined, tokenCount?: number, note?: string) {
  return defaultStorage.settleQuotaSlot(transactionId, tokenCount, note);
}

export function refundQuotaSlot(transactionId: string | undefined, reason?: string) {
  return defaultStorage.refundQuotaSlot(transactionId, reason);
}

export function releaseQuotaSlot() {
  return defaultStorage.releaseQuotaSlot();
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

export function deleteDownloadAsset(id: string): boolean {
  const db = loadDb();
  const target = db.downloads.find((d) => d.id === id);
  if (!target) return false;
  const resolved = resolveAssetOrMediaPath(target.url);
  if (resolved && fs.existsSync(resolved) && resolved.startsWith(DATA_ROOT + path.sep)) {
    fs.rmSync(resolved, { force: true });
  }
  db.downloads = db.downloads.filter((d) => d.id !== id);
  saveDb(db);
  return true;
}

export function addPhotoGalleryItem(item: Omit<PhotoGalleryItem, 'id' | 'createdAt'>): PhotoGalleryItem {
  const db = loadDb();
  const created: PhotoGalleryItem = {
    ...item,
    id: `pic_${crypto.randomBytes(5).toString('hex')}`,
    createdAt: new Date().toISOString(),
  };
  db.photoGallery = [created, ...(db.photoGallery ?? [])].slice(0, 60);
  saveDb(db);
  return created;
}

export function deletePhotoGalleryItem(id: string): boolean {
  const db = loadDb();
  const prev = (db.photoGallery ?? []).length;
  db.photoGallery = (db.photoGallery ?? []).filter((p) => p.id !== id);
  saveDb(db);
  return (db.photoGallery ?? []).length < prev;
}

export function buildCreditLedgerState(db?: StudioDatabase): CreditLedgerState {
  const target = db ?? loadDb();
  const limit = Math.max(1, target.costGuard.dailyFreeCallsLimit);
  const used = Math.max(0, target.costGuard.dailyFreeCallsUsed);
  const remaining = Math.max(0, limit - used);
  return {
    freeQuotaUnit: 'request',
    freeQuotaRemaining: remaining,
    freeQuotaLimit: limit,
    promoCreditsRemaining: 0,
    promoCreditsStatus: 'unverified',
    apocalInternalCredits: remaining * 10,
    localProcessingCostRp: 0,
    resetScheduleLabel: `Reset harian (${target.costGuard.lastResetDate || todayIsoDate()})`,
    transactions: (target.creditTransactions ?? []).slice(0, 40),
  };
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
  defaultStorage.ensureDirectories();
  const existingDb = loadDb();
  for (const folderKey of ['uploads', 'exports', 'audio', 'thumbnails', 'temp'] as MediaFolderKey[]) {
    const dir = MEDIA_FOLDERS[folderKey];
    for (const entry of fs.readdirSync(dir)) {
      fs.rmSync(path.join(dir, entry), { force: true, recursive: true });
    }
  }
  const fresh = createInitialDb();
  // Preserve owner auth credentials so purging media never resets access protection
  if (existingDb.auth) {
    fresh.auth = existingDb.auth;
  }
  saveDb(fresh);
}

export function buildCapabilitiesMatrix(costGuard: CostGuardState): CapabilityMatrixItem[] {
  const avail = costGuard.providers ?? getServerProviderAvailability();
  const keyOk = avail.gemini;
  const textFallbackOk = keyOk || avail.openrouter || avail.cerebras;
  const sttOk = avail.groq || keyOk || (avail.deepgram && costGuard.allowPaidModels);
  const freeImgOk = avail.cloudflare;
  const paidImgOk = costGuard.allowPaidModels && (avail.fal || avail.bfl || keyOk);
  const paidVideoOk = costGuard.allowPaidModels && avail.fal;
  const paidOk = keyOk && costGuard.allowPaidModels;

  return [
    {
      id: 'cap-director',
      name: 'Sutradara Kreatif, Storyboard, Peningkat Prompt & Revisi Cerdas',
      category: 'creative',
      provider: keyOk
        ? 'Gemini 4 Hydrogen (+ Cadangan Gratis OpenRouter/Cerebras)'
        : textFallbackOk
        ? 'OpenRouter / Cerebras Free (Rp 0)'
        : 'Gemini 4 Hydrogen (Gratis)',
      status: textFallbackOk ? 'WORKING' : 'NEEDS_CONFIGURATION',
      note: textFallbackOk
        ? 'Menghasilkan dan merevisi naskah, adegan, kontinuitas, dan saran ide nyata dari deskripsi.'
        : 'Memerlukan GEMINI_API_KEY (atau OPENROUTER_API_KEY / CEREBRAS_API_KEY) aktif di server.',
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
      name: 'Pengenalan Ucapan, Timestamp Subtitle & Diarization',
      category: 'viral',
      provider: avail.groq
        ? 'Groq Whisper v3 Turbo (Rp 0) + Gemini 3.5 Transcribe'
        : 'Gemini 3.5 Transcribe + Web Speech API',
      status: sttOk ? 'WORKING' : 'NEEDS_CONFIGURATION',
      note: avail.groq
        ? 'Groq Whisper Large v3 Turbo aktif (gratis harian 2.000 req) dengan timestamp .SRT presisi.'
        : keyOk
        ? 'Transkrip berkas audio/video via Gemini; tambahkan GROQ_API_KEY untuk timestamp lebih akurat.'
        : 'Dikte mikrofon browser tersedia; tambahkan GROQ_API_KEY atau GEMINI_API_KEY.',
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
      provider: avail.groq
        ? 'Groq Whisper + Gemini 4 Hydrogen + FFmpeg Server'
        : 'Gemini 4 Hydrogen + FFmpeg Server',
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
      id: 'cap-image-free',
      name: 'Generator Gambar AI Gratis Harian (FLUX.1 Schnell)',
      category: 'creative',
      provider: 'Cloudflare Workers AI (Rp 0)',
      status: freeImgOk ? 'WORKING' : 'NEEDS_CONFIGURATION',
      note: freeImgOk
        ? 'Aktif gratis hingga 10.000 neurons/hari (tanpa kartu kredit).'
        : 'Tambahkan CLOUDFLARE_ACCOUNT_ID & CLOUDFLARE_API_TOKEN untuk Text-to-Image Rp 0.',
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
      id: 'cap-image-ai',
      name: 'Foto Studio Pro (FLUX.2 Pro, Kontext, Bria RMBG 2.0, AuraSR, Gemini Image)',
      category: 'creative',
      provider: avail.fal ? 'fal.ai Pro Gateway (Berbayar)' : 'Google Gemini Image / fal.ai (Berbayar)',
      status: paidImgOk ? 'WORKING' : 'NEEDS_CONFIGURATION',
      note: paidImgOk
        ? 'Diaktifkan oleh persetujuan Anda di Cost Guard.'
        : 'Terkunci oleh Cost Guard (Mode Rp 0). Aktifkan izin berbayar + FAL_KEY atau gunakan Cloudflare/Canvas Rp 0.',
    },
    {
      id: 'cap-omni-video',
      name: 'Generator Video AI Generatif (MiniMax Hailuo / Wan)',
      category: 'creative',
      provider: 'fal.ai Video (Berbayar)',
      status: paidVideoOk ? 'WORKING' : 'NEEDS_CONFIGURATION',
      note: paidVideoOk
        ? 'Diaktifkan oleh persetujuan Anda di Cost Guard (tanpa auto-retry).'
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
