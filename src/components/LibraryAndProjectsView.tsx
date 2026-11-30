import { useState } from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  FolderOpen,
  Layers,
  Plus,
  Search,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import type {
  CreativeProject,
  DownloadAsset,
  JobItem,
  ReferenceCategory,
  ReferenceItem,
  StoryboardScene,
} from '../shared/types.ts';
import { matchReferencesForPrompt } from '../shared/studioLogic.ts';
import { StatusTag } from './StatusTag.tsx';

interface LibraryAndProjectsViewProps {
  references: ReferenceItem[];
  projects: CreativeProject[];
  jobs: JobItem[];
  downloads: DownloadAsset[];
  activeScenes?: StoryboardScene[];
  onUseReferenceInStudio: (ref: ReferenceItem, sceneIndex?: number) => void;
  onLoadProject: (project: CreativeProject) => void;
  onRefreshBootstrap: () => void;
}

export function LibraryAndProjectsView({
  references,
  projects,
  jobs,
  downloads,
  activeScenes = [],
  onUseReferenceInStudio,
  onLoadProject,
  onRefreshBootstrap,
}: LibraryAndProjectsViewProps) {
  const [name, setName] = useState('');
  const [category, setCategory] = useState<ReferenceCategory>('karakter');
  const [description, setDescription] = useState('');
  const [consistencyNotes, setConsistencyNotes] = useState('');
  const [tags, setTags] = useState('');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [savingRef, setSavingRef] = useState(false);
  const [refError, setRefError] = useState('');

  const [categoryFilter, setCategoryFilter] = useState<'all' | ReferenceCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [previewRef, setPreviewRef] = useState<ReferenceItem | null>(null);
  const [targetSceneIndex, setTargetSceneIndex] = useState<number>(0);

  const filteredRefs = references.filter((ref) => {
    const matchesCat = categoryFilter === 'all' || ref.category === categoryFilter;
    if (!matchesCat) return false;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return `${ref.name} ${ref.category} ${ref.description} ${ref.consistencyNotes} ${ref.tags.join(' ')}`
      .toLowerCase()
      .includes(q);
  });
  const promptMatches = searchQuery.trim() ? matchReferencesForPrompt(searchQuery, references) : [];

  const handleAddReference = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !imageFile) {
      setRefError('Isi nama referensi dan pilih gambar.');
      return;
    }
    setRefError('');
    setSavingRef(true);
    try {
      const form = new FormData();
      form.append('name', name.trim());
      form.append('category', category);
      form.append('description', description.trim());
      form.append('consistencyNotes', consistencyNotes.trim());
      form.append('tags', tags.trim());
      form.append('image', imageFile);

      const res = await fetch('/api/references', { method: 'POST', body: form });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(json.error || 'Gagal menyimpan referensi.');
      }
      setName('');
      setDescription('');
      setConsistencyNotes('');
      setTags('');
      setImageFile(null);
      onRefreshBootstrap();
    } catch (err) {
      setRefError(err instanceof Error ? err.message : 'Gagal menambah referensi.');
    } finally {
      setSavingRef(false);
    }
  };

  const handleDeleteReference = async (id: string) => {
    await fetch(`/api/references/${id}`, { method: 'DELETE' });
    if (previewRef?.id === id) setPreviewRef(null);
    onRefreshBootstrap();
  };

  const handleDeleteProject = async (id: string) => {
    await fetch(`/api/projects/${id}`, { method: 'DELETE' });
    onRefreshBootstrap();
  };

  const handleCancelJob = async (id: string) => {
    await fetch(`/api/jobs/${id}/cancel`, { method: 'POST' });
    onRefreshBootstrap();
  };

  return (
    <div className="space-y-6">
      {/* Section 1: Reference Image Library & Character Consistency */}
      <section className="bg-white border border-[#E5E5E0] rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E5E5E0]">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-semibold text-[#141413]">Pustaka Gambar Referensi & Konsistensi</h2>
              <StatusTag status="WORKING" />
            </div>
            <p className="text-xs text-[#5C5C57] mt-0.5">
              Simpan foto karakter, produk, atau lokasi. Pada mode gratis, foto referensi dipilih dan dipakai ulang di adegan storyboard bersama catatan konsistensi (bukan sintesis pose generatif baru).
            </p>
          </div>
        </div>

        {/* Category Filter + Search Bar */}
        <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center justify-between bg-[#F7F7F5] p-3 rounded-xl">
          <div className="flex flex-wrap items-center gap-1.5">
            {([
              { id: 'all', label: 'Semua' },
              { id: 'karakter', label: 'Karakter' },
              { id: 'produk', label: 'Produk' },
              { id: 'lokasi', label: 'Lokasi' },
              { id: 'gaya', label: 'Gaya' },
            ] as const).map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategoryFilter(cat.id)}
                className={`px-3 min-h-[36px] rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  categoryFilter === cat.id
                    ? 'bg-[#141413] text-white'
                    : 'bg-white text-[#5C5C57] hover:text-[#141413] border border-[#E5E5E0]'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          <div className="relative flex-1 sm:max-w-xs">
            <Search className="w-4 h-4 text-[#5C5C57] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama, tag, atau uji prompt..."
              className="w-full min-h-[38px] pl-9 pr-3 text-xs bg-white border border-[#D8D8D2] rounded-lg"
            />
          </div>
        </div>

        {searchQuery.trim() && (
          <p className="text-xs text-[#5C5C57]">
            Pencocokan prompt otomatis:{' '}
            <strong className="text-[#141413]">
              {promptMatches.length > 0 ? promptMatches.map((m) => m.name).join(', ') : 'Tidak ada kecocokan langsung'}
            </strong>
          </p>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Reference Cards */}
          <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {filteredRefs.length === 0 ? (
              <div className="sm:col-span-2 p-6 rounded-xl bg-[#F7F7F5] text-center text-xs text-[#5C5C57]">
                Tidak ada referensi yang sesuai dengan filter atau pencarian ini.
              </div>
            ) : (
              filteredRefs.map((ref) => (
                <div
                  key={ref.id}
                  className="border border-[#E5E5E0] rounded-xl overflow-hidden bg-white flex flex-col"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewRef(ref);
                      setTargetSceneIndex(0);
                    }}
                    className="w-full block text-left focus:outline-none"
                    aria-label={`Pratinjau referensi ${ref.name}`}
                  >
                    <img
                      src={ref.imageUrl}
                      alt={ref.name}
                      referrerPolicy="no-referrer"
                      className="w-full h-44 object-cover object-top bg-[#EFECE6]"
                    />
                  </button>
                  <div className="p-3.5 space-y-2 flex-1 flex flex-col justify-between">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-[#D94826] capitalize">{ref.category}</span>
                        <button
                          type="button"
                          aria-label={`Hapus referensi ${ref.name}`}
                          onClick={() => handleDeleteReference(ref.id)}
                          className="p-1.5 text-[#5C5C57] hover:text-rose-700 rounded-lg min-h-[36px] min-w-[36px] flex items-center justify-center"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                      <h3 className="text-sm font-semibold text-[#141413]">{ref.name}</h3>
                      <p className="text-xs text-[#5C5C57] mt-0.5 line-clamp-2">{ref.description}</p>
                    </div>
                    <div className="pt-2 border-t border-[#ECECE7] space-y-2">
                      <p className="text-[11px] text-[#5C5C57]">
                        Konsistensi: {ref.consistencyNotes}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setPreviewRef(ref);
                          setTargetSceneIndex(0);
                        }}
                        className="w-full min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 text-xs font-semibold bg-[#F7F7F5] hover:bg-[#ECECE7] text-[#141413] rounded-lg"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Pratinjau & Gunakan</span>
                      </button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Add New Reference Form */}
          <form
            onSubmit={handleAddReference}
            className="lg:col-span-4 p-4 rounded-xl bg-[#F7F7F5] border border-[#E5E5E0] space-y-3"
          >
            <h3 className="text-sm font-semibold text-[#141413] flex items-center gap-1.5">
              <Plus className="w-4 h-4" />
              <span>Tambah Referensi Baru</span>
            </h3>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Nama karakter / produk"
              className="w-full min-h-[42px] px-3 text-xs bg-white border border-[#D8D8D2] rounded-lg"
            />
            <select
              aria-label="Kategori referensi"
              value={category}
              onChange={(e) => setCategory(e.target.value as ReferenceCategory)}
              className="w-full min-h-[42px] px-3 text-xs bg-white border border-[#D8D8D2] rounded-lg"
            >
              <option value="karakter">Karakter</option>
              <option value="produk">Produk</option>
              <option value="lokasi">Lokasi</option>
              <option value="gaya">Gaya Visual</option>
            </select>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Deskripsi singkat tampilan"
              className="w-full min-h-[42px] px-3 text-xs bg-white border border-[#D8D8D2] rounded-lg"
            />
            <input
              type="text"
              value={consistencyNotes}
              onChange={(e) => setConsistencyNotes(e.target.value)}
              placeholder="Catatan konsistensi (warna baju, gaya)"
              className="w-full min-h-[42px] px-3 text-xs bg-white border border-[#D8D8D2] rounded-lg"
            />
            <input
              type="text"
              value={tags}
              onChange={(e) => setTags(e.target.value)}
              placeholder="Kata kunci (pisahkan koma)"
              className="w-full min-h-[42px] px-3 text-xs bg-white border border-[#D8D8D2] rounded-lg"
            />
            <label className="flex items-center justify-between min-h-[42px] px-3 text-xs bg-white border border-[#D8D8D2] rounded-lg cursor-pointer hover:bg-[#ECECE7]">
              <span className="truncate text-[#141413]">
                {imageFile ? imageFile.name : 'Pilih Gambar (JPG, PNG, WebP)'}
              </span>
              <span className="text-[#D94826] font-semibold shrink-0 ml-2">Telusuri</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => setImageFile(e.target.files?.[0] || null)}
                className="hidden"
              />
            </label>
            {refError && <p className="text-xs text-rose-700">{refError}</p>}
            <button
              type="submit"
              disabled={savingRef}
              className="w-full min-h-[44px] bg-[#141413] text-white text-xs font-semibold rounded-xl hover:bg-[#2C2C29] disabled:opacity-50"
            >
              {savingRef ? 'Menyimpan...' : 'Simpan ke Pustaka'}
            </button>
          </form>
        </div>
      </section>

      {/* Section 2: Download Center + Job Queue + Project History */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Download Center */}
        <section className="lg:col-span-6 bg-white border border-[#E5E5E0] rounded-2xl p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-[#E5E5E0]">
            <h3 className="text-base font-semibold text-[#141413] flex items-center gap-2">
              <Download className="w-4 h-4 text-[#D94826]" />
              <span>Pusat Unduhan ({downloads.length})</span>
            </h3>
          </div>
          {downloads.length === 0 ? (
            <p className="text-xs text-[#5C5C57] py-4">
              Belum ada hasil unduhan. Video, suara narasi, klip viral, thumbnail, dan file .SRT Anda akan muncul di sini.
            </p>
          ) : (
            <div className="divide-y divide-[#ECECE7] max-h-80 overflow-y-auto">
              {downloads.map((asset) => (
                <div key={asset.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#141413] truncate">{asset.name}</p>
                    <p className="text-[11px] text-[#5C5C57] font-mono tabular-nums">
                      {asset.sourceLabel} · {asset.sizeLabel}
                    </p>
                  </div>
                  <a
                    href={`${asset.url}?download=1`}
                    download={asset.name}
                    className="shrink-0 min-h-[40px] inline-flex items-center gap-1.5 px-3 bg-[#F7F7F5] hover:bg-[#ECECE7] text-[#141413] text-xs font-medium rounded-lg"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Unduh</span>
                  </a>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Job Queue & Project History */}
        <section className="lg:col-span-6 space-y-6">
          <div className="bg-white border border-[#E5E5E0] rounded-2xl p-4 sm:p-5 space-y-3">
            <h3 className="text-base font-semibold text-[#141413] flex items-center gap-2 pb-2 border-b border-[#E5E5E0]">
              <Layers className="w-4 h-4 text-[#D94826]" />
              <span>Antrean Pekerjaan ({jobs.length})</span>
            </h3>
            {jobs.length === 0 ? (
              <p className="text-xs text-[#5C5C57] py-2">Belum ada pekerjaan berjalan.</p>
            ) : (
              <div className="divide-y divide-[#ECECE7] max-h-56 overflow-y-auto">
                {jobs.slice(0, 8).map((job) => (
                  <div key={job.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs">
                        {job.status === 'completed' ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                        ) : job.status === 'failed' || job.status === 'cancelled' ? (
                          <XCircle className="w-3.5 h-3.5 text-rose-700 shrink-0" />
                        ) : (
                          <Clock className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                        )}
                        <span className="font-semibold text-[#141413] truncate">{job.title}</span>
                      </div>
                      <p className="text-[11px] text-[#5C5C57] truncate mt-0.5">{job.detail}</p>
                    </div>
                    {job.status === 'running' && (
                      <button
                        type="button"
                        onClick={() => handleCancelJob(job.id)}
                        className="shrink-0 px-2.5 min-h-[36px] text-xs font-medium text-rose-700 bg-rose-50 rounded-lg"
                      >
                        Batalkan
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white border border-[#E5E5E0] rounded-2xl p-4 sm:p-5 space-y-3">
            <h3 className="text-base font-semibold text-[#141413] flex items-center gap-2 pb-2 border-b border-[#E5E5E0]">
              <FolderOpen className="w-4 h-4 text-[#D94826]" />
              <span>Riwayat Proyek ({projects.length})</span>
            </h3>
            {projects.length === 0 ? (
              <p className="text-xs text-[#5C5C57] py-2">
                Proyek yang Anda buat otomatis tersimpan di sini agar dapat dibuka kembali kapan saja.
              </p>
            ) : (
              <div className="divide-y divide-[#ECECE7] max-h-56 overflow-y-auto">
                {projects.map((proj) => (
                  <div key={proj.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#141413] truncate">{proj.title}</p>
                      <p className="text-[11px] text-[#5C5C57] truncate">
                        {proj.mode === 'creative' ? 'Studio Kreatif' : 'Klip Viral'} ·{' '}
                        {new Date(proj.updatedAt).toLocaleString('id-ID')}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onLoadProject(proj)}
                        className="px-3 min-h-[38px] text-xs font-medium bg-[#F7F7F5] hover:bg-[#ECECE7] rounded-lg"
                      >
                        Buka
                      </button>
                      <button
                        type="button"
                        aria-label={`Hapus proyek ${proj.title}`}
                        onClick={() => handleDeleteProject(proj.id)}
                        className="p-2 text-[#5C5C57] hover:text-rose-700 rounded-lg min-h-[38px] min-w-[38px] flex items-center justify-center"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Reference Preview Modal with explicit "Gunakan di Storyboard" action */}
      {previewRef && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Pratinjau Referensi ${previewRef.name}`}
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl max-w-lg w-full overflow-hidden border border-[#E5E5E0] shadow-xl">
            <div className="px-4 py-3 border-b border-[#E5E5E0] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#141413]">
                {previewRef.name} ({previewRef.category})
              </h3>
              <button
                type="button"
                onClick={() => setPreviewRef(null)}
                aria-label="Tutup pratinjau referensi"
                className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg hover:bg-[#F7F7F5]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3">
              <img
                src={previewRef.imageUrl}
                alt={previewRef.name}
                className="w-full max-h-[300px] object-contain rounded-xl bg-[#F7F7F5]"
              />
              <div className="text-xs space-y-1">
                <p className="text-[#141413] font-medium">{previewRef.description}</p>
                <p className="text-[#5C5C57]">
                  <strong className="text-[#141413]">Catatan Konsistensi: </strong>
                  {previewRef.consistencyNotes}
                </p>
              </div>

              {activeScenes.length > 0 && (
                <div className="text-xs">
                  <label htmlFor="ref-target-scene" className="block text-[#5C5C57] mb-1">
                    Pasang ke Adegan Storyboard Aktif:
                  </label>
                  <select
                    id="ref-target-scene"
                    value={targetSceneIndex}
                    onChange={(e) => setTargetSceneIndex(Number(e.target.value))}
                    className="w-full min-h-[40px] px-2.5 bg-[#F7F7F5] border border-[#D8D8D2] rounded-lg"
                  >
                    {activeScenes.map((sc, i) => (
                      <option key={sc.id} value={i}>
                        Adegan {sc.sceneNumber}: {sc.title}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    onUseReferenceInStudio(previewRef, activeScenes.length > 0 ? targetSceneIndex : undefined);
                    setPreviewRef(null);
                  }}
                  className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 bg-[#D94826] hover:bg-[#BF3B1C] text-white text-xs font-semibold rounded-xl"
                >
                  <Check className="w-4 h-4" />
                  <span>Gunakan di Storyboard</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewRef(null)}
                  className="min-h-[44px] px-4 bg-[#F7F7F5] text-[#141413] text-xs font-medium rounded-xl"
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
