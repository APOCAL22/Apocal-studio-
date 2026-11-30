import { useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Download,
  Edit3,
  Image as ImageIcon,
  Play,
  Scissors,
  SlidersHorizontal,
  Upload,
  Video,
} from 'lucide-react';
import type {
  AspectRatioOption,
  ClipCandidate,
  CostGuardState,
  CreativeProject,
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
import { formatDuration } from './StatusTag.tsx';

interface ViralClipStudioViewProps {
  costGuard: CostGuardState;
  creditLedger: CreditLedgerState;
  references: ReferenceItem[];
  existingVideoProjects?: CreativeProject[];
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
  existingVideoProjects = [],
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
  const [showSettings, setShowSettings] = useState<boolean>(false);
  const [showSrtPanel, setShowSrtPanel] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  const [selectionMode, setSelectionMode] = useState<ProviderSelectionMode>('smart');
  const [manualModelId, setManualModelId] = useState<string>('gemini-4-hydrogen');
  const [quotaConfirmed, setQuotaConfirmed] = useState<boolean>(true);

  const handleManualModelChange = (nextModelId: string) => {
    setManualModelId(nextModelId);
    if (nextModelId === 'deepgram-nova-3') {
      setQuotaConfirmed(false);
    }
  };

  const [manualStart, setManualStart] = useState<number>(0);
  const [manualEnd, setManualEnd] = useState<number>(8);
  const [manualTitle, setManualTitle] = useState<string>('Klip Pilihan Saya');

  const [thumbFrameUrl, setThumbFrameUrl] = useState<string>('');
  const [thumbHeadline, setThumbHeadline] = useState<string>('');

  const availableProjectsWithVideo = existingVideoProjects.filter((p) => Boolean(p.videoInfo));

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
      setInfoMsg('Video siap diproses.');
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
        throw new Error(json.error || 'Gagal memuat video contoh.');
      }
      onVideoInfoChange(json.videoInfo);
      onAnalysisChange(null);
      setManualStart(0);
      setManualEnd(Math.min(8, Math.round(json.videoInfo.durationSec)));
      setInfoMsg('Video contoh DEMO dimuat.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat video contoh.');
    } finally {
      setUploading(false);
    }
  };

  const handlePickExistingProject = (projId: string) => {
    const found = availableProjectsWithVideo.find((p) => p.id === projId);
    if (!found || !found.videoInfo) return;
    onVideoInfoChange(found.videoInfo);
    onAnalysisChange(found.viralAnalysis || null);
    setManualStart(0);
    setManualEnd(Math.min(10, Math.max(2, Math.round(found.videoInfo.durationSec))));
    setErrorMsg('');
    setInfoMsg(`"${found.videoInfo.originalName}" dimuat.`);
  };

  const handleAnalyzeVideo = async () => {
    if (!videoInfo) {
      setErrorMsg('Pilih video atau muat contoh DEMO terlebih dahulu.');
      return;
    }
    if (!quotaConfirmed) {
      setShowSettings(true);
      setErrorMsg('Centang persetujuan kuota AI di Pengaturan terlebih dahulu.');
      return;
    }
    setErrorMsg('');
    setInfoMsg('');
    setAnalyzing(true);
    const sttModelId =
      selectionMode === 'manual' &&
      (manualModelId === 'groq-whisper-v3-turbo' ||
        manualModelId === 'deepgram-nova-3' ||
        manualModelId === 'gemini-3.5-transcribe')
        ? manualModelId
        : undefined;

    try {
      const res = await apiFetch('/api/viral/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ videoInfo, sttModelId }),
      });
      const json = (await res.json()) as { analysis?: ViralAnalysis; error?: string };
      if (!res.ok || !json.analysis) {
        throw new Error(json.error || 'Gagal menganalisis video.');
      }
      onAnalysisChange(json.analysis);
      setInfoMsg(`${json.analysis.candidates.length} momen ditemukan.`);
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
    vid.play().catch(() => {});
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
      setErrorMsg('Pilih minimal 1 momen klip untuk diekspor.');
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
          transcript: 'Klip dipotong manual.',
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

      setInfoMsg(`${json.exportedCandidates.length} klip selesai diekspor.`);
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
      {/* Studio Heading */}
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#F3F4F6]">
          Klip Video
        </h1>
        <p className="text-sm text-[#9CA3AF] mt-1">Pilih video dan potong momen terbaik.</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Minimal Source Preview + Settings + Primary Action */}
        <section className="lg:col-span-5 bg-[#14161B] rounded-2xl p-4 sm:p-5 space-y-4">
          {!videoInfo ? (
            <div className="bg-[#1F232B] rounded-xl p-5 min-h-[210px] flex flex-col items-center justify-center text-center space-y-3">
              <Video className="w-8 h-8 text-[#9CA3AF]" />
              <p className="text-sm text-[#9CA3AF]">Pilih atau masukkan video</p>
              <div className="flex flex-wrap justify-center gap-2">
                <label className="min-h-[42px] inline-flex items-center gap-2 px-4 bg-[#E55331] hover:bg-[#CF4526] text-white text-xs font-semibold rounded-xl cursor-pointer transition-colors">
                  <Upload className="w-3.5 h-3.5" />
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
                  className="min-h-[42px] inline-flex items-center gap-2 px-4 bg-[#14161B] hover:bg-[#1B1E26] text-[#F3F4F6] text-xs font-medium rounded-xl transition-colors disabled:opacity-50"
                >
                  <span>Contoh DEMO</span>
                </button>
              </div>

              {availableProjectsWithVideo.length > 0 && (
                <select
                  aria-label="Pilih dari proyek video"
                  defaultValue=""
                  onChange={(e) => handlePickExistingProject(e.target.value)}
                  className="w-full max-w-xs min-h-[40px] px-3 bg-[#14161B] text-[#D1D5DB] rounded-xl text-xs focus:outline-none"
                >
                  <option value="" disabled>
                    Atau pilih dari Proyek Saya...
                  </option>
                  {availableProjectsWithVideo.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.videoInfo?.originalName || p.title} ({formatDuration(p.videoInfo?.durationSec || 0)})
                    </option>
                  ))}
                </select>
              )}
            </div>
          ) : (
            <div className="space-y-2.5">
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
                className="w-full max-h-[220px] rounded-xl bg-black"
              />
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#9CA3AF]">
                <span className="truncate font-medium text-[#F3F4F6] max-w-[200px]">
                  {videoInfo.originalName}
                  {videoInfo.isDemoSample ? ' (DEMO)' : ''}
                </span>
                <span className="font-mono tabular-nums">
                  {formatDuration(videoInfo.durationSec)} · {videoInfo.width}×{videoInfo.height}
                </span>
              </div>
              {previewWindow && (
                <p className="text-[11px] font-mono text-[#E55331]">
                  Preview {formatDuration(previewWindow.start)}–{formatDuration(previewWindow.end)}
                </p>
              )}
              {videoInfo.audioRecommendation && (
                <p className="text-xs text-[#9CA3AF]">{videoInfo.audioRecommendation}</p>
              )}
              <div className="flex flex-wrap items-center gap-3 text-xs pt-1">
                <label className="text-[#E55331] font-medium cursor-pointer hover:underline">
                  <span>{uploading ? 'Mengunggah...' : 'Ganti Video'}</span>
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
                  className="text-[#9CA3AF] hover:text-white"
                >
                  Muat DEMO
                </button>
              </div>
            </div>
          )}

          {/* Collapsible Pengaturan & Potong Manual */}
          <div className="border-t border-[#252932] pt-2">
            <button
              type="button"
              aria-expanded={showSettings}
              onClick={() => setShowSettings(!showSettings)}
              className="w-full min-h-[44px] flex items-center justify-between text-sm font-medium text-[#D1D5DB] hover:text-white transition-colors"
            >
              <span>Pengaturan &amp; Potong Manual</span>
              <SlidersHorizontal className="w-4 h-4 text-[#9CA3AF]" />
            </button>

            {showSettings && (
              <div className="pt-3 mt-1 border-t border-[#252932] space-y-4 text-xs">
                {/* Ratio & Subtitle */}
                <div className="flex flex-wrap items-center gap-3">
                  <select
                    aria-label="Rasio reframe klip"
                    value={aspectRatio}
                    onChange={(e) => setAspectRatio(e.target.value as AspectRatioOption)}
                    className="flex-1 min-h-[40px] px-3 bg-[#1B1E26] text-[#F3F4F6] rounded-xl font-mono"
                  >
                    <option value="9:16">9:16 Vertikal</option>
                    <option value="16:9">16:9 Horizontal</option>
                    <option value="1:1">1:1 Persegi</option>
                  </select>
                  <label className="inline-flex items-center gap-2 text-[#D1D5DB] cursor-pointer min-h-[40px]">
                    <input
                      type="checkbox"
                      checked={burnSubtitles}
                      onChange={(e) => setBurnSubtitles(e.target.checked)}
                      className="w-4 h-4 accent-[#E55331]"
                    />
                    <span>Bakar Subtitle</span>
                  </label>
                </div>

                {/* Manual Quick Cut (Rp 0) */}
                {videoInfo && (
                  <div className="space-y-2.5 pt-2 border-t border-[#252932]">
                    <p className="font-medium text-[#F3F4F6]">Potong Manual Cepat (FFmpeg Rp 0)</p>
                    <div className="grid grid-cols-2 gap-2">
                      <label>
                        <span className="block text-[#9CA3AF] mb-1">Mulai (dtk)</span>
                        <input
                          type="number"
                          min={0}
                          max={Math.max(0, videoInfo.durationSec - 1)}
                          value={manualStart}
                          onChange={(e) => setManualStart(Number(e.target.value))}
                          className="w-full min-h-[40px] px-2.5 bg-[#1B1E26] text-[#F3F4F6] rounded-lg font-mono tabular-nums"
                        />
                      </label>
                      <label>
                        <span className="block text-[#9CA3AF] mb-1">Selesai (dtk)</span>
                        <input
                          type="number"
                          min={1}
                          max={videoInfo.durationSec}
                          value={manualEnd}
                          onChange={(e) => setManualEnd(Number(e.target.value))}
                          className="w-full min-h-[40px] px-2.5 bg-[#1B1E26] text-[#F3F4F6] rounded-lg font-mono tabular-nums"
                        />
                      </label>
                    </div>
                    <input
                      type="text"
                      value={manualTitle}
                      onChange={(e) => setManualTitle(e.target.value)}
                      placeholder="Judul overlay klip..."
                      className="w-full min-h-[40px] px-3 bg-[#1B1E26] text-[#F3F4F6] placeholder-[#6B7280] rounded-lg"
                    />
                    <button
                      type="button"
                      disabled={exporting}
                      onClick={() => handleBatchExport(true)}
                      className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 px-4 bg-[#F3F4F6] text-[#0C0D10] text-xs font-semibold rounded-xl hover:bg-white disabled:opacity-50"
                    >
                      <Scissors className="w-4 h-4" />
                      <span>{exporting ? 'Memproses...' : `Potong Manual (${aspectRatio})`}</span>
                    </button>
                  </div>
                )}

                <ModelSelectorPanel
                  studio="clips"
                  task={
                    selectionMode === 'manual' &&
                    (manualModelId === 'groq-whisper-v3-turbo' ||
                      manualModelId === 'deepgram-nova-3' ||
                      manualModelId === 'gemini-3.5-transcribe')
                      ? 'audio-transcription'
                      : 'video-understanding'
                  }
                  prompt={videoInfo?.originalName || 'klip'}
                  costGuard={costGuard}
                  creditLedger={creditLedger}
                  selectionMode={selectionMode}
                  onSelectionModeChange={setSelectionMode}
                  manualModelId={manualModelId}
                  onManualModelIdChange={handleManualModelChange}
                  quotaConfirmed={quotaConfirmed}
                  onQuotaConfirmedChange={setQuotaConfirmed}
                  onNavigateSettings={() => onNavigateTab('settings')}
                />
              </div>
            )}
          </div>

          {/* Primary Single CTA */}
          {!analysis ? (
            <button
              type="button"
              disabled={analyzing || !videoInfo}
              onClick={handleAnalyzeVideo}
              className="w-full min-h-[50px] inline-flex items-center justify-center gap-2 px-5 bg-[#E55331] hover:bg-[#CF4526] text-white text-sm font-semibold rounded-xl transition-colors disabled:opacity-50"
            >
              <span>{analyzing ? 'Menganalisis Video...' : 'Analisis Momen'}</span>
            </button>
          ) : (
            <div className="space-y-2">
              <button
                type="button"
                disabled={exporting || selectedCount === 0}
                onClick={() => handleBatchExport(false)}
                className="w-full min-h-[50px] inline-flex items-center justify-center gap-2 px-5 bg-[#E55331] hover:bg-[#CF4526] text-white text-sm font-semibold rounded-xl transition-colors disabled:opacity-50"
              >
                <Download className="w-4 h-4" />
                <span>{exporting ? 'Mengekspor...' : `Ekspor (${selectedCount} Klip)`}</span>
              </button>
              <button
                type="button"
                disabled={analyzing}
                onClick={handleAnalyzeVideo}
                className="w-full min-h-[40px] text-xs font-medium text-[#9CA3AF] hover:text-white"
              >
                {analyzing ? 'Menganalisis ulang...' : 'Analisis Ulang Video'}
              </button>
            </div>
          )}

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

        {/* Right / Bottom: Pemilihan Momen & Hasil Terakhir */}
        <section className="lg:col-span-7 space-y-3">
          <h2 className="text-xs font-semibold tracking-wider text-[#9CA3AF] uppercase">
            Hasil Terakhir
          </h2>

          {!analysis ? (
            <div className="bg-[#14161B] rounded-2xl px-5 py-8 text-center text-sm text-[#9CA3AF]">
              Belum ada potongan klip
            </div>
          ) : (
            <div className="space-y-4">
              {/* Quiet Category Filter */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5">
                  {(['all', 'lucu', 'emosional', 'mengejutkan', 'informatif'] as const).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategoryFilter(cat)}
                      className={`px-3 min-h-[38px] rounded-xl text-xs font-medium transition-colors whitespace-nowrap ${
                        categoryFilter === cat
                          ? 'bg-[#E55331] text-white'
                          : 'bg-[#14161B] text-[#9CA3AF] hover:text-white'
                      }`}
                    >
                      {cat === 'all' ? 'Semua' : cat[0].toUpperCase() + cat.slice(1)}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => setShowSrtPanel(!showSrtPanel)}
                  className="text-xs font-medium text-[#9CA3AF] hover:text-white min-h-[38px] px-2"
                >
                  {showSrtPanel ? 'Tutup Subtitle' : `Subtitle .SRT (${analysis.cues.length})`}
                </button>
              </div>

              {/* Candidate Moment List */}
              <div className="space-y-3">
                {filteredCandidates.map((cand) => {
                  const dur = Math.max(0, Math.round(cand.moment.endSec - cand.moment.startSec));
                  const isEditing = editingCandidateId === cand.id;
                  return (
                    <article
                      key={cand.id}
                      className={`p-4 rounded-2xl transition-colors space-y-3 ${
                        cand.selected
                          ? 'bg-[#181B22] ring-1 ring-[#E55331]/70'
                          : 'bg-[#14161B]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => toggleCandidate(cand.id)}
                        className="w-full flex items-start gap-3 text-left min-h-[44px]"
                      >
                        <span
                          className={`mt-0.5 w-5 h-5 rounded flex items-center justify-center shrink-0 ${
                            cand.selected
                              ? 'bg-[#E55331] text-white'
                              : 'bg-[#1F232B] text-transparent'
                          }`}
                        >
                          <Check className="w-3.5 h-3.5" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2 text-xs text-[#9CA3AF] font-mono tabular-nums">
                            <span className="text-[#F3F4F6]">#{cand.rank}</span>
                            <span>·</span>
                            <span className="capitalize">{cand.moment.category}</span>
                            <span>·</span>
                            <span>
                              {formatDuration(cand.moment.startSec)}–{formatDuration(cand.moment.endSec)} ({dur}d)
                            </span>
                          </div>
                          <h3 className="text-sm font-semibold text-[#F3F4F6] mt-0.5">
                            {cand.recommendedTitle}
                          </h3>
                          <p className="text-xs text-[#9CA3AF] mt-1 line-clamp-2">{cand.moment.reason}</p>
                        </div>
                      </button>

                      {/* Minimal Action Row */}
                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#252932] text-xs">
                        <button
                          type="button"
                          onClick={() => handlePreviewCandidate(cand)}
                          className="min-h-[38px] inline-flex items-center gap-1.5 px-3 bg-[#1B1E26] hover:bg-[#232732] text-[#F3F4F6] rounded-lg"
                        >
                          <Play className="w-3.5 h-3.5 text-[#E55331]" />
                          <span>Preview</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingCandidateId(isEditing ? null : cand.id)}
                          className="min-h-[38px] inline-flex items-center gap-1.5 px-3 bg-[#1B1E26] hover:bg-[#232732] text-[#F3F4F6] rounded-lg"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>{isEditing ? 'Tutup' : 'Edit'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenThumbnailForClip(cand)}
                          className="min-h-[38px] inline-flex items-center gap-1.5 px-3 bg-[#1B1E26] hover:bg-[#232732] text-[#F3F4F6] rounded-lg"
                        >
                          <ImageIcon className="w-3.5 h-3.5" />
                          <span>Thumbnail</span>
                        </button>
                        <button
                          type="button"
                          disabled={exporting}
                          onClick={() => exportCandidatesList([cand], false)}
                          className="min-h-[38px] inline-flex items-center gap-1.5 px-3 bg-[#E55331] hover:bg-[#CF4526] text-white font-semibold rounded-lg ml-auto disabled:opacity-50"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Ekspor</span>
                        </button>
                      </div>

                      {isEditing && (
                        <div className="pt-3 border-t border-[#252932] space-y-2.5 text-xs">
                          <div className="grid grid-cols-2 gap-2">
                            <label>
                              <span className="block text-[#9CA3AF] mb-1">Mulai (dtk)</span>
                              <input
                                type="number"
                                step={0.5}
                                value={cand.moment.startSec}
                                onChange={(e) =>
                                  updateCandidateWindow(cand.id, Number(e.target.value), cand.moment.endSec)
                                }
                                className="w-full min-h-[38px] px-2.5 bg-[#1B1E26] text-[#F3F4F6] rounded-lg font-mono tabular-nums"
                              />
                            </label>
                            <label>
                              <span className="block text-[#9CA3AF] mb-1">Selesai (dtk)</span>
                              <input
                                type="number"
                                step={0.5}
                                value={cand.moment.endSec}
                                onChange={(e) =>
                                  updateCandidateWindow(cand.id, cand.moment.startSec, Number(e.target.value))
                                }
                                className="w-full min-h-[38px] px-2.5 bg-[#1B1E26] text-[#F3F4F6] rounded-lg font-mono tabular-nums"
                              />
                            </label>
                          </div>
                          <input
                            aria-label="Judul klip"
                            type="text"
                            value={cand.recommendedTitle}
                            onChange={(e) =>
                              updateCandidateField(cand.id, { recommendedTitle: e.target.value })
                            }
                            className="w-full min-h-[38px] px-2.5 bg-[#1B1E26] text-[#F3F4F6] rounded-lg"
                          />
                          <input
                            aria-label="Caption klip"
                            type="text"
                            value={cand.recommendedCaption}
                            onChange={(e) =>
                              updateCandidateField(cand.id, { recommendedCaption: e.target.value })
                            }
                            className="w-full min-h-[38px] px-2.5 bg-[#1B1E26] text-[#F3F4F6] rounded-lg"
                          />
                        </div>
                      )}

                      {cand.exportedUrl && (
                        <div className="pt-3 border-t border-[#252932] space-y-2">
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-emerald-300 font-medium">Siap diunduh</span>
                            <div className="flex items-center gap-3">
                              {cand.srtUrl && (
                                <a
                                  href={`${cand.srtUrl}?download=1`}
                                  download
                                  className="text-[#9CA3AF] hover:text-white underline"
                                >
                                  .SRT
                                </a>
                              )}
                              <a
                                href={`${cand.exportedUrl}?download=1`}
                                download
                                className="text-[#E55331] font-semibold hover:underline"
                              >
                                Unduh MP4
                              </a>
                            </div>
                          </div>
                          <video controls src={cand.exportedUrl} className="w-full max-h-[260px] rounded-xl bg-black" />
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>

              {/* Collapsible Editable SRT & Hook Suggestions */}
              {showSrtPanel && (
                <div className="bg-[#14161B] rounded-2xl p-4 space-y-4 text-xs">
                  <div className="flex items-center justify-between">
                    <h3 className="font-semibold text-[#F3F4F6]">Subtitle Otomatis (.SRT)</h3>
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
                      className="text-[#E55331] font-medium hover:underline"
                    >
                      Unduh .SRT
                    </button>
                  </div>
                  <div className="max-h-48 overflow-y-auto space-y-1.5">
                    {analysis.cues.map((cue) => (
                      <div key={cue.id} className="flex items-center gap-2">
                        <span className="font-mono text-[11px] text-[#9CA3AF] shrink-0 tabular-nums">
                          {formatDuration(cue.startSec)}
                        </span>
                        <input
                          type="text"
                          value={cue.text}
                          onChange={(e) => updateCueText(cue.id, e.target.value)}
                          className="flex-1 min-h-[36px] px-2.5 bg-[#1B1E26] text-[#F3F4F6] rounded-lg"
                        />
                      </div>
                    ))}
                  </div>
                  {analysis.hookSuggestions.length > 0 && (
                    <div className="pt-3 border-t border-[#252932] space-y-1.5">
                      <p className="font-semibold text-[#F3F4F6]">Saran Hook</p>
                      <ul className="space-y-1 text-[#9CA3AF]">
                        {analysis.hookSuggestions.slice(0, 3).map((h, i) => (
                          <li key={i}>· {h}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {showThumbStudio && (
        <section className="bg-[#14161B] rounded-2xl p-4 sm:p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-[#F3F4F6]">Thumbnail dari Frame Klip</h2>
            <button
              type="button"
              onClick={() => onShowThumbStudioChange(false)}
              className="text-xs text-[#9CA3AF] hover:text-white min-h-[38px] px-2.5"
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
