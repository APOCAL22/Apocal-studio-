import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Download,
  Film,
  Image as ImageIcon,
  Plus,
  RotateCcw,
  Scissors,
  Search,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import type {
  CreativeProject,
  DownloadAsset,
  JobItem,
  PhotoGalleryItem,
  ReferenceCategory,
  ReferenceItem,
  StoryboardScene,
} from '../shared/types.ts';
import { apiFetch } from '../lib/apiFetch.ts';

interface ProjectsHubViewProps {
  references: ReferenceItem[];
  projects: CreativeProject[];
  photoGallery?: PhotoGalleryItem[];
  jobs: JobItem[];
  downloads: DownloadAsset[];
  activeScenes?: StoryboardScene[];
  onUseReferenceInVideoStudio: (ref: ReferenceItem, sceneIndex?: number) => void;
  onUseReferenceInPhotoStudio: (ref: ReferenceItem) => void;
  onLoadProject: (project: CreativeProject) => void;
  onOpenPhotoStudio?: () => void;
  onRefreshBootstrap: () => void;
}

type HubSectionTab = 'projects' | 'references' | 'downloads';
type ProjectStudioFilter = 'all' | 'photo' | 'creative' | 'viral';

export function ProjectsHubView({
  references,
  projects,
  photoGallery = [],
  jobs,
  downloads,
  activeScenes = [],
  onUseReferenceInVideoStudio,
  onUseReferenceInPhotoStudio,
  onLoadProject,
  onOpenPhotoStudio,
  onRefreshBootstrap,
}: ProjectsHubViewProps) {
  const [sectionTab, setSectionTab] = useState<HubSectionTab>('projects');
  const [projectFilter, setProjectFilter] = useState<ProjectStudioFilter>('all');
  const [projectSearch, setProjectSearch] = useState('');

  const [name, setName] = useState('');
  const [category, setCategory] = useState<ReferenceCategory>('karakter');
  const [description, setDescription] = useState('');
  const [consistencyNotes, setConsistencyNotes] = useState('');
  const [tags, setTags] = useState('');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [savingRef, setSavingRef] = useState(false);
  const [showAddRefForm, setShowAddRefForm] = useState(false);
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
    return `${ref.name} ${ref.category} ${ref.description} ${ref.tags.join(' ')}`
      .toLowerCase()
      .includes(q);
  });

  const unifiedEntries = useMemo(() => {
    const q = projectSearch.trim().toLowerCase();
    const projectEntries = projects.map((proj) => {
      const thumb = proj.plan?.scenes?.find((s) => s.referenceImageUrl)?.referenceImageUrl || undefined;
      return {
        kind: 'project' as const,
        id: proj.id,
        title: proj.title,
        category: proj.mode,
        categoryLabel: proj.mode === 'viral' ? 'Klip' : proj.mode === 'photo' ? 'Foto' : 'Video',
        thumbnailUrl: thumb,
        updatedAt: proj.updatedAt,
        project: proj,
      };
    });

    const photoEntries = photoGallery.map((item) => ({
      kind: 'photo' as const,
      id: `photo_${item.id}`,
      photoId: item.id,
      title: item.title,
      category: 'photo' as const,
      categoryLabel: 'Foto',
      thumbnailUrl: item.imageUrl,
      updatedAt: item.createdAt,
      photoItem: item,
    }));

    return [...projectEntries, ...photoEntries]
      .filter((entry) => {
        if (projectFilter !== 'all' && entry.category !== projectFilter) return false;
        if (!q) return true;
        return `${entry.title} ${entry.categoryLabel}`.toLowerCase().includes(q);
      })
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  }, [projects, photoGallery, projectFilter, projectSearch]);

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

      const res = await apiFetch('/api/references', { method: 'POST', body: form });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(json.error || 'Gagal menyimpan referensi.');
      }
      setName('');
      setDescription('');
      setConsistencyNotes('');
      setTags('');
      setImageFile(null);
      setShowAddRefForm(false);
      onRefreshBootstrap();
    } catch (err) {
      setRefError(err instanceof Error ? err.message : 'Gagal menambah referensi.');
    } finally {
      setSavingRef(false);
    }
  };

  const handleDeleteReference = async (id: string) => {
    await apiFetch(`/api/references/${id}`, { method: 'DELETE' });
    if (previewRef?.id === id) setPreviewRef(null);
    onRefreshBootstrap();
  };

  const handleDeleteProject = async (id: string) => {
    await apiFetch(`/api/projects/${id}`, { method: 'DELETE' });
    onRefreshBootstrap();
  };

  const handleDeletePhoto = async (id: string) => {
    await apiFetch(`/api/photo/gallery/${id}`, { method: 'DELETE' });
    onRefreshBootstrap();
  };

  const handleDeleteDownload = async (id: string) => {
    await apiFetch(`/api/downloads/${id}`, { method: 'DELETE' });
    onRefreshBootstrap();
  };

  const handleCancelJob = async (id: string) => {
    await apiFetch(`/api/jobs/${id}/cancel`, { method: 'POST' });
    onRefreshBootstrap();
  };

  const handleRetryJob = async (id: string) => {
    await apiFetch(`/api/jobs/${id}/retry`, { method: 'POST' });
    onRefreshBootstrap();
  };

  const totalProjectsCount = projects.length + photoGallery.length;

  return (
    <div className="space-y-6">
      {/* Minimal Header + Quiet Section Tabs */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#F3F4F6]">
            Proyek Saya
          </h1>
          <p className="text-sm text-[#9CA3AF] mt-1">Karya dan aset yang tersimpan.</p>
        </div>

        <div className="inline-flex p-1 bg-[#14161B] rounded-xl self-start">
          <button
            type="button"
            onClick={() => setSectionTab('projects')}
            className={`min-h-[40px] px-3.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              sectionTab === 'projects' ? 'bg-[#E55331] text-white' : 'text-[#9CA3AF] hover:text-white'
            }`}
          >
            Proyek ({totalProjectsCount})
          </button>
          <button
            type="button"
            onClick={() => setSectionTab('references')}
            className={`min-h-[40px] px-3.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              sectionTab === 'references' ? 'bg-[#E55331] text-white' : 'text-[#9CA3AF] hover:text-white'
            }`}
          >
            Referensi ({references.length})
          </button>
          <button
            type="button"
            onClick={() => setSectionTab('downloads')}
            className={`min-h-[40px] px-3.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              sectionTab === 'downloads' ? 'bg-[#E55331] text-white' : 'text-[#9CA3AF] hover:text-white'
            }`}
          >
            Unduhan ({downloads.length})
          </button>
        </div>
      </div>

      {/* Tab 1: Simple Minimal Gallery Cards */}
      {sectionTab === 'projects' && (
        <section className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center justify-between">
            <div className="flex flex-wrap items-center gap-1.5">
              {([
                { id: 'all', label: 'Semua' },
                { id: 'photo', label: 'Foto' },
                { id: 'creative', label: 'Video' },
                { id: 'viral', label: 'Klip' },
              ] as const).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setProjectFilter(tab.id)}
                  className={`px-3 min-h-[38px] rounded-xl text-xs font-medium transition-colors whitespace-nowrap ${
                    projectFilter === tab.id
                      ? 'bg-[#E55331] text-white'
                      : 'bg-[#14161B] text-[#9CA3AF] hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="relative flex-1 sm:max-w-xs">
              <Search className="w-4 h-4 text-[#6B7280] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={projectSearch}
                onChange={(e) => setProjectSearch(e.target.value)}
                placeholder="Cari karya..."
                className="w-full min-h-[40px] pl-9 pr-3 text-xs bg-[#14161B] text-[#F3F4F6] placeholder-[#6B7280] rounded-xl focus:outline-none"
              />
            </div>
          </div>

          {unifiedEntries.length === 0 ? (
            <div className="bg-[#14161B] rounded-2xl px-5 py-10 text-center text-sm text-[#9CA3AF]">
              Belum ada hasil tersimpan
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {unifiedEntries.map((entry) => (
                <article
                  key={entry.id}
                  className="bg-[#14161B] rounded-2xl overflow-hidden flex flex-col justify-between"
                >
                  <div className="h-44 bg-[#1F232B] flex items-center justify-center overflow-hidden">
                    {entry.thumbnailUrl ? (
                      <img
                        src={entry.thumbnailUrl}
                        alt={entry.title}
                        className="w-full h-full object-cover"
                      />
                    ) : entry.category === 'viral' ? (
                      <Scissors className="w-7 h-7 text-[#9CA3AF]" />
                    ) : entry.category === 'photo' ? (
                      <ImageIcon className="w-7 h-7 text-[#9CA3AF]" />
                    ) : (
                      <Film className="w-7 h-7 text-[#9CA3AF]" />
                    )}
                  </div>

                  <div className="p-4 space-y-3">
                    <div>
                      <h2 className="text-sm font-semibold text-[#F3F4F6] truncate">{entry.title}</h2>
                      <p className="text-xs text-[#9CA3AF] mt-0.5 font-mono">
                        {entry.categoryLabel} · {new Date(entry.updatedAt).toLocaleDateString('id-ID')}
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      {entry.kind === 'project' ? (
                        <>
                          <button
                            type="button"
                            onClick={() => onLoadProject(entry.project)}
                            className="flex-1 min-h-[40px] px-3 text-xs font-semibold bg-[#F3F4F6] text-[#0C0D10] rounded-xl hover:bg-white"
                          >
                            Buka
                          </button>
                          {entry.project.renderedVideoUrl && (
                            <a
                              href={`${entry.project.renderedVideoUrl}?download=1`}
                              download
                              className="min-h-[40px] px-3 inline-flex items-center gap-1 text-xs font-medium bg-[#1B1E26] text-[#F3F4F6] rounded-xl"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </a>
                          )}
                          <button
                            type="button"
                            aria-label={`Hapus ${entry.title}`}
                            onClick={() => handleDeleteProject(entry.project.id)}
                            className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center bg-[#1B1E26] text-rose-300 hover:bg-rose-500/15 rounded-xl"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => onOpenPhotoStudio?.()}
                            className="flex-1 min-h-[40px] px-3 text-xs font-semibold bg-[#F3F4F6] text-[#0C0D10] rounded-xl hover:bg-white"
                          >
                            Buka
                          </button>
                          <a
                            href={`${entry.photoItem.imageUrl}?download=1`}
                            download
                            className="min-h-[40px] px-3 inline-flex items-center gap-1 text-xs font-medium bg-[#1B1E26] text-[#F3F4F6] rounded-xl"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </a>
                          <button
                            type="button"
                            aria-label={`Hapus ${entry.title}`}
                            onClick={() => handleDeletePhoto(entry.photoId)}
                            className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center bg-[#1B1E26] text-rose-300 hover:bg-rose-500/15 rounded-xl"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Tab 2: Clean Reference Gallery */}
      {sectionTab === 'references' && (
        <section className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center justify-between">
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
                  className={`px-3 min-h-[38px] rounded-xl text-xs font-medium transition-colors whitespace-nowrap ${
                    categoryFilter === cat.id
                      ? 'bg-[#E55331] text-white'
                      : 'bg-[#14161B] text-[#9CA3AF] hover:text-white'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <div className="relative flex-1 sm:w-52">
                <Search className="w-4 h-4 text-[#6B7280] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari referensi..."
                  className="w-full min-h-[40px] pl-9 pr-3 text-xs bg-[#14161B] text-[#F3F4F6] placeholder-[#6B7280] rounded-xl focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={() => setShowAddRefForm(!showAddRefForm)}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 bg-[#E55331] hover:bg-[#CF4526] text-white text-xs font-semibold rounded-xl whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>Tambah</span>
              </button>
            </div>
          </div>

          {showAddRefForm && (
            <form
              onSubmit={handleAddReference}
              className="bg-[#14161B] rounded-2xl p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs"
            >
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Nama karakter / produk"
                className="min-h-[42px] px-3 bg-[#1B1E26] text-[#F3F4F6] placeholder-[#6B7280] rounded-xl focus:outline-none"
              />
              <select
                aria-label="Kategori referensi"
                value={category}
                onChange={(e) => setCategory(e.target.value as ReferenceCategory)}
                className="min-h-[42px] px-3 bg-[#1B1E26] text-[#F3F4F6] rounded-xl focus:outline-none"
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
                placeholder="Deskripsi singkat"
                className="min-h-[42px] px-3 bg-[#1B1E26] text-[#F3F4F6] placeholder-[#6B7280] rounded-xl focus:outline-none"
              />
              <input
                type="text"
                value={consistencyNotes}
                onChange={(e) => setConsistencyNotes(e.target.value)}
                placeholder="Catatan konsistensi (warna, gaya)"
                className="min-h-[42px] px-3 bg-[#1B1E26] text-[#F3F4F6] placeholder-[#6B7280] rounded-xl focus:outline-none"
              />
              <input
                type="text"
                value={tags}
                onChange={(e) => setTags(e.target.value)}
                placeholder="Tag (pisahkan koma)"
                className="min-h-[42px] px-3 bg-[#1B1E26] text-[#F3F4F6] placeholder-[#6B7280] rounded-xl focus:outline-none"
              />
              <label className="flex items-center justify-between min-h-[42px] px-3 bg-[#1B1E26] rounded-xl cursor-pointer">
                <span className="truncate text-[#F3F4F6]">
                  {imageFile ? imageFile.name : 'Pilih Gambar'}
                </span>
                <span className="text-[#E55331] font-medium shrink-0 ml-2">Telusuri</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => setImageFile(e.target.files?.[0] || null)}
                  className="hidden"
                />
              </label>
              {refError && <p className="sm:col-span-2 text-rose-300">{refError}</p>}
              <div className="sm:col-span-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddRefForm(false)}
                  className="min-h-[42px] px-4 text-[#9CA3AF] hover:text-white"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingRef}
                  className="min-h-[42px] px-5 bg-[#E55331] text-white font-semibold rounded-xl hover:bg-[#CF4526] disabled:opacity-50"
                >
                  {savingRef ? 'Menyimpan...' : 'Simpan Referensi'}
                </button>
              </div>
            </form>
          )}

          {filteredRefs.length === 0 ? (
            <div className="bg-[#14161B] rounded-2xl px-5 py-10 text-center text-sm text-[#9CA3AF]">
              Tidak ada referensi
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredRefs.map((ref) => (
                <article key={ref.id} className="bg-[#14161B] rounded-2xl overflow-hidden flex flex-col">
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewRef(ref);
                      setTargetSceneIndex(0);
                    }}
                    className="w-full block bg-[#1F232B]"
                    aria-label={`Pratinjau ${ref.name}`}
                  >
                    <img
                      src={ref.imageUrl}
                      alt={ref.name}
                      className="w-full h-44 object-cover object-top"
                    />
                  </button>
                  <div className="p-4 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <h2 className="text-sm font-semibold text-[#F3F4F6] truncate">{ref.name}</h2>
                      <p className="text-xs text-[#9CA3AF] capitalize">{ref.category}</p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setPreviewRef(ref);
                          setTargetSceneIndex(0);
                        }}
                        className="min-h-[38px] px-3 bg-[#1B1E26] hover:bg-[#232732] text-[#F3F4F6] text-xs font-medium rounded-xl"
                      >
                        Pakai
                      </button>
                      <button
                        type="button"
                        aria-label={`Hapus referensi ${ref.name}`}
                        onClick={() => handleDeleteReference(ref.id)}
                        className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center bg-[#1B1E26] text-rose-300 hover:bg-rose-500/15 rounded-xl"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Tab 3: Clean Downloads & Queue */}
      {sectionTab === 'downloads' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <section className="lg:col-span-6 bg-[#14161B] rounded-2xl p-4 sm:p-5 space-y-3">
            <h2 className="text-sm font-semibold text-[#F3F4F6]">Unduhan ({downloads.length})</h2>
            {downloads.length === 0 ? (
              <p className="text-xs text-[#9CA3AF] py-4">Belum ada berkas unduhan.</p>
            ) : (
              <div className="divide-y divide-[#252932] max-h-96 overflow-y-auto">
                {downloads.map((asset) => (
                  <div key={asset.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-[#F3F4F6] truncate">{asset.name}</p>
                      <p className="text-[11px] text-[#9CA3AF] font-mono tabular-nums">
                        {asset.sourceLabel} · {asset.sizeLabel}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <a
                        href={`${asset.url}?download=1`}
                        download={asset.name}
                        className="min-h-[38px] inline-flex items-center gap-1 px-3 bg-[#1B1E26] text-[#F3F4F6] text-xs font-medium rounded-xl"
                      >
                        <Download className="w-3.5 h-3.5 text-[#E55331]" />
                        <span>Unduh</span>
                      </a>
                      <button
                        type="button"
                        aria-label={`Hapus unduhan ${asset.name}`}
                        onClick={() => handleDeleteDownload(asset.id)}
                        className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center text-[#9CA3AF] hover:text-rose-300"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="lg:col-span-6 bg-[#14161B] rounded-2xl p-4 sm:p-5 space-y-3">
            <h2 className="text-sm font-semibold text-[#F3F4F6]">Riwayat Proses ({jobs.length})</h2>
            {jobs.length === 0 ? (
              <p className="text-xs text-[#9CA3AF] py-4">Belum ada riwayat proses.</p>
            ) : (
              <div className="divide-y divide-[#252932] max-h-96 overflow-y-auto">
                {jobs.slice(0, 12).map((job) => (
                  <div key={job.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs">
                        {job.status === 'completed' ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        ) : job.status === 'failed' || job.status === 'cancelled' ? (
                          <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                        ) : (
                          <Clock className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                        )}
                        <span className="font-medium text-[#F3F4F6] truncate">{job.title}</span>
                      </div>
                      <p className="text-[11px] text-[#9CA3AF] truncate mt-0.5">{job.detail}</p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {job.status === 'running' && (
                        <button
                          type="button"
                          onClick={() => handleCancelJob(job.id)}
                          className="px-2.5 min-h-[36px] text-xs text-rose-300 bg-rose-500/10 rounded-lg"
                        >
                          Batalkan
                        </button>
                      )}
                      {(job.status === 'failed' || job.status === 'cancelled') && (
                        <button
                          type="button"
                          onClick={() => handleRetryJob(job.id)}
                          className="inline-flex items-center gap-1 px-2.5 min-h-[36px] text-xs text-[#F3F4F6] bg-[#1B1E26] rounded-lg"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Ulang</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Reference Preview Modal */}
      {previewRef && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Pratinjau ${previewRef.name}`}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-[#14161B] rounded-2xl max-w-md w-full overflow-hidden text-[#F3F4F6]">
            <div className="px-4 py-3 border-b border-[#252932] flex items-center justify-between">
              <h3 className="text-sm font-semibold">
                {previewRef.name} · <span className="capitalize text-[#9CA3AF]">{previewRef.category}</span>
              </h3>
              <button
                type="button"
                onClick={() => setPreviewRef(null)}
                aria-label="Tutup pratinjau"
                className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center text-[#9CA3AF] hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3">
              <img
                src={previewRef.imageUrl}
                alt={previewRef.name}
                className="w-full max-h-[260px] object-contain rounded-xl bg-[#0C0D10]"
              />
              {previewRef.description && <p className="text-xs text-[#9CA3AF]">{previewRef.description}</p>}

              {activeScenes.length > 0 && (
                <select
                  aria-label="Adegan target"
                  value={targetSceneIndex}
                  onChange={(e) => setTargetSceneIndex(Number(e.target.value))}
                  className="w-full min-h-[40px] px-3 bg-[#1B1E26] text-[#F3F4F6] rounded-xl text-xs"
                >
                  {activeScenes.map((sc, i) => (
                    <option key={sc.id} value={i}>
                      Adegan {sc.sceneNumber}: {sc.title}
                    </option>
                  ))}
                </select>
              )}

              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    onUseReferenceInPhotoStudio(previewRef);
                    setPreviewRef(null);
                  }}
                  className="min-h-[44px] bg-[#1B1E26] hover:bg-[#232732] text-[#F3F4F6] text-xs font-semibold rounded-xl"
                >
                  Foto Studio
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onUseReferenceInVideoStudio(
                      previewRef,
                      activeScenes.length > 0 ? targetSceneIndex : undefined
                    );
                    setPreviewRef(null);
                  }}
                  className="min-h-[44px] bg-[#E55331] hover:bg-[#CF4526] text-white text-xs font-semibold rounded-xl"
                >
                  Video Studio
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
