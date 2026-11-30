import { useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Download,
  Edit3,
  Film,
  Image as ImageIcon,
  Play,
  Scissors,
  Sparkles,
  Upload,
  Video,
} from 'lucide-react';
import type {
  AspectRatioOption,
  ClipCandidate,
  CostGuardState,
  CreditLedgerState,
  DownloadAsset,
  MomentCategory,
  ProviderSelectionMode,
  ReferenceItem,
  SubtitleCue,
  UploadedVideoInfo,
  ViralAnalysis,
} from '../shared/types.ts';
import { clampClipWindow, cuesToSrt } from '../shared/studioLogic.ts';
import { apiFetch } from '../lib/apiFetch.ts';
import { CanvasImageStudio } from './CanvasImageStudio.tsx';
import { ModelSelectorPanel } from './ModelSelectorPanel.tsx';
import { ModelStatusBadge, MomentLabel, StatusTag, formatDuration } from './StatusTag.tsx';

interface ViralClipStudioViewProps {
  costGuard: CostGuardState;
  creditLedger: CreditLedgerState;
  references: ReferenceItem[];
  videoInfo: UploadedVideoInfo | null;
  onVideoInfoChange: (info: UploadedVideoInfo | null) => void;
  analysis: ViralAnalysis | null;
  onAnalysisChange: (analysis: ViralAnalysis | null) => void;
  showThumbStudio: boolean;
  onShowThumbStudioChange: (open: boolean) => void;
  onAssetSaved: (asset: DownloadAsset) => void;
  onRefreshBootstrap: () => void;
  onNavigateTab: (tab: 'photo' | 'video' | 'clips' | 'projects' | 'settings') => void;
}

export function ViralClipStudioView({
  costGuard,
  creditLedger,
  references,
  videoInfo,
  onVideoInfoChange,
  analysis,
  onAnalysisChange,
  showThumbStudio,
  onShowThumbStudioChange,
  onAssetSaved,
  onRefreshBootstrap,
  onNavigateTab,
}: ViralClipStudioViewProps) {
  const sourceVideoRef = useRef<HTMLVideoElement | null>(null);
  const [previewWindow, setPreviewWindow] = useState<{ id: string; start: number; end: number } | null>(null);

  const [uploading, setUploading] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [aspectRatio, setAspectRatio] = useState<AspectRatioOption>('9:16');
  const [burnSubtitles, setBurnSubtitles] = useState<boolean>(true);
  const [categoryFilter, setCategoryFilter] = useState<'all' | MomentCategory>('all');
  const [editingCandidateId, setEditingCandidateId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  const [selectionMode, setSelectionMode] = useState<ProviderSelectionMode>('smart');
  const [manualModelId, setManualModelId] = useState<string>('gemini-4-hydrogen');
  const [quotaConfirmed, setQuotaConfirmed] = useState<boolean>(true);

  const [manualStart, setManualStart] = useState<number>(0);
  const [manualEnd, setManualEnd] = useState<number>(8);
  const [manualTitle, setManualTitle] = useState<string>('Klip Pilihan Saya');

  const [thumbFrameUrl, setThumbFrameUrl] = useState<string>('');
  const [thumbHeadline, setThumbHeadline] = useState<string>('');

  const handleUploadVideo = async (file: File | undefined) => {
    if (!file) return;
    setErrorMsg('');
    setInfoMsg('');
    setUploading(true);
    try {
      const form = new FormData();
      form.append('video', file);
      const res = await apiFetch('/api/viral/upload', { method: 'POST', body: form });
      const json = (await res.json()) as { videoInfo?: UploadedVideoInfo; error?: string };
      if (!res.ok || !json.videoInfo) {
        throw new Error(json.error || 'Gagal mengunggah video.');
      }
      onVideoInfoChange(json.videoInfo);
      onAnalysisChange(null);
      setManualStart(0);
      setManualEnd(Math.min(10, Math.max(2, Math.round(json.videoInfo.durationSec))));
      setInfoMsg('Video berhasil diunggah dan divalidasi dengan FFprobe.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengunggah video.');
    } finally {
      setUploading(false);
    }
  };

  const handleLoadDemoSample = async () => {
    setErrorMsg('');
    setInfoMsg('');
    setUploading(true);
    try {
      const res = await apiFetch('/api/viral/demo-sample', { method: 'POST' });
      const json = (await res.json()) as { videoInfo?: UploadedVideoInfo; error?: string };
      if (!res.ok || !json.videoInfo) {
        throw new Error(json.error || 'Gagal membuat video contoh.');
      }
      onVideoInfoChange(json.videoInfo);
      onAnalysisChange(null);
      setManualStart(0);
      setManualEnd(Math.min(8, Math.round(json.videoInfo.durationSec)));
      setInfoMsg('Video contoh MP4 (DEMO) berhasil dimuat.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat video contoh.');
    } finally {
      setUploading(false);
    }
  };

  const handleAnalyzeVideo = async () => {
    if (!videoInfo) {
      setErrorMsg('Unggah video atau muat video contoh terlebih dahulu.');
      return;
    }
    if (!quotaConfirmed) {
      setErrorMsg('Centang konfirmasi estimasi kuota AI sebelum menganalisis video.');
      return;
    }
    setErrorMsg('');
    setInfoMsg('');
    setAnalyzing(true);
    try {
      const res = await apiFetch('/api/viral/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ videoInfo }),
      });
      const json = (await res.json()) as { analysis?: ViralAnalysis; error?: string };
      if (!res.ok || !json.analysis) {
        throw new Error(json.error || 'Gagal menganalisis video.');
      }
      onAnalysisChange(json.analysis);
      setInfoMsg(`${json.analysis.candidates.length} kandidat momen ditemukan dan siap dipotong.`);
      onRefreshBootstrap();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Analisis video gagal.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handlePreviewCandidate = (cand: ClipCandidate) => {
    const vid = sourceVideoRef.current;
    if (!vid) return;
    setPreviewWindow({
      id: cand.id,
      start: cand.moment.startSec,
      end: cand.moment.endSec,
    });
    vid.currentTime = cand.moment.startSec;
    vid.play().catch(() => {
      // Autoplay fallback handled by native controls
    });
    vid.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  const toggleCandidate = (id: string) => {
    if (!analysis) return;
    onAnalysisChange({
      ...analysis,
      candidates: analysis.candidates.map((c) =>
        c.id === id ? { ...c, selected: !c.selected } : c
      ),
    });
  };

  const updateCandidateField = (
    id: string,
    patch: Partial<Pick<ClipCandidate, 'recommendedTitle' | 'recommendedCaption'>>
  ) => {
    if (!analysis) return;
    onAnalysisChange({
      ...analysis,
      candidates: analysis.candidates.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    });
  };

  const updateCandidateWindow = (id: string, startSec: number, endSec: number) => {
    if (!analysis || !videoInfo) return;
    const clamped = clampClipWindow(startSec, endSec, videoInfo.durationSec);
    onAnalysisChange({
      ...analysis,
      candidates: analysis.candidates.map((c) =>
        c.id === id
          ? {
              ...c,
              moment: {
                ...c.moment,
                startSec: clamped.startSec,
                endSec: clamped.endSec,
              },
            }
          : c
      ),
    });
  };

  const updateCueText = (cueId: string, text: string) => {
    if (!analysis) return;
    onAnalysisChange({
      ...analysis,
      cues: analysis.cues.map((c) => (c.id === cueId ? { ...c, text } : c)),
    });
  };

  const exportCandidatesList = async (targets: ClipCandidate[], isManualSingle = false) => {
    if (!videoInfo) return;
    let cues: SubtitleCue[] = analysis?.cues ?? [];
    if (isManualSingle && cues.length === 0 && targets[0]) {
      cues = [
        {
          id: 'manual_cue',
          startSec: targets[0].moment.startSec,
          endSec: targets[0].moment.endSec,
          text: targets[0].recommendedTitle || 'APOCAL STUDIO',
        },
      ];
    }

    if (targets.length === 0) {
      setErrorMsg('Pilih minimal 1 kandidat klip untuk diekspor.');
      return;
    }

    setErrorMsg('');
    setInfoMsg('');
    setExporting(true);
    try {
      const res = await apiFetch('/api/viral/export-batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          videoInfo,
          candidates: targets,
          cues,
          aspectRatio,
          burnSubtitles,
        }),
      });
      const json = (await res.json()) as {
        exportedCandidates?: ClipCandidate[];
        error?: string;
      };
      if (!res.ok || !json.exportedCandidates) {
        throw new Error(json.error || 'Gagal mengekspor klip.');
      }

      if (analysis && !isManualSingle) {
        const map = new Map(json.exportedCandidates.map((e) => [e.id, e]));
        onAnalysisChange({
          ...analysis,
          candidates: analysis.candidates.map((c) => map.get(c.id) ?? c),
        });
      } else if (json.exportedCandidates[0]) {
        const exported = json.exportedCandidates[0];
        onAnalysisChange({
          id: `ana_manual_${Date.now()}`,
          videoId: videoInfo.id,
          transcript: 'Klip dipotong secara manual.',
          cues,
          moments: [exported.moment],
          candidates: [exported],
          hookSuggestions: [],
          titleSuggestions: [exported.recommendedTitle],
          captionSuggestions: [exported.recommendedCaption],
          audioSummary: videoInfo.audioRecommendation || '',
          modelUsed: 'ffmpeg-local-x264',
          capabilityStatus: 'WORKING',
          createdAt: new Date().toISOString(),
        });
      }

      setInfoMsg(`${json.exportedCandidates.length} klip selesai diekspor & siap diunduh.`);
      onRefreshBootstrap();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Ekspor klip gagal.');
    } finally {
      setExporting(false);
    }
  };

  const handleBatchExport = async (customManualOnly = false) => {
    if (!videoInfo) return;
    if (customManualOnly) {
      const clamped = clampClipWindow(manualStart, manualEnd, videoInfo.durationSec);
      const manualCand: ClipCandidate = {
        id: `manual_${Date.now()}`,
        rank: 1,
        engagementEstimate: 'Sedang',
        recommendedTitle: manualTitle || 'Klip Manual',
        recommendedCaption: manualTitle || 'Klip APOCAL STUDIO',
        hashtags: ['#ApocalStudio'],
        selected: true,
        moment: {
          id: 'manual_m1',
          startSec: clamped.startSec,
          endSec: clamped.endSec,
          category: 'informatif',
          title: manualTitle || 'Klip Manual',
          reason: 'Potongan manual oleh pengguna',
          hookLine: manualTitle,
          captionLine: '',
          emotionalPull: 7,
          clarityScore: 7,
        },
      };
      await exportCandidatesList([manualCand], true);
      return;
    }

    const selected = (analysis?.candidates ?? []).filter((c) => c.selected);
    await exportCandidatesList(selected, false);
  };

  const handleOpenThumbnailForClip = async (cand: ClipCandidate) => {
    if (!videoInfo) return;
    try {
      const mid = (cand.moment.startSec + cand.moment.endSec) / 2;
      const res = await apiFetch('/api/viral/thumbnail', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: videoInfo.filename, timeSec: mid }),
      });
      const json = (await res.json()) as { frameUrl?: string };
      if (json.frameUrl) {
        setThumbFrameUrl(json.frameUrl);
        setThumbHeadline(cand.recommendedTitle);
        onShowThumbStudioChange(true);
      }
    } catch {
      // Ignore silent frame error
    }
  };

  const filteredCandidates = (analysis?.candidates ?? []).filter((c) =>
    categoryFilter === 'all' ? true : c.moment.category === categoryFilter
  );
  const selectedCount = (analysis?.candidates ?? []).filter((c) => c.selected).length;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Upload -> Audio Check -> Smart AI Selection -> Analyze / Manual Cut */}
        <section className="lg:col-span-5 bg-white border border-[#E5E5E0] rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h1 className="text-lg font-semibold text-[#141413]">Klip Video</h1>
              <p className="text-xs text-[#5C5C57] mt-0.5">
                Studio terpisah untuk memotong video panjang menjadi klip pendek 9:16 lengkap dengan transkrip, subtitle .SRT, dan thumbnail.
              </p>
            </div>
            <ModelStatusBadge status={costGuard.geminiKeyConfigured ? 'ACTIVE' : 'NEEDS_SETUP'} />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <label className="min-h-[48px] inline-flex items-center justify-center gap-2 px-4 bg-[#141413] text-white text-xs font-semibold rounded-xl cursor-pointer hover:bg-[#2C2C29] transition-colors">
              <Upload className="w-4 h-4" />
              <span>{uploading ? 'Mengunggah...' : 'Unggah Video'}</span>
              <input
                type="file"
                accept="video/mp4,video/webm,video/quicktime,video/x-matroska"
                className="hidden"
                onChange={(e) => handleUploadVideo(e.target.files?.[0])}
              />
            </label>
            <button
              type="button"
              disabled={uploading}
              onClick={handleLoadDemoSample}
              className="min-h-[48px] inline-flex items-center justify-center gap-2 px-4 bg-[#F7F7F5] border border-[#D8D8D2] text-[#141413] text-xs font-semibold rounded-xl hover:bg-[#ECECE7] transition-colors disabled:opacity-50"
            >
              <Video className="w-4 h-4" />
              <span>Muat Video Contoh (DEMO)</span>
            </button>
          </div>

          {videoInfo && (
            <div className="space-y-3 pt-2 border-t border-[#ECECE7]">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#141413] truncate">{videoInfo.originalName}</span>
                {videoInfo.isDemoSample && <StatusTag status="DEMO" />}
              </div>
              <video
                ref={sourceVideoRef}
                controls
                src={videoInfo.url}
                onTimeUpdate={(e) => {
                  if (previewWindow && e.currentTarget.currentTime >= previewWindow.end) {
                    e.currentTarget.pause();
                    setPreviewWindow(null);
                  }
                }}
                className="w-full max-h-[240px] rounded-xl bg-black"
              />
              {previewWindow && (
                <p className="text-[11px] font-mono text-[#D94826]">
                  Memutar segmen preview {formatDuration(previewWindow.start)}–{formatDuration(previewWindow.end)}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#5C5C57] font-mono tabular-nums">
                <span>{formatDuration(videoInfo.durationSec)}</span>
                <span aria-hidden="true">·</span>
                <span>
                  {videoInfo.width}×{videoInfo.height}
                </span>
                <span aria-hidden="true">·</span>
                <span>{videoInfo.fps} fps</span>
              </div>
              {videoInfo.audioRecommendation && (
                <p className="text-xs text-[#5C5C57] bg-[#F7F7F5] p-2.5 rounded-xl">
                  <strong className="text-[#141413]">Audio Intelligence: </strong>
                  {videoInfo.audioRecommendation}
                </p>
              )}

              <ModelSelectorPanel
                studio="clips"
                task="video-understanding"
                prompt={videoInfo.originalName}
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

              <button
                type="button"
                disabled={analyzing}
                onClick={handleAnalyzeVideo}
                className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-5 bg-[#D94826] hover:bg-[#BF3B1C] text-white text-sm font-semibold rounded-xl transition-colors disabled:opacity-60"
              >
                <Sparkles className="w-4 h-4" />
                <span>{analyzing ? 'Menganalisis Video & Audio...' : 'Analisis Momen & Transkrip AI'}</span>
              </button>

              {/* Manual Quick Clip */}
              <div className="pt-3 border-t border-[#ECECE7] space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#141413]">Potong Cepat Manual (FFmpeg Lokal Rp 0)</span>
                  <ModelStatusBadge status="ACTIVE" />
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <label>
                    <span className="block text-[#5C5C57] mb-1">Mulai (detik)</span>
                    <input
                      type="number"
                      min={0}
                      max={Math.max(0, videoInfo.durationSec - 1)}
                      value={manualStart}
                      onChange={(e) => setManualStart(Number(e.target.value))}
                      className="w-full min-h-[40px] px-2.5 bg-[#F7F7F5] border border-[#D8D8D2] rounded-lg font-mono tabular-nums"
                    />
                  </label>
                  <label>
                    <span className="block text-[#5C5C57] mb-1">Selesai (detik)</span>
                    <input
                      type="number"
                      min={1}
                      max={videoInfo.durationSec}
                      value={manualEnd}
                      onChange={(e) => setManualEnd(Number(e.target.value))}
                      className="w-full min-h-[40px] px-2.5 bg-[#F7F7F5] border border-[#D8D8D2] rounded-lg font-mono tabular-nums"
                    />
                  </label>
                </div>
                <input
                  type="text"
                  value={manualTitle}
                  onChange={(e) => setManualTitle(e.target.value)}
                  placeholder="Judul overlay klip..."
                  className="w-full min-h-[40px] px-3 text-xs bg-[#F7F7F5] border border-[#D8D8D2] rounded-lg"
                />
                <button
                  type="button"
                  disabled={exporting}
                  onClick={() => handleBatchExport(true)}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 bg-white border border-[#141413] text-[#141413] text-xs font-semibold rounded-xl hover:bg-[#F2F2EE] disabled:opacity-50"
                >
                  <Scissors className="w-4 h-4" />
                  <span>{exporting ? 'Memproses...' : `Potong & Reframe (${aspectRatio})`}</span>
                </button>
              </div>
            </div>
          )}

          {/* Honest Reframe Capabilities Notice */}
          <div className="p-3 rounded-xl bg-[#F7F7F5] text-[11px] text-[#5C5C57] space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[#141413]">Smart Reframe 9:16 (FFmpeg Tengah + Blur):</span>
              <ModelStatusBadge status="ACTIVE" />
            </div>
            <div className="flex items-center justify-between gap-2">
              <span>Pelacakan wajah pembicara dinamis otomatis:</span>
              <ModelStatusBadge status="UNAVAILABLE" />
            </div>
          </div>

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

        {/* Right: Kandidat Momen, Edit Klip, Preview Segmen, Single & Batch Export, SRT */}
        <section className="lg:col-span-7 bg-white border border-[#E5E5E0] rounded-2xl p-4 sm:p-5 space-y-4">
          {!analysis ? (
            <div className="p-8 rounded-2xl bg-[#F7F7F5] text-center space-y-2">
              <Film className="w-8 h-8 mx-auto text-[#5C5C57]" />
              <h2 className="text-base font-semibold text-[#141413]">Alur Kerja Klip Video</h2>
              <p className="text-xs text-[#5C5C57] max-w-md mx-auto leading-relaxed">
                1. Unggah video atau muat contoh DEMO → 2. Analisis Momen → 3. Pilih & Edit kandidat klip → 4. Preview & Ekspor MP4 + .SRT.
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Filter & Reframe Controls */}
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E5E5E0]">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(['all', 'lucu', 'emosional', 'mengejutkan', 'informatif'] as const).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategoryFilter(cat)}
                      className={`px-3 min-h-[38px] rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                        categoryFilter === cat
                          ? 'bg-[#141413] text-white'
                          : 'bg-[#F7F7F5] text-[#5C5C57] hover:text-[#141413]'
                      }`}
                    >
                      {cat === 'all' ? 'Semua' : cat[0].toUpperCase() + cat.slice(1)}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <select
                    aria-label="Rasio reframe klip"
                    value={aspectRatio}
                    onChange={(e) => setAspectRatio(e.target.value as AspectRatioOption)}
                    className="min-h-[40px] px-2.5 text-xs bg-[#F7F7F5] border border-[#D8D8D2] rounded-xl font-mono"
                  >
                    <option value="9:16">9:16 Vertikal</option>
                    <option value="1:1">1:1 Persegi</option>
                    <option value="16:9">16:9 Lanskap</option>
                  </select>
                  <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer min-h-[40px]">
                    <input
                      type="checkbox"
                      checked={burnSubtitles}
                      onChange={(e) => setBurnSubtitles(e.target.checked)}
                      className="w-4 h-4 accent-[#D94826]"
                    />
                    <span>Bakar Subtitle</span>
                  </label>
                </div>
              </div>

              {/* Ranked Candidate Clips */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-[#141413]">
                      Kandidat Momen ({filteredCandidates.length})
                    </h2>
                    <p className="text-[11px] text-[#5C5C57]">
                      Estimasi AI membantu menyaring segmen jelas & menarik, bukan jaminan viral di platform sosial.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={exporting || selectedCount === 0}
                    onClick={() => handleBatchExport(false)}
                    className="min-h-[44px] inline-flex items-center gap-2 px-4 bg-[#D94826] hover:bg-[#BF3B1C] text-white text-xs font-semibold rounded-xl transition-colors disabled:opacity-50"
                  >
                    <Download className="w-4 h-4" />
                    <span>{exporting ? 'Mengekspor...' : `Ekspor Batch (${selectedCount})`}</span>
                  </button>
                </div>

                {filteredCandidates.map((cand) => {
                  const dur = Math.max(0, Math.round(cand.moment.endSec - cand.moment.startSec));
                  const isEditing = editingCandidateId === cand.id;
                  return (
                    <div
                      key={cand.id}
                      className={`p-3.5 rounded-xl border transition-colors space-y-2.5 ${
                        cand.selected ? 'border-[#D94826] bg-[#D94826]/[0.03]' : 'border-[#E5E5E0] bg-white'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => toggleCandidate(cand.id)}
                          className="flex items-start gap-2.5 text-left min-h-[44px]"
                        >
                          <span
                            className={`mt-0.5 w-5 h-5 rounded flex items-center justify-center border shrink-0 ${
                              cand.selected
                                ? 'bg-[#D94826] border-[#D94826] text-white'
                                : 'bg-white border-[#C8C8C2]'
                            }`}
                          >
                            {cand.selected && <Check className="w-3.5 h-3.5" />}
                          </span>
                          <div>
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <span className="font-mono font-semibold text-[#141413]">#{cand.rank}</span>
                              <span aria-hidden="true">·</span>
                              <MomentLabel category={cand.moment.category} />
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums text-[#5C5C57]">
                                {formatDuration(cand.moment.startSec)}–{formatDuration(cand.moment.endSec)} ({dur}d)
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="text-[#5C5C57]">
                                Estimasi AI: {cand.engagementEstimate || 'Sedang'} (non-jaminan)
                              </span>
                            </div>
                            <p className="text-sm font-semibold text-[#141413] mt-0.5">
                              {cand.recommendedTitle}
                            </p>
                          </div>
                        </button>
                      </div>

                      <p className="text-xs text-[#5C5C57]">{cand.moment.reason}</p>
                      <p className="text-xs text-[#141413] bg-[#F7F7F5] p-2.5 rounded-lg">
                        <span className="font-semibold">Hook & Caption: </span>
                        {cand.recommendedCaption} {cand.hashtags.join(' ')}
                      </p>

                      {/* Action Buttons: Preview, Edit, Export, Thumbnail */}
                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <button
                          type="button"
                          onClick={() => handlePreviewCandidate(cand)}
                          className="min-h-[38px] inline-flex items-center gap-1.5 px-3 bg-[#F7F7F5] hover:bg-[#ECECE7] text-[#141413] font-medium rounded-lg"
                        >
                          <Play className="w-3.5 h-3.5" />
                          <span>Preview Segmen</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingCandidateId(isEditing ? null : cand.id)}
                          className="min-h-[38px] inline-flex items-center gap-1.5 px-3 bg-[#F7F7F5] hover:bg-[#ECECE7] text-[#141413] font-medium rounded-lg"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>{isEditing ? 'Tutup Edit' : 'Edit Klip'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={exporting}
                          onClick={() => exportCandidatesList([cand], false)}
                          className="min-h-[38px] inline-flex items-center gap-1.5 px-3 bg-[#141413] hover:bg-[#2C2C29] text-white font-medium rounded-lg disabled:opacity-50"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Export Klip Ini</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenThumbnailForClip(cand)}
                          className="min-h-[38px] inline-flex items-center gap-1.5 px-3 bg-[#F7F7F5] hover:bg-[#ECECE7] text-[#141413] font-medium rounded-lg"
                        >
                          <ImageIcon className="w-3.5 h-3.5" />
                          <span>Thumbnail</span>
                        </button>
                      </div>

                      {isEditing && (
                        <div className="p-3 rounded-xl bg-[#F7F7F5] border border-[#E5E5E0] space-y-2.5 text-xs">
                          <div className="grid grid-cols-2 gap-2">
                            <label className="space-y-1">
                              <span className="block text-[#5C5C57]">Mulai (detik)</span>
                              <input
                                type="number"
                                step={0.5}
                                value={cand.moment.startSec}
                                onChange={(e) =>
                                  updateCandidateWindow(cand.id, Number(e.target.value), cand.moment.endSec)
                                }
                                className="w-full min-h-[36px] px-2 bg-white border border-[#D8D8D2] rounded-lg font-mono tabular-nums"
                              />
                            </label>
                            <label className="space-y-1">
                              <span className="block text-[#5C5C57]">Selesai (detik)</span>
                              <input
                                type="number"
                                step={0.5}
                                value={cand.moment.endSec}
                                onChange={(e) =>
                                  updateCandidateWindow(cand.id, cand.moment.startSec, Number(e.target.value))
                                }
                                className="w-full min-h-[36px] px-2 bg-white border border-[#D8D8D2] rounded-lg font-mono tabular-nums"
                              />
                            </label>
                          </div>
                          <div>
                            <label className="block text-[#5C5C57] mb-1">Judul Overlay Video</label>
                            <input
                              type="text"
                              value={cand.recommendedTitle}
                              onChange={(e) =>
                                updateCandidateField(cand.id, { recommendedTitle: e.target.value })
                              }
                              className="w-full min-h-[36px] px-2.5 bg-white border border-[#D8D8D2] rounded-lg"
                            />
                          </div>
                          <div>
                            <label className="block text-[#5C5C57] mb-1">Caption / Deskripsi</label>
                            <input
                              type="text"
                              value={cand.recommendedCaption}
                              onChange={(e) =>
                                updateCandidateField(cand.id, { recommendedCaption: e.target.value })
                              }
                              className="w-full min-h-[36px] px-2.5 bg-white border border-[#D8D8D2] rounded-lg"
                            />
                          </div>
                        </div>
                      )}

                      {cand.exportedUrl && (
                        <div className="pt-2 border-t border-[#E5E5E0] space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-emerald-700">Klip Hasil Export Siap Diputar</span>
                            <div className="flex items-center gap-3">
                              {cand.srtUrl && (
                                <a
                                  href={`${cand.srtUrl}?download=1`}
                                  download
                                  className="text-[#5C5C57] hover:text-[#141413] underline"
                                >
                                  Unduh SRT
                                </a>
                              )}
                              <a
                                href={`${cand.exportedUrl}?download=1`}
                                download
                                className="inline-flex items-center gap-1 text-[#D94826] font-semibold hover:underline"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>Unduh MP4</span>
                              </a>
                            </div>
                          </div>
                          <video controls src={cand.exportedUrl} className="w-full max-h-[300px] rounded-xl bg-black" />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Hook, Title & Editable SRT Subtitles */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-[#E5E5E0]">
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-[#141413]">Saran Hook & Judul</h3>
                  <ul className="space-y-1.5 text-xs text-[#5C5C57]">
                    {analysis.hookSuggestions.slice(0, 4).map((h, i) => (
                      <li key={i} className="p-2 rounded-lg bg-[#F7F7F5]">
                        {h}
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold text-[#141413]">Subtitle Otomatis (Editable)</h3>
                    <button
                      type="button"
                      onClick={() => {
                        const srt = cuesToSrt(analysis.cues);
                        const blob = new Blob([srt], { type: 'text/plain;charset=utf-8' });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement('a');
                        a.href = url;
                        a.download = 'subtitle_apocal.srt';
                        a.click();
                        URL.revokeObjectURL(url);
                      }}
                      className="text-xs text-[#D94826] font-medium hover:underline"
                    >
                      Unduh .SRT
                    </button>
                  </div>
                  <div className="max-h-44 overflow-y-auto space-y-1.5 pr-1">
                    {analysis.cues.map((cue) => (
                      <div key={cue.id} className="flex items-center gap-2 text-xs">
                        <span className="font-mono text-[11px] text-[#5C5C57] shrink-0 tabular-nums">
                          {formatDuration(cue.startSec)}
                        </span>
                        <input
                          type="text"
                          value={cue.text}
                          onChange={(e) => updateCueText(cue.id, e.target.value)}
                          className="flex-1 min-h-[34px] px-2.5 bg-[#F7F7F5] border border-[#E5E5E0] rounded-lg"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </section>
      </div>

      {showThumbStudio && (
        <section className="bg-white border border-[#E5E5E0] rounded-2xl p-4 sm:p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-[#141413]">Pembuat Thumbnail dari Frame Klip</h2>
            <button
              type="button"
              onClick={() => onShowThumbStudioChange(false)}
              className="text-xs text-[#5C5C57] hover:text-[#141413] min-h-[36px] px-2"
            >
              Tutup
            </button>
          </div>
          <CanvasImageStudio
            references={references}
            initialImageUrl={thumbFrameUrl}
            initialHeadline={thumbHeadline}
            onAssetSaved={onAssetSaved}
          />
        </section>
      )}
    </div>
  );
}
