import { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookmarkPlus,
  CheckCircle2,
  Download,
  Eye,
  History,
  Paintbrush,
  SlidersHorizontal,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import type {
  AspectRatioOption,
  CostGuardState,
  CreditLedgerState,
  DownloadAsset,
  PhotoGalleryItem,
  PhotoToolMode,
  ProviderSelectionMode,
  ReferenceItem,
} from '../shared/types.ts';
import { apiFetch } from '../lib/apiFetch.ts';
import { CanvasImageStudio, type CanvasImageStudioHandle } from './CanvasImageStudio.tsx';
import { ModelSelectorPanel } from './ModelSelectorPanel.tsx';

interface PhotoStudioViewProps {
  references: ReferenceItem[];
  photoGallery: PhotoGalleryItem[];
  costGuard: CostGuardState;
  creditLedger: CreditLedgerState;
  prompt: string;
  onPromptChange: (val: string) => void;
  onAssetSaved: (asset: DownloadAsset) => void;
  onPhotoGalleryChange: (updater: (prev: PhotoGalleryItem[]) => PhotoGalleryItem[]) => void;
  onRefreshBootstrap: () => void;
  onNavigateTab: (tab: 'photo' | 'video' | 'clips' | 'projects' | 'settings') => void;
}

const PHOTO_MODES: Array<{
  id: PhotoToolMode;
  label: string;
  engine: 'local' | 'ai';
}> = [
  { id: 'edit-image', label: 'Edit Warna & Crop', engine: 'local' },
  { id: 'poster-thumbnail', label: 'Poster & Thumbnail', engine: 'local' },
  { id: 'text-to-image', label: 'Text to Image', engine: 'ai' },
  { id: 'image-to-image', label: 'Image to Image', engine: 'ai' },
  { id: 'variation', label: 'Buat Variasi', engine: 'ai' },
  { id: 'style-transfer', label: 'Transfer Gaya', engine: 'ai' },
  { id: 'remove-bg', label: 'Hapus Latar', engine: 'ai' },
  { id: 'remove-object', label: 'Hapus Objek', engine: 'ai' },
  { id: 'upscale', label: 'Perjelas / Upscale', engine: 'ai' },
  { id: 'restore', label: 'Restorasi Foto', engine: 'ai' },
];

const PHOTO_STARTERS = [
  'Foto produk serum botani di atas batu travertine dengan cahaya matahari pagi hangat',
  'Potret editorial barista di kedai kopi Jakarta bernuansa hangat sinematik',
  'Poster promosi promo kopi pagi dengan tipografi tebal bersih kontras tinggi',
];

export function PhotoStudioView({
  references,
  photoGallery,
  costGuard,
  creditLedger,
  prompt,
  onPromptChange,
  onAssetSaved,
  onPhotoGalleryChange,
  onRefreshBootstrap,
  onNavigateTab,
}: PhotoStudioViewProps) {
  const canvasStudioRef = useRef<CanvasImageStudioHandle | null>(null);
  const [mode, setMode] = useState<PhotoToolMode>('edit-image');
  const [aspectRatio, setAspectRatio] = useState<AspectRatioOption>('9:16');
  const [selectedRefIds, setSelectedRefIds] = useState<string[]>([]);
  const [sourceImageUrl, setSourceImageUrl] = useState<string>('');
  const [parentPhotoId, setParentPhotoId] = useState<string | undefined>(undefined);
  const [resultTitle, setResultTitle] = useState<string>('');
  const [showSettings, setShowSettings] = useState<boolean>(false);

  const [selectionMode, setSelectionMode] = useState<ProviderSelectionMode>('smart');
  const [manualModelId, setManualModelId] = useState<string>('cloudflare-flux-1-schnell');
  const [quotaConfirmed, setQuotaConfirmed] = useState<boolean>(false);

  const [uploadingSource, setUploadingSource] = useState<boolean>(false);
  const [generating, setGenerating] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [infoMsg, setInfoMsg] = useState<string>('');
  const [previewItem, setPreviewItem] = useState<PhotoGalleryItem | null>(null);

  const activeModeSpec = PHOTO_MODES.find((m) => m.id === mode) ?? PHOTO_MODES[0];
  const isLocalMode = activeModeSpec.engine === 'local';

  const toggleRefId = (ref: ReferenceItem) => {
    setSelectedRefIds((prev) => {
      const exists = prev.includes(ref.id);
      const next = exists ? prev.filter((id) => id !== ref.id) : [...prev, ref.id].slice(0, 3);
      return next;
    });
    setSourceImageUrl(ref.imageUrl);
  };

  const handleUploadSource = async (file: File | undefined) => {
    if (!file) return;
    setErrorMsg('');
    setInfoMsg('');
    setUploadingSource(true);
    try {
      const form = new FormData();
      form.append('image', file);
      const res = await apiFetch('/api/creative/upload-scene-image', { method: 'POST', body: form });
      const json = (await res.json()) as { imageUrl?: string; error?: string };
      if (!res.ok || !json.imageUrl) {
        throw new Error(json.error || 'Gagal mengunggah foto.');
      }
      setSourceImageUrl(json.imageUrl);
      setInfoMsg('Foto siap disunting.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengunggah foto.');
    } finally {
      setUploadingSource(false);
    }
  };

  const handlePrimaryAction = async () => {
    setErrorMsg('');
    setInfoMsg('');

    if (isLocalMode) {
      if (!sourceImageUrl && !prompt.trim() && !resultTitle.trim()) {
        setErrorMsg('Pilih foto atau tulis teks/ide terlebih dahulu.');
        return;
      }
      setGenerating(true);
      try {
        await canvasStudioRef.current?.save(false);
      } finally {
        setGenerating(false);
      }
      return;
    }

    if (!prompt.trim()) {
      setErrorMsg('Tuliskan ide atau instruksi foto terlebih dahulu.');
      return;
    }
    if (!quotaConfirmed) {
      setShowSettings(true);
      setErrorMsg('Centang persetujuan kuota AI di Pengaturan sebelum membuat gambar AI.');
      return;
    }

    const smartModelId = (() => {
      if (mode === 'remove-bg') {
        return costGuard.providers?.fal ? 'fal-bria-rmbg' : 'gemini-3.1-flash-lite-image';
      }
      if (mode === 'upscale' || mode === 'restore') {
        return costGuard.providers?.fal ? 'fal-aurasr' : 'gemini-nano-banana-2.1';
      }
      if (
        mode === 'image-to-image' ||
        mode === 'edit-image' ||
        mode === 'variation' ||
        mode === 'style-transfer' ||
        mode === 'remove-object'
      ) {
        return costGuard.providers?.fal ? 'fal-flux-kontext' : 'gemini-3.1-flash-lite-image';
      }
      if (costGuard.providers?.cloudflare) return 'cloudflare-flux-1-schnell';
      if (costGuard.allowPaidModels && costGuard.providers?.fal) return 'fal-flux-2-pro';
      if (costGuard.allowPaidModels && costGuard.geminiKeyConfigured) return 'gemini-3.1-flash-lite-image';
      return 'cloudflare-flux-1-schnell';
    })();

    setGenerating(true);
    try {
      const res = await apiFetch('/api/photo/process', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: prompt.trim(),
          mode,
          aspectRatio,
          modelId: selectionMode === 'manual' ? manualModelId : smartModelId,
          referenceIds: selectedRefIds,
          sourceImageUrl: sourceImageUrl || undefined,
          parentId: parentPhotoId,
          title: resultTitle.trim() || prompt.trim().slice(0, 48),
        }),
      });
      const json = (await res.json()) as {
        photoItem?: PhotoGalleryItem;
        asset?: DownloadAsset;
        error?: string;
      };
      if (!res.ok || !json.photoItem) {
        throw new Error(json.error || 'Gagal memproses foto AI.');
      }
      onPhotoGalleryChange((prev) => [json.photoItem!, ...prev]);
      if (json.asset) onAssetSaved(json.asset);
      setParentPhotoId(undefined);
      setInfoMsg('Gambar berhasil dibuat.');
      onRefreshBootstrap();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Generasi foto gagal.');
    } finally {
      setGenerating(false);
    }
  };

  const handlePromoteToReference = async (item: PhotoGalleryItem) => {
    setErrorMsg('');
    setInfoMsg('');
    try {
      const res = await apiFetch('/api/references/from-asset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: item.title,
          category: 'gaya',
          description: item.prompt,
          imageUrl: item.imageUrl,
        }),
      });
      const json = (await res.json()) as { reference?: ReferenceItem; error?: string };
      if (!res.ok || !json.reference) {
        throw new Error(json.error || 'Gagal menyimpan referensi.');
      }
      setInfoMsg(`"${item.title}" disimpan ke Referensi.`);
      onRefreshBootstrap();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan referensi.');
    }
  };

  const handleDeleteGalleryItem = async (id: string) => {
    const res = await apiFetch(`/api/photo/gallery/${id}`, { method: 'DELETE' });
    if (res.ok) {
      onPhotoGalleryChange((prev) => prev.filter((p) => p.id !== id));
      if (previewItem?.id === id) setPreviewItem(null);
      onRefreshBootstrap();
    }
  };

  const versionChain = useMemo(() => {
    if (!previewItem) return [];
    const rootId = previewItem.parentId || previewItem.id;
    return photoGallery
      .filter((p) => p.id === rootId || p.parentId === rootId)
      .sort((a, b) => a.version - b.version);
  }, [previewItem, photoGallery]);

  const latestPhoto = photoGallery[0] ?? null;

  return (
    <div className="space-y-6">
      {/* Studio Heading */}
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#F3F4F6]">
          Foto Studio
        </h1>
        <p className="text-sm text-[#9CA3AF] mt-1">Apa yang ingin kamu buat hari ini?</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Main Studio Workspace Card */}
        <section className="lg:col-span-6 bg-[#14161B] rounded-2xl p-4 sm:p-5 space-y-4">
          <CanvasImageStudio
            ref={canvasStudioRef}
            references={references}
            initialImageUrl={sourceImageUrl}
            initialHeadline={mode === 'poster-thumbnail' ? prompt || resultTitle : resultTitle}
            initialAspectRatio={aspectRatio}
            onAspectRatioChange={setAspectRatio}
            saveToPhotoGallery={true}
            photoMode={mode}
            photoTitle={resultTitle || prompt.slice(0, 48) || activeModeSpec.label}
            photoPrompt={prompt}
            parentPhotoId={parentPhotoId}
            onAssetSaved={onAssetSaved}
            onPhotoGallerySaved={(item) => {
              onPhotoGalleryChange((prev) => [item, ...prev]);
              setParentPhotoId(undefined);
              setInfoMsg(`"${item.title}" tersimpan ke Hasil Terakhir.`);
            }}
            minimalLayout={true}
            showControlsPanel={showSettings && isLocalMode}
            onSourceImageSelected={(url) => setSourceImageUrl(url)}
          />

          {/* Clean Prompt Input */}
          <div className="border-b border-[#252932] pb-2">
            <textarea
              id="photo-prompt"
              aria-label="Ide atau instruksi foto"
              rows={2}
              value={prompt}
              onChange={(e) => onPromptChange(e.target.value)}
              placeholder="Tulis ide atau instruksi..."
              className="w-full py-1.5 text-sm sm:text-base bg-transparent text-[#F3F4F6] placeholder-[#6B7280] focus:outline-none resize-none"
            />
          </div>

          {/* Collapsible Pengaturan */}
          <div>
            <button
              type="button"
              aria-expanded={showSettings}
              onClick={() => setShowSettings(!showSettings)}
              className="w-full min-h-[44px] flex items-center justify-between text-sm font-medium text-[#D1D5DB] hover:text-white transition-colors"
            >
              <span>Pengaturan</span>
              <SlidersHorizontal className="w-4 h-4 text-[#9CA3AF]" />
            </button>

            {showSettings && (
              <div className="pt-3 mt-2 border-t border-[#252932] space-y-4 text-xs">
                {/* Mode & AI */}
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setMode('edit-image');
                        setErrorMsg('');
                      }}
                      className={`min-h-[42px] px-3 rounded-xl text-xs font-medium transition-colors ${
                        mode === 'edit-image'
                          ? 'bg-[#E55331] text-white'
                          : 'bg-[#1B1E26] text-[#D1D5DB] hover:text-white'
                      }`}
                    >
                      Edit Warna (Rp 0)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMode('poster-thumbnail');
                        setErrorMsg('');
                      }}
                      className={`min-h-[42px] px-3 rounded-xl text-xs font-medium transition-colors ${
                        mode === 'poster-thumbnail'
                          ? 'bg-[#E55331] text-white'
                          : 'bg-[#1B1E26] text-[#D1D5DB] hover:text-white'
                      }`}
                    >
                      Poster (Rp 0)
                    </button>
                  </div>

                  <select
                    aria-label="Mode foto lanjutan"
                    value={mode}
                    onChange={(e) => {
                      setMode(e.target.value as PhotoToolMode);
                      setErrorMsg('');
                    }}
                    className="w-full min-h-[42px] px-3 bg-[#1B1E26] text-[#F3F4F6] rounded-xl text-xs focus:outline-none"
                  >
                    {PHOTO_MODES.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.label} {item.engine === 'local' ? '(Rp 0)' : '(AI)'}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Quick References & Upload */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#9CA3AF]">Referensi &amp; Foto Sumber</span>
                    <div className="flex items-center gap-2">
                      {sourceImageUrl && (
                        <button
                          type="button"
                          onClick={() => {
                            setSourceImageUrl('');
                            setParentPhotoId(undefined);
                          }}
                          className="text-[#9CA3AF] hover:text-rose-300 px-1"
                        >
                          Hapus foto
                        </button>
                      )}
                      <label className="inline-flex items-center gap-1.5 text-[#E55331] font-medium cursor-pointer">
                        <Upload className="w-3.5 h-3.5" />
                        <span>{uploadingSource ? 'Mengunggah...' : 'Unggah'}</span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          className="hidden"
                          onChange={(e) => {
                            handleUploadSource(e.target.files?.[0]);
                            e.target.value = '';
                          }}
                        />
                      </label>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {references.map((ref) => {
                      const selected =
                        selectedRefIds.includes(ref.id) || sourceImageUrl === ref.imageUrl;
                      return (
                        <button
                          key={ref.id}
                          type="button"
                          onClick={() => toggleRefId(ref)}
                          className={`min-h-[40px] inline-flex items-center gap-2 pr-3 pl-1.5 py-1 rounded-xl text-xs transition-colors ${
                            selected
                              ? 'bg-[#E55331]/20 text-[#F3F4F6] ring-1 ring-[#E55331]'
                              : 'bg-[#1B1E26] text-[#9CA3AF] hover:text-white'
                          }`}
                        >
                          <img
                            src={ref.imageUrl}
                            alt={ref.name}
                            className="w-6 h-6 rounded-lg object-cover object-top"
                          />
                          <span>{ref.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Starters & Title */}
                <div className="space-y-2">
                  <input
                    id="photo-result-title"
                    type="text"
                    value={resultTitle}
                    onChange={(e) => setResultTitle(e.target.value)}
                    placeholder="Nama karya (opsional)..."
                    className="w-full min-h-[40px] px-3 bg-[#1B1E26] text-[#F3F4F6] placeholder-[#6B7280] rounded-lg focus:outline-none"
                  />
                  <div className="flex flex-wrap gap-1.5">
                    {PHOTO_STARTERS.map((st, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => onPromptChange(st)}
                        className="px-2.5 min-h-[34px] text-[11px] bg-[#1B1E26] hover:bg-[#232732] text-[#9CA3AF] hover:text-white rounded-lg truncate max-w-full"
                      >
                        {st.slice(0, 36)}…
                      </button>
                    ))}
                  </div>
                </div>

                {!isLocalMode && (
                  <div className="space-y-2">
                    <select
                      aria-label="Rasio gambar AI"
                      value={aspectRatio}
                      onChange={(e) => setAspectRatio(e.target.value as AspectRatioOption)}
                      className="w-full min-h-[40px] px-3 bg-[#1B1E26] text-[#F3F4F6] rounded-lg"
                    >
                      <option value="1:1">1:1 Persegi</option>
                      <option value="9:16">9:16 Vertikal</option>
                      <option value="16:9">16:9 Lanskap</option>
                      <option value="4:3">4:3 Klasik</option>
                    </select>

                    <ModelSelectorPanel
                      studio="photo"
                      task="ai-image-gen"
                      prompt={prompt}
                      costGuard={costGuard}
                      creditLedger={creditLedger}
                      selectionMode={selectionMode}
                      onSelectionModeChange={setSelectionMode}
                      manualModelId={manualModelId}
                      onManualModelIdChange={setManualModelId}
                      quotaConfirmed={quotaConfirmed}
                      onQuotaConfirmedChange={setQuotaConfirmed}
                      onNavigateSettings={() => onNavigateTab('settings')}
                    />
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Primary Single CTA */}
          <button
            type="button"
            disabled={generating}
            onClick={handlePrimaryAction}
            className="w-full min-h-[50px] inline-flex items-center justify-center gap-2 px-5 bg-[#E55331] hover:bg-[#CF4526] active:scale-[0.99] text-white text-sm font-semibold rounded-xl transition-all disabled:opacity-60"
          >
            <span>{generating ? 'Memproses...' : 'Buat Gambar'}</span>
          </button>

          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-500/10 text-xs text-rose-300 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}
          {infoMsg && (
            <div className="p-3 rounded-xl bg-emerald-500/10 text-xs text-emerald-300 flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{infoMsg}</span>
            </div>
          )}
        </section>

        {/* Hasil Terakhir */}
        <section className="lg:col-span-6 space-y-3">
          <h2 className="text-xs font-semibold tracking-wider text-[#9CA3AF] uppercase">
            Hasil Terakhir
          </h2>

          {!latestPhoto ? (
            <div className="bg-[#14161B] rounded-2xl px-5 py-8 text-center text-sm text-[#9CA3AF]">
              Belum ada hasil terbaru
            </div>
          ) : (
            <div className="space-y-4">
              {/* Featured Latest Result */}
              <article className="bg-[#14161B] rounded-2xl overflow-hidden">
                <button
                  type="button"
                  onClick={() => setPreviewItem(latestPhoto)}
                  className="w-full block bg-[#0E1014]"
                  aria-label={`Preview ${latestPhoto.title}`}
                >
                  <img
                    src={latestPhoto.imageUrl}
                    alt={latestPhoto.title}
                    className="w-full max-h-[340px] object-contain"
                  />
                </button>
                <div className="p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-[#F3F4F6] truncate">
                        {latestPhoto.title}
                      </h3>
                      <p className="text-xs text-[#9CA3AF] font-mono mt-0.5">
                        v{latestPhoto.version} · {latestPhoto.aspectRatio}
                      </p>
                    </div>
                    <a
                      href={`${latestPhoto.imageUrl}?download=1`}
                      download
                      className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 bg-[#E55331] hover:bg-[#CF4526] text-white text-xs font-semibold rounded-xl shrink-0"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Unduh</span>
                    </a>
                  </div>

                  <div className="flex flex-wrap gap-2 pt-2 border-t border-[#252932] text-xs">
                    <button
                      type="button"
                      onClick={() => setPreviewItem(latestPhoto)}
                      className="min-h-[38px] inline-flex items-center gap-1 px-2.5 text-[#D1D5DB] hover:text-white rounded-lg bg-[#1B1E26]"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Pratinjau</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSourceImageUrl(latestPhoto.imageUrl);
                        setParentPhotoId(latestPhoto.parentId || latestPhoto.id);
                        setMode('edit-image');
                        setAspectRatio(latestPhoto.aspectRatio);
                        setShowSettings(true);
                        setInfoMsg(`"${latestPhoto.title}" dimuat ke kanvas.`);
                      }}
                      className="min-h-[38px] inline-flex items-center gap-1 px-2.5 text-[#D1D5DB] hover:text-white rounded-lg bg-[#1B1E26]"
                    >
                      <Paintbrush className="w-3.5 h-3.5" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSourceImageUrl(latestPhoto.imageUrl);
                        setParentPhotoId(latestPhoto.parentId || latestPhoto.id);
                        setMode('variation');
                        setResultTitle(`${latestPhoto.title} (Variasi)`);
                        setShowSettings(true);
                        setInfoMsg('Siap membuat variasi baru.');
                      }}
                      className="min-h-[38px] inline-flex items-center gap-1 px-2.5 text-[#D1D5DB] hover:text-white rounded-lg bg-[#1B1E26]"
                    >
                      <Wand2 className="w-3.5 h-3.5" />
                      <span>Variasi</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handlePromoteToReference(latestPhoto)}
                      className="min-h-[38px] inline-flex items-center gap-1 px-2.5 text-[#D1D5DB] hover:text-white rounded-lg bg-[#1B1E26]"
                    >
                      <BookmarkPlus className="w-3.5 h-3.5" />
                      <span>Referensi</span>
                    </button>
                    <button
                      type="button"
                      aria-label={`Hapus ${latestPhoto.title}`}
                      onClick={() => handleDeleteGalleryItem(latestPhoto.id)}
                      className="min-h-[38px] inline-flex items-center gap-1 px-2.5 text-rose-300 hover:bg-rose-500/15 rounded-lg bg-[#1B1E26] ml-auto"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </article>

              {/* Previous Gallery Thumbnails */}
              {photoGallery.length > 1 && (
                <div className="space-y-2">
                  <p className="text-xs text-[#9CA3AF]">Sebelumnya ({photoGallery.length - 1})</p>
                  <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
                    {photoGallery.slice(1).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setPreviewItem(item)}
                        className="group relative rounded-xl overflow-hidden bg-[#14161B] aspect-square text-left"
                        aria-label={`Preview ${item.title}`}
                      >
                        <img
                          src={item.imageUrl}
                          alt={item.title}
                          className="w-full h-full object-cover"
                        />
                        <span className="absolute inset-x-0 bottom-0 p-1.5 bg-gradient-to-t from-black/80 to-transparent text-[10px] text-white truncate">
                          {item.title}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {/* Preview & Version History Modal */}
      {previewItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Preview ${previewItem.title}`}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-[#14161B] rounded-2xl max-w-xl w-full max-h-[90vh] overflow-y-auto text-[#F3F4F6]">
            <div className="px-4 py-3 border-b border-[#252932] flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold">{previewItem.title}</h3>
                <p className="text-[11px] text-[#9CA3AF] font-mono">
                  v{previewItem.version} · {previewItem.aspectRatio}
                </p>
              </div>
              <button
                type="button"
                aria-label="Tutup preview foto"
                onClick={() => setPreviewItem(null)}
                className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-[#9CA3AF] hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-4">
              <img
                src={previewItem.imageUrl}
                alt={previewItem.title}
                className="w-full max-h-[380px] object-contain rounded-xl bg-[#0C0D10]"
              />
              {previewItem.prompt && (
                <p className="text-xs text-[#9CA3AF]">{previewItem.prompt}</p>
              )}

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSourceImageUrl(previewItem.imageUrl);
                    setParentPhotoId(previewItem.parentId || previewItem.id);
                    setMode('edit-image');
                    setAspectRatio(previewItem.aspectRatio);
                    setPreviewItem(null);
                  }}
                  className="min-h-[40px] px-3.5 bg-[#1B1E26] text-xs font-medium rounded-xl"
                >
                  Edit di Kanvas
                </button>
                <a
                  href={`${previewItem.imageUrl}?download=1`}
                  download
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 bg-[#E55331] text-white text-xs font-semibold rounded-xl"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Unduh</span>
                </a>
                <button
                  type="button"
                  onClick={() => handleDeleteGalleryItem(previewItem.id)}
                  className="min-h-[40px] px-3.5 text-rose-300 bg-rose-500/10 text-xs font-medium rounded-xl ml-auto"
                >
                  Hapus
                </button>
              </div>

              {versionChain.length > 1 && (
                <div className="space-y-2 pt-2 border-t border-[#252932]">
                  <p className="text-xs font-medium text-[#9CA3AF] flex items-center gap-1.5">
                    <History className="w-3.5 h-3.5 text-[#E55331]" />
                    <span>Riwayat Versi ({versionChain.length})</span>
                  </p>
                  <div className="flex gap-2 overflow-x-auto pb-1">
                    {versionChain.map((ver) => (
                      <button
                        key={ver.id}
                        type="button"
                        onClick={() => setPreviewItem(ver)}
                        className={`shrink-0 p-1 rounded-xl text-left w-20 ${
                          ver.id === previewItem.id ? 'ring-2 ring-[#E55331]' : 'opacity-75 hover:opacity-100'
                        }`}
                      >
                        <img
                          src={ver.imageUrl}
                          alt={`v${ver.version}`}
                          className="w-full h-14 object-cover rounded-lg"
                        />
                        <span className="block text-[10px] font-mono mt-1">v{ver.version}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
