import { useMemo, useState } from 'react';
import {
  AlertCircle,
  BookmarkPlus,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  Eye,
  History,
  Image as ImageIcon,
  Layers,
  Paintbrush,
  SlidersHorizontal,
  Sparkles,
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
import { CanvasImageStudio } from './CanvasImageStudio.tsx';
import { ModelSelectorPanel } from './ModelSelectorPanel.tsx';
import { ModelStatusBadge } from './StatusTag.tsx';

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
  hint: string;
}> = [
  {
    id: 'edit-image',
    label: 'Edit Warna & Crop',
    engine: 'local',
    hint: 'Ubah pencahayaan, kontras, warna, dan rasio langsung di browser (Rp 0).',
  },
  {
    id: 'poster-thumbnail',
    label: 'Poster & Thumbnail',
    engine: 'local',
    hint: 'Susun desain poster, tipografi judul, dan vinyet secara lokal tanpa kuota AI.',
  },
  {
    id: 'text-to-image',
    label: 'Text to Image',
    engine: 'ai',
    hint: 'Buat foto baru dari deskripsi teks (Memerlukan izin model berbayar Gemini Image).',
  },
  {
    id: 'image-to-image',
    label: 'Image to Image',
    engine: 'ai',
    hint: 'Ubah gambar acuan menjadi komposisi baru sesuai arahan prompt (Gemini Image).',
  },
  {
    id: 'variation',
    label: 'Buat Variasi',
    engine: 'ai',
    hint: 'Hasilkan variasi pencahayaan dan sudut pandang dari foto acuan (Gemini Image).',
  },
  {
    id: 'style-transfer',
    label: 'Transfer Gaya',
    engine: 'ai',
    hint: 'Terapkan gaya visual baru pada subjek foto referensi (Gemini Image).',
  },
  {
    id: 'remove-bg',
    label: 'Hapus Latar (AI)',
    engine: 'ai',
    hint: 'Bersihkan latar belakang via instruksi editing Gemini Image (berbayar).',
  },
  {
    id: 'remove-object',
    label: 'Hapus Objek (AI)',
    engine: 'ai',
    hint: 'Hilangkan objek pengganggu menggunakan editing berbasis prompt Gemini Image.',
  },
  {
    id: 'upscale',
    label: 'Perjelas / Upscale',
    engine: 'ai',
    hint: 'Tingkatkan detail gambar menggunakan Gemini Nano Banana 2.1 / Flash Image.',
  },
  {
    id: 'restore',
    label: 'Restorasi Foto',
    engine: 'ai',
    hint: 'Perbaiki ketajaman & keseimbangan cahaya foto lama via Gemini Image.',
  },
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
  const [mode, setMode] = useState<PhotoToolMode>('edit-image');
  const [aspectRatio, setAspectRatio] = useState<AspectRatioOption>('9:16');
  const [selectedRefIds, setSelectedRefIds] = useState<string[]>([]);
  const [sourceImageUrl, setSourceImageUrl] = useState<string>(references[0]?.imageUrl || '');
  const [parentPhotoId, setParentPhotoId] = useState<string | undefined>(undefined);
  const [resultTitle, setResultTitle] = useState<string>('');
  const [showAdvanced, setShowAdvanced] = useState<boolean>(false);

  const [selectionMode, setSelectionMode] = useState<ProviderSelectionMode>('smart');
  const [manualModelId, setManualModelId] = useState<string>('gemini-3.1-flash-lite-image');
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
      if (!exists && !sourceImageUrl) {
        setSourceImageUrl(ref.imageUrl);
      }
      return next;
    });
    if (isLocalMode) {
      setSourceImageUrl(ref.imageUrl);
    }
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
        throw new Error(json.error || 'Gagal mengunggah foto sumber.');
      }
      setSourceImageUrl(json.imageUrl);
      setInfoMsg('Foto sumber diunggah dan siap disunting atau dijadikan acuan.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengunggah foto.');
    } finally {
      setUploadingSource(false);
    }
  };

  const handleGenerateAiPhoto = async () => {
    if (!prompt.trim()) {
      setErrorMsg('Tuliskan deskripsi foto atau instruksi editing terlebih dahulu.');
      return;
    }
    if (!quotaConfirmed) {
      setErrorMsg('Centang persetujuan estimasi kuota sebelum menjalankan generasi AI.');
      return;
    }
    setErrorMsg('');
    setInfoMsg('');
    setGenerating(true);
    try {
      const res = await apiFetch('/api/photo/process', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: prompt.trim(),
          mode,
          aspectRatio,
          modelId:
            selectionMode === 'manual'
              ? manualModelId
              : mode === 'upscale' || mode === 'restore'
              ? 'gemini-nano-banana-2.1'
              : 'gemini-3.1-flash-lite-image',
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
        blockedByCostGuard?: boolean;
      };
      if (!res.ok || !json.photoItem) {
        throw new Error(json.error || 'Gagal memproses foto AI.');
      }
      onPhotoGalleryChange((prev) => [json.photoItem!, ...prev]);
      if (json.asset) onAssetSaved(json.asset);
      setParentPhotoId(undefined);
      setInfoMsg('Foto AI berhasil dibuat dan masuk ke Galeri Hasil Foto & Pusat Unduhan.');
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
        throw new Error(json.error || 'Gagal menyimpan sebagai referensi.');
      }
      setInfoMsg(`"${item.title}" ditambahkan ke Pustaka Referensi & siap dipakai di Foto maupun Video Studio.`);
      onRefreshBootstrap();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menjadikan referensi.');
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

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Panel: Google Flow Creation Flow */}
        <section className="lg:col-span-5 bg-white border border-[#E5E5E0] rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h1 className="text-lg font-semibold text-[#141413]">Foto Studio</h1>
              <p className="text-xs text-[#5C5C57] mt-0.5">
                Alur kerja gambar terpisah: edit lokal gratis di kanvas atau generasi AI dengan kontrol penuh Free Guard.
              </p>
            </div>
            <ModelStatusBadge status={isLocalMode ? 'ACTIVE' : costGuard.allowPaidModels ? 'ACTIVE' : 'NEEDS_SETUP'} />
          </div>

          {/* Tool Mode Chips */}
          <div className="space-y-1.5">
            <span className="text-xs font-semibold text-[#141413] block">1. Pilih Mode Kerja</span>
            <div className="flex flex-wrap gap-1.5">
              {PHOTO_MODES.map((item) => {
                const active = mode === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setMode(item.id);
                      setErrorMsg('');
                    }}
                    className={`px-2.5 min-h-[36px] text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#141413] text-white border-[#141413]'
                        : 'bg-[#F7F7F5] text-[#5C5C57] border-[#E5E5E0] hover:text-[#141413]'
                    }`}
                  >
                    {item.label}
                    {item.engine === 'local' ? ' (Rp 0)' : ''}
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-[#5C5C57]">{activeModeSpec.hint}</p>
          </div>

          {/* 2. Prompt Area */}
          <div className="space-y-2 pt-2 border-t border-[#ECECE7]">
            <label htmlFor="photo-prompt" className="block text-xs font-semibold text-[#141413]">
              2. Prompt / Arahan Visual
            </label>
            <textarea
              id="photo-prompt"
              rows={3}
              value={prompt}
              onChange={(e) => onPromptChange(e.target.value)}
              placeholder={
                isLocalMode
                  ? 'Judul atau catatan suntingan foto kanvas...'
                  : 'Deskripsikan foto atau perubahan gambar yang diinginkan secara detail...'
              }
              className="w-full p-3 text-sm bg-[#F7F7F5] border border-[#D8D8D2] rounded-xl focus:outline-none focus:border-[#D94826] resize-none"
            />
            <div className="flex flex-wrap gap-1.5">
              {PHOTO_STARTERS.map((st, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => onPromptChange(st)}
                  className="px-2.5 min-h-[32px] text-[11px] font-medium bg-[#F7F7F5] hover:bg-[#ECECE7] text-[#5C5C57] hover:text-[#141413] rounded-lg truncate max-w-full"
                >
                  {st.slice(0, 42)}…
                </button>
              ))}
            </div>
          </div>

          {/* 3. Inline References & Source Photo Upload */}
          <div className="space-y-2 pt-2 border-t border-[#ECECE7]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#141413]">3. Foto Sumber & Referensi Inline</span>
              <label className="inline-flex items-center gap-1.5 px-2.5 min-h-[34px] text-[11px] font-semibold bg-[#F7F7F5] border border-[#D8D8D2] rounded-lg cursor-pointer hover:bg-[#ECECE7]">
                <Upload className="w-3.5 h-3.5" />
                <span>{uploadingSource ? 'Mengunggah...' : 'Unggah Foto'}</span>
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

            {sourceImageUrl && (
              <div className="flex items-center gap-2.5 p-2 rounded-xl bg-[#F7F7F5] border border-[#E5E5E0]">
                <img
                  src={sourceImageUrl}
                  alt="Foto acuan aktif"
                  className="w-11 h-11 rounded-lg object-cover bg-white shrink-0"
                />
                <div className="min-w-0 flex-1 text-[11px]">
                  <p className="font-semibold text-[#141413] truncate">Foto Sumber Aktif</p>
                  <p className="text-[#5C5C57] truncate">
                    {parentPhotoId ? 'Mode revisi / variasi versi baru' : 'Siap dipakai di editor & AI'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSourceImageUrl('');
                    setParentPhotoId(undefined);
                  }}
                  aria-label="Hapus foto sumber aktif"
                  className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg text-[#5C5C57] hover:text-rose-700"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              {references.map((ref) => {
                const selected = selectedRefIds.includes(ref.id) || sourceImageUrl === ref.imageUrl;
                return (
                  <button
                    key={ref.id}
                    type="button"
                    onClick={() => toggleRefId(ref)}
                    className={`shrink-0 min-h-[42px] inline-flex items-center gap-2 pr-3 pl-1.5 py-1 rounded-xl border text-xs font-medium transition-colors whitespace-nowrap ${
                      selected
                        ? 'border-[#D94826] bg-[#D94826]/10 text-[#141413]'
                        : 'border-[#E5E5E0] bg-white text-[#5C5C57] hover:text-[#141413]'
                    }`}
                  >
                    <img
                      src={ref.imageUrl}
                      alt={ref.name}
                      className="w-7 h-7 rounded-lg object-cover object-top bg-[#EFECE6]"
                    />
                    <span>{ref.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 4. Collapsible Settings */}
          <div>
            <button
              type="button"
              aria-expanded={showAdvanced}
              onClick={() => setShowAdvanced(!showAdvanced)}
              className="w-full flex items-center justify-between min-h-[42px] px-3 rounded-xl bg-[#F7F7F5] text-xs font-medium text-[#5C5C57] hover:text-[#141413]"
            >
              <span className="inline-flex items-center gap-2">
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Pengaturan Rasio & Nama Hasil</span>
              </span>
              {showAdvanced ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>

            {showAdvanced && (
              <div className="mt-2.5 p-3 rounded-xl bg-[#F7F7F5] border border-[#E5E5E0] space-y-2.5 text-xs">
                <div>
                  <label htmlFor="photo-aspect" className="block text-[#5C5C57] mb-1">
                    Rasio Gambar
                  </label>
                  <select
                    id="photo-aspect"
                    value={aspectRatio}
                    onChange={(e) => setAspectRatio(e.target.value as AspectRatioOption)}
                    className="w-full min-h-[38px] px-2.5 bg-white border border-[#D8D8D2] rounded-lg"
                  >
                    <option value="1:1">1:1 Persegi (Feed / Produk)</option>
                    <option value="9:16">9:16 Vertikal (Story / Poster HP)</option>
                    <option value="16:9">16:9 Lanskap (YouTube Thumbnail)</option>
                    <option value="4:3">4:3 Klasik</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="photo-result-title" className="block text-[#5C5C57] mb-1">
                    Nama Hasil di Galeri (Opsional)
                  </label>
                  <input
                    id="photo-result-title"
                    type="text"
                    value={resultTitle}
                    onChange={(e) => setResultTitle(e.target.value)}
                    placeholder="Contoh: Poster Kopi Pagi v1"
                    className="w-full min-h-[38px] px-2.5 bg-white border border-[#D8D8D2] rounded-lg"
                  />
                </div>
              </div>
            )}
          </div>

          {/* 5. AI Selection + Pre-Execution Credit Estimate */}
          <ModelSelectorPanel
            studio="photo"
            task={isLocalMode ? 'image-edit-local' : 'ai-image-gen'}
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

          {/* 6. Primary Generate Button for AI Mode */}
          {!isLocalMode && (
            <div className="space-y-2">
              <button
                type="button"
                disabled={generating}
                onClick={handleGenerateAiPhoto}
                className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-5 bg-[#D94826] hover:bg-[#BF3B1C] text-white text-sm font-semibold rounded-xl transition-colors disabled:opacity-60"
              >
                <Sparkles className="w-4 h-4" />
                <span>{generating ? 'Memproses Foto AI...' : `Generate (${activeModeSpec.label})`}</span>
              </button>
              {!costGuard.allowPaidModels && (
                <p className="text-[11px] text-[#5C5C57] leading-relaxed">
                  Mode Rp 0 aktif: tombol di atas dijaga Free Guard. Gunakan mode{' '}
                  <strong className="text-[#141413]">Edit Warna & Crop</strong> atau{' '}
                  <strong className="text-[#141413]">Poster & Thumbnail</strong> secara gratis di sebelah kanan, atau aktifkan izin di{' '}
                  <button
                    type="button"
                    onClick={() => onNavigateTab('settings')}
                    className="text-[#D94826] font-semibold underline"
                  >
                    Pengaturan
                  </button>
                  .
                </p>
              )}
            </div>
          )}

          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}
          {infoMsg && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{infoMsg}</span>
            </div>
          )}
        </section>

        {/* Right Panel: Local Canvas Workspace + Photo Gallery & Version History */}
        <section className="lg:col-span-7 space-y-6">
          <div className="bg-white border border-[#E5E5E0] rounded-2xl p-4 sm:p-5">
            <CanvasImageStudio
              references={references}
              initialImageUrl={sourceImageUrl}
              initialHeadline={prompt || resultTitle}
              initialAspectRatio={aspectRatio}
              saveToPhotoGallery={true}
              photoMode={mode}
              photoTitle={resultTitle || prompt.slice(0, 48) || activeModeSpec.label}
              photoPrompt={prompt}
              parentPhotoId={parentPhotoId}
              onAssetSaved={onAssetSaved}
              onPhotoGallerySaved={(item) => {
                onPhotoGalleryChange((prev) => [item, ...prev]);
                setParentPhotoId(undefined);
                setInfoMsg(`"${item.title}" tersimpan ke Galeri Hasil Foto.`);
              }}
            />
          </div>

          {/* Results Gallery & Version History */}
          <div className="bg-white border border-[#E5E5E0] rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E5E5E0]">
              <div>
                <h2 className="text-base font-semibold text-[#141413] flex items-center gap-2">
                  <Layers className="w-4 h-4 text-[#D94826]" />
                  <span>Galeri Hasil Foto ({photoGallery.length})</span>
                </h2>
                <p className="text-xs text-[#5C5C57]">
                  Semua hasil edit kanvas & generasi AI tersimpan dengan riwayat versi.
                </p>
              </div>
            </div>

            {photoGallery.length === 0 ? (
              <div className="p-6 rounded-xl bg-[#F7F7F5] text-center space-y-1.5">
                <ImageIcon className="w-7 h-7 mx-auto text-[#5C5C57]" />
                <p className="text-xs font-semibold text-[#141413]">Galeri Foto Masih Kosong</p>
                <p className="text-xs text-[#5C5C57]">
                  Tekan <strong>Simpan</strong> pada Editor Kanvas di atas untuk menyimpan karya foto pertama Anda ke galeri & riwayat versi.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {photoGallery.map((item) => (
                  <article
                    key={item.id}
                    className="border border-[#E5E5E0] rounded-xl overflow-hidden bg-white flex flex-col"
                  >
                    <button
                      type="button"
                      onClick={() => setPreviewItem(item)}
                      className="w-full block text-left relative bg-[#EFECE6]"
                      aria-label={`Preview ${item.title}`}
                    >
                      <img
                        src={item.imageUrl}
                        alt={item.title}
                        className="w-full h-44 object-cover"
                      />
                    </button>
                    <div className="p-3.5 space-y-2.5 flex-1 flex flex-col justify-between">
                      <div>
                        <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-[#5C5C57]">
                          <span>
                            v{item.version} · {item.aspectRatio}
                          </span>
                          <span>{item.isLocalProcessing ? 'Lokal Rp 0' : item.modelUsed}</span>
                        </div>
                        <h3 className="text-sm font-semibold text-[#141413] truncate mt-0.5">{item.title}</h3>
                        <p className="text-xs text-[#5C5C57] line-clamp-2 mt-0.5">{item.prompt}</p>
                      </div>

                      <div className="grid grid-cols-2 gap-1.5 pt-2 border-t border-[#ECECE7] text-[11px]">
                        <button
                          type="button"
                          onClick={() => setPreviewItem(item)}
                          className="min-h-[36px] inline-flex items-center justify-center gap-1 px-2 bg-[#F7F7F5] hover:bg-[#ECECE7] rounded-lg font-medium text-[#141413]"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Preview</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSourceImageUrl(item.imageUrl);
                            setParentPhotoId(item.parentId || item.id);
                            setMode('edit-image');
                            setAspectRatio(item.aspectRatio);
                            setInfoMsg(`"${item.title}" dimuat ke Editor Kanvas untuk revisi versi berikutnya.`);
                          }}
                          className="min-h-[36px] inline-flex items-center justify-center gap-1 px-2 bg-[#F7F7F5] hover:bg-[#ECECE7] rounded-lg font-medium text-[#141413]"
                        >
                          <Paintbrush className="w-3.5 h-3.5" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSourceImageUrl(item.imageUrl);
                            setParentPhotoId(item.parentId || item.id);
                            setMode('variation');
                            setResultTitle(`${item.title} (Variasi)`);
                            setInfoMsg('Foto dimuat ke mode Buat Variasi. Lengkapi prompt lalu Generate.');
                          }}
                          className="min-h-[36px] inline-flex items-center justify-center gap-1 px-2 bg-[#F7F7F5] hover:bg-[#ECECE7] rounded-lg font-medium text-[#141413]"
                        >
                          <Wand2 className="w-3.5 h-3.5" />
                          <span>Buat Variasi</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handlePromoteToReference(item)}
                          className="min-h-[36px] inline-flex items-center justify-center gap-1 px-2 bg-[#F7F7F5] hover:bg-[#ECECE7] rounded-lg font-medium text-[#141413]"
                        >
                          <BookmarkPlus className="w-3.5 h-3.5" />
                          <span>Jadikan Ref</span>
                        </button>
                        <a
                          href={`${item.imageUrl}?download=1`}
                          download
                          className="min-h-[36px] inline-flex items-center justify-center gap-1 px-2 bg-[#141413] text-white rounded-lg font-medium hover:bg-[#2C2C29]"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Unduh</span>
                        </a>
                        <button
                          type="button"
                          onClick={() => handleDeleteGalleryItem(item.id)}
                          className="min-h-[36px] inline-flex items-center justify-center gap-1 px-2 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-lg font-medium"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Hapus</span>
                        </button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Preview & Version History Modal */}
      {previewItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Preview ${previewItem.title}`}
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto border border-[#E5E5E0] shadow-xl">
            <div className="px-4 py-3 border-b border-[#E5E5E0] flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-[#141413]">{previewItem.title}</h3>
                <p className="text-[11px] text-[#5C5C57] font-mono">
                  v{previewItem.version} · {previewItem.mode} · {previewItem.aspectRatio} · {previewItem.providerName}
                </p>
              </div>
              <button
                type="button"
                aria-label="Tutup preview foto"
                onClick={() => setPreviewItem(null)}
                className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg hover:bg-[#F7F7F5]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-4">
              <img
                src={previewItem.imageUrl}
                alt={previewItem.title}
                className="w-full max-h-[380px] object-contain rounded-xl bg-[#F7F7F5]"
              />
              <p className="text-xs text-[#141413] bg-[#F7F7F5] p-3 rounded-xl">
                <strong className="block mb-0.5">Prompt / Catatan:</strong>
                {previewItem.prompt}
              </p>

              {versionChain.length > 1 && (
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-[#141413] flex items-center gap-1.5">
                    <History className="w-3.5 h-3.5 text-[#D94826]" />
                    <span>Riwayat Versi ({versionChain.length})</span>
                  </p>
                  <div className="flex gap-2 overflow-x-auto pb-1">
                    {versionChain.map((ver) => (
                      <button
                        key={ver.id}
                        type="button"
                        onClick={() => setPreviewItem(ver)}
                        className={`shrink-0 p-1.5 rounded-xl border text-left w-24 ${
                          ver.id === previewItem.id ? 'border-[#D94826] bg-[#D94826]/5' : 'border-[#E5E5E0]'
                        }`}
                      >
                        <img
                          src={ver.imageUrl}
                          alt={`v${ver.version}`}
                          className="w-full h-16 object-cover rounded-lg"
                        />
                        <span className="block text-[10px] font-mono font-semibold mt-1">v{ver.version}</span>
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
