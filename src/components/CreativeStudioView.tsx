import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clapperboard,
  Download,
  Eye,
  Film,
  Image as ImageIcon,
  Mic,
  MicOff,
  Music,
  Play,
  Plus,
  RefreshCw,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  Wand2,
  X,
} from 'lucide-react';
import type {
  AspectRatioOption,
  CostGuardState,
  CreativePlan,
  CreativeProject,
  CreativeSubTab,
  DownloadAsset,
  MotionInstruction,
  ReferenceItem,
  StoryboardScene,
} from '../shared/types.ts';
import {
  checkSceneContinuity,
  matchReferencesForPrompt,
  reorderScenes,
} from '../shared/studioLogic.ts';
import { CanvasImageStudio } from './CanvasImageStudio.tsx';
import { StatusTag } from './StatusTag.tsx';

interface CreativeStudioViewProps {
  subTab: CreativeSubTab;
  onSubTabChange: (sub: CreativeSubTab) => void;
  references: ReferenceItem[];
  downloads: DownloadAsset[];
  costGuard: CostGuardState;
  prompt: string;
  onPromptChange: (val: string) => void;
  activePlan: CreativePlan | null;
  onPlanChange: (plan: CreativePlan | null) => void;
  audioUrl: string;
  onAudioUrlChange: (url: string) => void;
  renderedVideoUrl: string;
  onRenderedVideoUrlChange: (url: string) => void;
  onSaveProject: (proj: CreativeProject) => void;
  onAssetSaved: (asset: DownloadAsset) => void;
  onRefreshBootstrap: () => void;
  onNavigateTab: (tab: 'creative' | 'viral' | 'library' | 'control') => void;
}

const STARTER_IDEAS = [
  {
    label: 'Kopi Pagi Jakarta',
    prompt: 'Buatkan video pendek hangat tentang barista menyeduh kopi pour-over saat hujan pagi di Jakarta dengan narasi santai.',
    refId: 'ref_kopi_jakarta',
  },
  {
    label: 'Promosi Serum Botani',
    prompt: 'Video iklan elegan berdurasi singkat untuk serum botani amber di atas batu travertine dengan fokus manfaat alami.',
    refId: 'ref_produk_serum',
  },
  {
    label: 'Edukasi Bersama Maya',
    prompt: 'Video edukasi ramah bersama Maya tentang 3 kebiasaan pagi agar kreator konten tetap konsisten setiap minggu.',
    refId: 'ref_maya_karakter',
  },
];

const MOTION_OPTIONS: Array<{ value: MotionInstruction; label: string }> = [
  { value: 'zoom-in', label: 'Zoom In' },
  { value: 'zoom-out', label: 'Zoom Out' },
  { value: 'pan-left', label: 'Geser Kiri' },
  { value: 'pan-right', label: 'Geser Kanan' },
  { value: 'static', label: 'Statis' },
];

export function CreativeStudioView({
  subTab,
  onSubTabChange,
  references,
  downloads,
  costGuard,
  prompt,
  onPromptChange,
  activePlan,
  onPlanChange,
  audioUrl,
  onAudioUrlChange,
  renderedVideoUrl,
  onRenderedVideoUrlChange,
  onSaveProject,
  onAssetSaved,
  onRefreshBootstrap,
  onNavigateTab,
}: CreativeStudioViewProps) {
  const [selectedRefId, setSelectedRefId] = useState<string>('');
  const [showAdvanced, setShowAdvanced] = useState<boolean>(false);
  const [aspectRatio, setAspectRatio] = useState<AspectRatioOption>('9:16');
  const [sceneCount, setSceneCount] = useState<number>(4);
  const [voiceName, setVoiceName] = useState<'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr'>('Kore');
  const [dualSpeaker, setDualSpeaker] = useState<boolean>(false);
  const [includeAmbientMusic, setIncludeAmbientMusic] = useState<boolean>(true);

  const [enhancing, setEnhancing] = useState<boolean>(false);
  const [planning, setPlanning] = useState<boolean>(false);
  const [revising, setRevising] = useState<boolean>(false);
  const [revisionInput, setRevisionInput] = useState<string>('');
  const [voicing, setVoicing] = useState<boolean>(false);
  const [rendering, setRendering] = useState<boolean>(false);
  const [transcribing, setTranscribing] = useState<boolean>(false);
  const [listeningMic, setListeningMic] = useState<boolean>(false);
  const [uploadingSceneIdx, setUploadingSceneIdx] = useState<number | null>(null);

  const [errorMsg, setErrorMsg] = useState<string>('');
  const [infoMsg, setInfoMsg] = useState<string>('');
  const [transcriptResult, setTranscriptResult] = useState<string>('');
  const [customVoiceText, setCustomVoiceText] = useState<string>('');

  // Phase 3: Separate Image Preview Modal & Reference/AI Picker Modal
  const [previewSceneIdx, setPreviewSceneIdx] = useState<number | null>(null);
  const [pickerSceneIdx, setPickerSceneIdx] = useState<number | null>(null);
  const [pickerPreviewRef, setPickerPreviewRef] = useState<ReferenceItem | null>(null);

  // Basic Video Editor state
  const videoDownloads = downloads.filter((d) => d.kind === 'video');
  const [editorSourceUrl, setEditorSourceUrl] = useState<string>(renderedVideoUrl || '');
  const [editorFile, setEditorFile] = useState<File | null>(null);
  const [editorStart, setEditorStart] = useState<number>(0);
  const [editorEnd, setEditorEnd] = useState<number>(8);
  const [editorAspect, setEditorAspect] = useState<AspectRatioOption>('9:16');
  const [editorTitleOverlay, setEditorTitleOverlay] = useState<string>('');
  const [editorProcessing, setEditorProcessing] = useState<boolean>(false);
  const [editorResultUrl, setEditorResultUrl] = useState<string>('');

  // Paid adapter state (strictly gated by Cost Guard)
  const [paidPrompt, setPaidPrompt] = useState<string>('');
  const [paidResultUrl, setPaidResultUrl] = useState<string>('');
  const [paidNotice, setPaidNotice] = useState<string>('');

  useEffect(() => {
    if (renderedVideoUrl && !editorSourceUrl) {
      setEditorSourceUrl(renderedVideoUrl);
    }
  }, [renderedVideoUrl, editorSourceUrl]);

  const handleStartSpeechDictation = () => {
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
      };
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      setErrorMsg('Browser ini tidak mendukung dikte mikrofon langsung. Anda tetap bisa mengunggah rekaman suara untuk transkrip.');
      return;
    }
    setErrorMsg('');
    setListeningMic(true);
    const recognition = new SpeechRec();
    recognition.lang = 'id-ID';
    recognition.interimResults = false;
    recognition.onresult = (event) => {
      const spoken = event.results?.[0]?.[0]?.transcript || '';
      if (spoken) {
        onPromptChange(prompt ? `${prompt} ${spoken}` : spoken);
        setInfoMsg('Suara berhasil diubah menjadi teks.');
      }
    };
    recognition.onerror = () => setListeningMic(false);
    recognition.onend = () => setListeningMic(false);
    recognition.start();
  };

  const handleEnhancePrompt = async () => {
    if (!prompt.trim()) {
      setErrorMsg('Tulis ide singkat terlebih dahulu agar AI dapat memperjelasnya.');
      return;
    }
    setErrorMsg('');
    setInfoMsg('');
    setEnhancing(true);
    try {
      const res = await fetch('/api/creative/enhance-prompt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: prompt.trim() }),
      });
      const json = (await res.json()) as { enhancedPrompt?: string; error?: string };
      if (!res.ok || !json.enhancedPrompt) {
        throw new Error(json.error || 'Gagal memperjelas prompt.');
      }
      onPromptChange(json.enhancedPrompt);
      setInfoMsg('Ide berhasil diperjelas dan diperkaya oleh Asisten Kreatif.');
      onRefreshBootstrap();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memperjelas prompt.');
    } finally {
      setEnhancing(false);
    }
  };

  const handleCreatePlan = async () => {
    if (!prompt.trim()) {
      setErrorMsg('Tuliskan deskripsi konten yang ingin Anda buat terlebih dahulu.');
      return;
    }
    setErrorMsg('');
    setInfoMsg('');
    setPlanning(true);
    try {
      const res = await fetch('/api/creative/plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: prompt.trim(),
          aspectRatio,
          sceneCount,
          selectedReferenceId: selectedRefId || undefined,
        }),
      });
      const json = (await res.json()) as { plan?: CreativePlan; error?: string };
      if (!res.ok || !json.plan) {
        throw new Error(json.error || 'Gagal menyusun rencana kreatif.');
      }
      onPlanChange(json.plan);
      setCustomVoiceText(json.plan.narrationScript);
      onSubTabChange('storyboard');
      setInfoMsg('Storyboard dan naskah narasi berhasil dibuat.');
      onSaveProject({
        id: `proj_${Date.now()}`,
        title: json.plan.title,
        mode: 'creative',
        prompt: prompt.trim(),
        plan: json.plan,
        audioUrl: audioUrl || undefined,
        renderedVideoUrl: renderedVideoUrl || undefined,
        updatedAt: new Date().toISOString(),
      });
      onRefreshBootstrap();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghubungi Sutradara AI.');
    } finally {
      setPlanning(false);
    }
  };

  const handleRevisePlan = async () => {
    if (!activePlan || !revisionInput.trim()) {
      setErrorMsg('Tuliskan permintaan revisi adegan terlebih dahulu.');
      return;
    }
    setErrorMsg('');
    setInfoMsg('');
    setRevising(true);
    try {
      const res = await fetch('/api/creative/revise-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          plan: activePlan,
          instruction: revisionInput.trim(),
        }),
      });
      const json = (await res.json()) as { plan?: CreativePlan; error?: string };
      if (!res.ok || !json.plan) {
        throw new Error(json.error || 'Gagal merevisi storyboard.');
      }
      onPlanChange(json.plan);
      setCustomVoiceText(json.plan.narrationScript);
      setRevisionInput('');
      setInfoMsg('Revisi cerdas berhasil diterapkan sambil menjaga foto setiap adegan.');
      onRefreshBootstrap();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Revisi storyboard gagal.');
    } finally {
      setRevising(false);
    }
  };

  const ensureEditablePlan = (): CreativePlan => {
    if (activePlan) return activePlan;
    const ref = references.find((r) => r.id === selectedRefId) || references[0];
    const starter: CreativePlan = {
      id: `plan_manual_${Date.now()}`,
      title: prompt.trim().slice(0, 40) || 'Storyboard Foto Kustom',
      summary: 'Storyboard manual dengan foto dan pengaturan gerakan per adegan.',
      targetFormat: aspectRatio,
      mood: 'Autentik dan jelas',
      musicDirection: 'Musik latar lembut',
      hookSuggestion: 'Tarik perhatian penonton dalam 3 detik pertama.',
      captionSuggestion: 'Dibuat di APOCAL STUDIO.',
      hashtags: ['#ApocalStudio'],
      narrationScript: prompt.trim() || 'Selamat datang di karya studio terbaru kami.',
      scenes: [
        {
          id: `sc_${Date.now()}_1`,
          sceneNumber: 1,
          title: 'Adegan 1',
          visualPrompt: prompt.trim() || 'Foto pembuka utama dengan zoom perlahan.',
          motionInstruction: 'zoom-in',
          narration: prompt.trim() || 'Adegan pembuka.',
          cameraAngle: 'Medium shot',
          lightingMood: 'Hangat alami',
          durationSec: 4,
          colorHex: '#1E293B',
          referenceId: ref?.id,
          referenceImageUrl: ref?.imageUrl,
          transition: 'fade',
        },
      ],
      matchedReferenceIds: ref ? [ref.id] : [],
      continuityIssues: [],
      qualityNotes: ['Storyboard manual siap diisi foto unggahan atau referensi.'],
      modelUsed: 'manual-storyboard',
      capabilityStatus: 'WORKING',
      createdAt: new Date().toISOString(),
    };
    onPlanChange(starter);
    return starter;
  };

  const handleAddScene = () => {
    const base = ensureEditablePlan();
    if (base.scenes.length >= 8) {
      setErrorMsg('Maksimal 8 adegan per video agar proses render tetap cepat.');
      return;
    }
    const nextNum = base.scenes.length + 1;
    const newScene: StoryboardScene = {
      id: `sc_${Date.now()}_${nextNum}`,
      sceneNumber: nextNum,
      title: `Adegan ${nextNum}`,
      visualPrompt: `Adegan ${nextNum} lanjutan cerita.`,
      motionInstruction: nextNum % 2 === 0 ? 'pan-right' : 'zoom-in',
      narration: '',
      cameraAngle: 'Medium shot',
      lightingMood: 'Hangat alami',
      durationSec: 4,
      colorHex: '#1E293B',
      transition: 'fade',
    };
    const nextScenes = [...base.scenes, newScene];
    onPlanChange({
      ...base,
      scenes: nextScenes,
      continuityIssues: checkSceneContinuity(nextScenes),
    });
    setInfoMsg(`Adegan ${nextNum} ditambahkan. Pilih atau unggah foto untuk adegan tersebut.`);
  };

  const handleDeleteScene = (idx: number) => {
    if (!activePlan || activePlan.scenes.length <= 1) return;
    const nextScenes = activePlan.scenes
      .filter((_, i) => i !== idx)
      .map((sc, i) => ({ ...sc, sceneNumber: i + 1 }));
    onPlanChange({
      ...activePlan,
      scenes: nextScenes,
      continuityIssues: checkSceneContinuity(nextScenes),
    });
  };

  const handleMoveScene = (fromIdx: number, toIdx: number) => {
    if (!activePlan) return;
    const reordered = reorderScenes(activePlan.scenes, fromIdx, toIdx);
    onPlanChange({
      ...activePlan,
      scenes: reordered,
      continuityIssues: checkSceneContinuity(reordered),
    });
  };

  const updateSceneField = (idx: number, patch: Partial<StoryboardScene>) => {
    if (!activePlan) return;
    const nextScenes = activePlan.scenes.map((sc, i) => (i === idx ? { ...sc, ...patch } : sc));
    onPlanChange({
      ...activePlan,
      scenes: nextScenes,
      continuityIssues: checkSceneContinuity(nextScenes),
    });
  };

  const handleUploadSceneImage = async (sceneIdx: number, file: File | undefined) => {
    if (!file) return;
    setErrorMsg('');
    setUploadingSceneIdx(sceneIdx);
    try {
      const form = new FormData();
      form.append('image', file);
      const res = await fetch('/api/creative/upload-scene-image', {
        method: 'POST',
        body: form,
      });
      const json = (await res.json()) as { imageUrl?: string; error?: string };
      if (!res.ok || !json.imageUrl) {
        throw new Error(json.error || 'Gagal mengunggah foto adegan.');
      }
      updateSceneField(sceneIdx, {
        referenceImageUrl: json.imageUrl,
        referenceId: undefined,
      });
      setInfoMsg(`Foto berhasil dipasang ke Adegan ${sceneIdx + 1}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengunggah foto adegan.');
    } finally {
      setUploadingSceneIdx(null);
    }
  };

  const openPickerForScene = (sceneIdx: number) => {
    setPickerSceneIdx(sceneIdx);
    const currentUrl = activePlan?.scenes[sceneIdx]?.referenceImageUrl;
    const currentRef = references.find((r) => r.imageUrl === currentUrl) || references[0] || null;
    setPickerPreviewRef(currentRef);
  };

  const confirmPickerSelection = () => {
    if (pickerSceneIdx === null || !pickerPreviewRef) return;
    updateSceneField(pickerSceneIdx, {
      referenceImageUrl: pickerPreviewRef.imageUrl,
      referenceId: pickerPreviewRef.id,
    });
    setInfoMsg(`"${pickerPreviewRef.name}" dipasang ke Adegan ${pickerSceneIdx + 1}.`);
    setPickerSceneIdx(null);
  };

  const handleGenerateVoice = async (textOverride?: string) => {
    const text = (textOverride ?? customVoiceText ?? activePlan?.narrationScript ?? '').trim();
    if (!text) {
      setErrorMsg('Tuliskan naskah narasi atau buat storyboard terlebih dahulu.');
      return;
    }
    setErrorMsg('');
    setInfoMsg('');
    setVoicing(true);
    try {
      const res = await fetch('/api/creative/voice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text,
          voiceName,
          style: activePlan?.mood || 'Hangat dan jelas',
          dualSpeaker,
        }),
      });
      const json = (await res.json()) as { audioUrl?: string; asset?: DownloadAsset; error?: string };
      if (!res.ok || !json.audioUrl) {
        throw new Error(json.error || 'Gagal membuat suara narasi.');
      }
      onAudioUrlChange(json.audioUrl);
      if (json.asset) onAssetSaved(json.asset);
      setInfoMsg('Audio narasi WAV selesai dibuat dan siap dipakai di video.');
      onRefreshBootstrap();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghasilkan audio narasi.');
    } finally {
      setVoicing(false);
    }
  };

  const handleRenderVideo = async () => {
    const scenesToRender: StoryboardScene[] = activePlan?.scenes?.length
      ? activePlan.scenes
      : [
          {
            id: 'quick_1',
            sceneNumber: 1,
            title: 'Adegan Utama',
            visualPrompt: prompt || 'Karya APOCAL STUDIO',
            motionInstruction: 'zoom-in',
            narration: prompt || 'Dibuat di APOCAL STUDIO',
            cameraAngle: 'Medium',
            lightingMood: 'Hangat',
            durationSec: 4,
            colorHex: '#1E293B',
            referenceId: selectedRefId || references[0]?.id,
            referenceImageUrl:
              references.find((r) => r.id === selectedRefId)?.imageUrl || references[0]?.imageUrl,
            transition: 'fade',
          },
        ];

    setErrorMsg('');
    setInfoMsg('');
    setRendering(true);
    try {
      const res = await fetch('/api/creative/render-video', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: activePlan?.title || 'Video Kreatif',
          scenes: scenesToRender,
          aspectRatio: activePlan?.targetFormat || aspectRatio,
          voiceAudioUrl: audioUrl || undefined,
          includeAmbientMusic,
        }),
      });
      const json = (await res.json()) as { videoUrl?: string; asset?: DownloadAsset; error?: string };
      if (!res.ok || !json.videoUrl) {
        throw new Error(json.error || 'Gagal merender video MP4.');
      }
      onRenderedVideoUrlChange(json.videoUrl);
      setEditorSourceUrl(json.videoUrl);
      if (json.asset) onAssetSaved(json.asset);
      setInfoMsg('Video MP4 Ken Burns selesai dirender dan tervalidasi! Putar pratinjau di bawah atau unduh hasilnya.');
      onRefreshBootstrap();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal merender video.');
    } finally {
      setRendering(false);
    }
  };

  const handleEditVideo = async () => {
    if (!editorFile && !editorSourceUrl) {
      setErrorMsg('Pilih video hasil studio atau unggah berkas MP4 untuk disunting.');
      return;
    }
    setErrorMsg('');
    setInfoMsg('');
    setEditorProcessing(true);
    try {
      let res: Response;
      if (editorFile) {
        const form = new FormData();
        form.append('video', editorFile);
        form.append('startSec', String(editorStart));
        form.append('endSec', String(editorEnd));
        form.append('aspectRatio', editorAspect);
        form.append('titleOverlay', editorTitleOverlay);
        res = await fetch('/api/creative/edit-video', { method: 'POST', body: form });
      } else {
        res = await fetch('/api/creative/edit-video', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            videoUrl: editorSourceUrl,
            startSec: editorStart,
            endSec: editorEnd,
            aspectRatio: editorAspect,
            titleOverlay: editorTitleOverlay,
          }),
        });
      }
      const json = (await res.json()) as { videoUrl?: string; asset?: DownloadAsset; error?: string };
      if (!res.ok || !json.videoUrl) {
        throw new Error(json.error || 'Gagal menyunting video.');
      }
      setEditorResultUrl(json.videoUrl);
      if (json.asset) onAssetSaved(json.asset);
      setInfoMsg('Video hasil suntingan selesai diproses dan masuk ke Pusat Unduhan.');
      onRefreshBootstrap();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyunting video.');
    } finally {
      setEditorProcessing(false);
    }
  };

  const handleTranscribeUpload = async (file: File | undefined) => {
    if (!file) return;
    setErrorMsg('');
    setTranscribing(true);
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await fetch('/api/creative/transcribe', { method: 'POST', body: form });
      const json = (await res.json()) as { transcript?: string; error?: string };
      if (!res.ok || !json.transcript) {
        throw new Error(json.error || 'Gagal mentranskripsi berkas.');
      }
      setTranscriptResult(json.transcript);
      setInfoMsg('Transkrip audio berhasil dibuat.');
      onRefreshBootstrap();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mentranskripsi audio.');
    } finally {
      setTranscribing(false);
    }
  };

  const handlePaidFeatureCall = async (endpoint: '/api/creative/generate-image' | '/api/creative/generate-music') => {
    if (!paidPrompt.trim()) {
      setPaidNotice('Tuliskan deskripsi terlebih dahulu.');
      return;
    }
    setPaidNotice('');
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: paidPrompt.trim(), aspectRatio }),
      });
      const json = (await res.json()) as { imageUrl?: string; audioUrl?: string; error?: string };
      if (!res.ok) {
        setPaidNotice(json.error || 'Diblokir oleh Cost Guard.');
        return;
      }
      setPaidResultUrl(json.imageUrl || json.audioUrl || '');
      onRefreshBootstrap();
    } catch (err) {
      setPaidNotice(err instanceof Error ? err.message : 'Permintaan gagal.');
    }
  };

  const pickerScene = pickerSceneIdx !== null ? activePlan?.scenes[pickerSceneIdx] : undefined;
  const pickerAiMatches = pickerScene
    ? matchReferencesForPrompt(`${prompt} ${pickerScene.title} ${pickerScene.visualPrompt}`, references)
    : [];
  const previewScene = previewSceneIdx !== null ? activePlan?.scenes[previewSceneIdx] : undefined;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left Column: Simple 3-Step Creation Brief */}
      <section className="lg:col-span-5 bg-white border border-[#E5E5E0] rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-[#141413]">1. Ceritakan Ide Anda</h2>
            <p className="text-xs text-[#5C5C57] mt-0.5">
              Sutradara AI menyusun adegan, naskah, suara, dan video secara otomatis.
            </p>
          </div>
          <StatusTag status={costGuard.geminiKeyConfigured ? 'WORKING' : 'NEEDS_CONFIGURATION'} />
        </div>

        <div className="space-y-2.5">
          <label htmlFor="creative-prompt" className="sr-only">
            Deskripsi ide konten
          </label>
          <textarea
            id="creative-prompt"
            rows={4}
            value={prompt}
            onChange={(e) => onPromptChange(e.target.value)}
            placeholder="Contoh: Buatkan video 30 detik tentang suasana kedai kopi pagi di Jakarta dengan nada hangat dan santai..."
            className="w-full p-3.5 text-sm leading-relaxed bg-[#F7F7F5] border border-[#D8D8D2] rounded-xl focus:outline-none focus:border-[#D94826] resize-none"
          />

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleStartSpeechDictation}
              className={`inline-flex items-center gap-1.5 px-3 min-h-[44px] text-xs font-medium rounded-xl border transition-colors ${
                listeningMic
                  ? 'border-[#D94826] bg-[#D94826]/10 text-[#D94826]'
                  : 'border-[#E5E5E0] bg-white text-[#5C5C57] hover:text-[#141413]'
              }`}
            >
              {listeningMic ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              <span>{listeningMic ? 'Mendengarkan...' : 'Dikte Suara'}</span>
            </button>

            <button
              type="button"
              disabled={enhancing}
              onClick={handleEnhancePrompt}
              className="inline-flex items-center gap-1.5 px-3 min-h-[44px] text-xs font-medium rounded-xl border border-[#E5E5E0] bg-white text-[#141413] hover:bg-[#F7F7F5] transition-colors disabled:opacity-50"
            >
              <Wand2 className="w-3.5 h-3.5 text-[#D94826]" />
              <span>{enhancing ? 'Memperjelas...' : 'Perjelas Prompt (AI)'}</span>
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {STARTER_IDEAS.map((idea) => (
              <button
                key={idea.label}
                type="button"
                onClick={() => {
                  onPromptChange(idea.prompt);
                  setSelectedRefId(idea.refId);
                }}
                className="px-2.5 min-h-[36px] text-xs font-medium bg-[#F7F7F5] hover:bg-[#ECECE7] text-[#141413] rounded-lg transition-colors whitespace-nowrap"
              >
                {idea.label}
              </button>
            ))}
          </div>
        </div>

        {/* Step 2: Optional Visual Reference */}
        <div className="space-y-2 pt-2 border-t border-[#ECECE7]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#141413]">2. Referensi Karakter / Produk (Opsional)</span>
            <button
              type="button"
              onClick={() => onNavigateTab('library')}
              className="text-xs font-medium text-[#D94826] hover:underline min-h-[36px] px-1 whitespace-nowrap shrink-0"
            >
              Kelola Pustaka
            </button>
          </div>
          <div className="flex gap-2 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setSelectedRefId('')}
              className={`shrink-0 min-h-[44px] px-3 rounded-xl border text-xs font-medium transition-colors whitespace-nowrap ${
                selectedRefId === ''
                  ? 'border-[#141413] bg-[#141413] text-white'
                  : 'border-[#E5E5E0] bg-white text-[#5C5C57]'
              }`}
            >
              Otomatis Cocokkan
            </button>
            {references.map((ref) => (
              <button
                key={ref.id}
                type="button"
                onClick={() => setSelectedRefId(ref.id)}
                className={`shrink-0 min-h-[44px] inline-flex items-center gap-2 pr-3 pl-1.5 py-1 rounded-xl border text-xs font-medium transition-colors whitespace-nowrap ${
                  selectedRefId === ref.id
                    ? 'border-[#D94826] bg-[#D94826]/10 text-[#141413]'
                    : 'border-[#E5E5E0] bg-white text-[#5C5C57] hover:text-[#141413]'
                }`}
              >
                <img
                  src={ref.imageUrl}
                  alt={ref.name}
                  referrerPolicy="no-referrer"
                  className="w-7 h-7 rounded-lg object-cover object-top bg-[#EFECE6]"
                />
                <span>{ref.name}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Hidden Advanced Settings Toggle */}
        <div className="pt-1">
          <button
            type="button"
            aria-expanded={showAdvanced}
            onClick={() => setShowAdvanced(!showAdvanced)}
            className="w-full flex items-center justify-between min-h-[44px] px-3 rounded-xl bg-[#F7F7F5] text-xs font-medium text-[#5C5C57] hover:text-[#141413] transition-colors"
          >
            <span className="inline-flex items-center gap-2">
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Pengaturan Lanjutan</span>
            </span>
            {showAdvanced ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>

          {showAdvanced && (
            <div className="mt-3 p-3.5 rounded-xl bg-[#F7F7F5] border border-[#E5E5E0] space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="adv-aspect" className="block text-[#5C5C57] mb-1">
                    Format Video
                  </label>
                  <select
                    id="adv-aspect"
                    value={aspectRatio}
                    onChange={(e) => setAspectRatio(e.target.value as AspectRatioOption)}
                    className="w-full min-h-[40px] px-2.5 bg-white border border-[#D8D8D2] rounded-lg"
                  >
                    <option value="9:16">Vertikal 9:16 (Reels/TikTok)</option>
                    <option value="16:9">Lanskap 16:9 (YouTube)</option>
                    <option value="1:1">Persegi 1:1 (Feed)</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="adv-scenes" className="block text-[#5C5C57] mb-1">
                    Jumlah Adegan
                  </label>
                  <select
                    id="adv-scenes"
                    value={sceneCount}
                    onChange={(e) => setSceneCount(Number(e.target.value))}
                    className="w-full min-h-[40px] px-2.5 bg-white border border-[#D8D8D2] rounded-lg"
                  >
                    <option value={2}>2 Adegan (~8 detik)</option>
                    <option value={3}>3 Adegan (~12 detik)</option>
                    <option value={4}>4 Adegan (~16 detik)</option>
                    <option value={5}>5 Adegan (~20 detik)</option>
                    <option value={6}>6 Adegan (~24 detik)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="adv-voice" className="block text-[#5C5C57] mb-1">
                    Karakter Suara AI
                  </label>
                  <select
                    id="adv-voice"
                    value={voiceName}
                    onChange={(e) => setVoiceName(e.target.value as typeof voiceName)}
                    className="w-full min-h-[40px] px-2.5 bg-white border border-[#D8D8D2] rounded-lg"
                  >
                    <option value="Kore">Kore (Jelas & Ramah)</option>
                    <option value="Puck">Puck (Ceria & Enerjik)</option>
                    <option value="Charon">Charon (Berwibawa)</option>
                    <option value="Fenrir">Fenrir (Hangat Dalam)</option>
                    <option value="Zephyr">Zephyr (Ringan Santai)</option>
                  </select>
                </div>
                <div className="flex flex-col justify-end gap-2">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeAmbientMusic}
                      onChange={(e) => setIncludeAmbientMusic(e.target.checked)}
                      className="w-4 h-4 accent-[#D94826]"
                    />
                    <span>Musik latar lembut</span>
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={dualSpeaker}
                      onChange={(e) => setDualSpeaker(e.target.checked)}
                      className="w-4 h-4 accent-[#D94826]"
                    />
                    <span>Mode Podcast (2 suara)</span>
                  </label>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Step 3: Single Primary Action */}
        <button
          type="button"
          disabled={planning}
          onClick={handleCreatePlan}
          className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-6 py-3 bg-[#D94826] hover:bg-[#BF3B1C] active:scale-[0.99] text-white font-semibold text-sm rounded-xl transition-all disabled:opacity-60"
        >
          <Sparkles className="w-4 h-4" />
          <span>{planning ? 'Sedang Merancang Produksi...' : 'Buat Sekarang'}</span>
        </button>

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

      {/* Right Column: Review Results & Sub-Studios */}
      <section className="lg:col-span-7 bg-white border border-[#E5E5E0] rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="border-b border-[#E5E5E0] pb-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 bg-[#F7F7F5] rounded-xl">
            <button
              type="button"
              onClick={() => onSubTabChange('storyboard')}
              className={`inline-flex items-center justify-center gap-1.5 px-2.5 min-h-[40px] rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                subTab === 'storyboard' ? 'bg-white text-[#141413] shadow-sm' : 'text-[#5C5C57] hover:text-[#141413]'
              }`}
            >
              <Clapperboard className="w-3.5 h-3.5 shrink-0" />
              <span>Storyboard</span>
            </button>
            <button
              type="button"
              onClick={() => onSubTabChange('audio')}
              className={`inline-flex items-center justify-center gap-1.5 px-2.5 min-h-[40px] rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                subTab === 'audio' ? 'bg-white text-[#141413] shadow-sm' : 'text-[#5C5C57] hover:text-[#141413]'
              }`}
            >
              <Volume2 className="w-3.5 h-3.5 shrink-0" />
              <span>Suara & Musik</span>
            </button>
            <button
              type="button"
              onClick={() => onSubTabChange('image')}
              className={`inline-flex items-center justify-center gap-1.5 px-2.5 min-h-[40px] rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                subTab === 'image' ? 'bg-white text-[#141413] shadow-sm' : 'text-[#5C5C57] hover:text-[#141413]'
              }`}
            >
              <ImageIcon className="w-3.5 h-3.5 shrink-0" />
              <span>Gambar</span>
            </button>
            <button
              type="button"
              onClick={() => onSubTabChange('editor')}
              className={`inline-flex items-center justify-center gap-1.5 px-2.5 min-h-[40px] rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                subTab === 'editor' ? 'bg-white text-[#141413] shadow-sm' : 'text-[#5C5C57] hover:text-[#141413]'
              }`}
            >
              <Scissors className="w-3.5 h-3.5 shrink-0" />
              <span>Editor Video</span>
            </button>
          </div>
        </div>

        {/* Sub-tab 1: Storyboard & Multi-Scene Ken Burns Video Render */}
        {subTab === 'storyboard' && (
          <div className="space-y-4">
            {!activePlan ? (
              <div className="p-5 rounded-2xl bg-[#F7F7F5] space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
                  <div className="sm:col-span-5 overflow-hidden rounded-xl">
                    <img
                      src={references[0]?.imageUrl || '/src/assets/images/preset_coffee_jakarta_1796001770380.jpg'}
                      alt="Pratinjau Studio Kreatif"
                      referrerPolicy="no-referrer"
                      className="w-full h-44 object-cover object-top"
                    />
                  </div>
                  <div className="sm:col-span-7 space-y-2.5">
                    <h3 className="text-base font-semibold text-[#141413]">
                      Siap Merancang Konten Pertama Anda
                    </h3>
                    <p className="text-xs text-[#5C5C57] leading-relaxed">
                      Ketik ide lalu tekan <strong className="text-[#141413]">Buat Sekarang</strong> untuk menyusun adegan otomatis dengan AI, atau susun sendiri video multi-adegan dari foto milik Anda.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={ensureEditablePlan}
                        className="inline-flex items-center gap-1.5 px-3.5 min-h-[44px] bg-[#141413] text-white text-xs font-semibold rounded-xl hover:bg-[#2C2C29] transition-colors"
                      >
                        <Plus className="w-4 h-4" />
                        <span>Susun Storyboard Foto Manual</span>
                      </button>
                      <button
                        type="button"
                        disabled={rendering}
                        onClick={handleRenderVideo}
                        className="inline-flex items-center gap-1.5 px-3.5 min-h-[44px] bg-white border border-[#D8D8D2] text-[#141413] text-xs font-medium rounded-xl hover:bg-[#ECECE7] transition-colors disabled:opacity-50"
                      >
                        <Film className="w-4 h-4" />
                        <span>{rendering ? 'Merender...' : 'Render Cepat Ken Burns'}</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-semibold text-[#141413]">{activePlan.title}</h3>
                      <StatusTag status={activePlan.capabilityStatus} />
                    </div>
                    <p className="text-xs text-[#5C5C57] mt-1">{activePlan.summary}</p>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#5C5C57] mt-1.5">
                      <span>Suasana: {activePlan.mood}</span>
                      <span aria-hidden="true">·</span>
                      <span>Format {activePlan.targetFormat}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{activePlan.scenes.length} adegan</span>
                    </div>
                  </div>
                </div>

                {/* Smart Revision Bar */}
                <div className="p-3 rounded-xl bg-[#F7F7F5] space-y-2">
                  <label htmlFor="smart-revision-input" className="block text-xs font-semibold text-[#141413]">
                    Revisi Cerdas Adegan (AI)
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      id="smart-revision-input"
                      type="text"
                      value={revisionInput}
                      onChange={(e) => setRevisionInput(e.target.value)}
                      placeholder="Contoh: Buat narasi lebih santai dan ubah adegan 2 menjadi pan ke kanan..."
                      className="flex-1 min-h-[40px] px-3 text-xs bg-white border border-[#D8D8D2] rounded-lg"
                    />
                    <button
                      type="button"
                      disabled={revising}
                      onClick={handleRevisePlan}
                      className="min-h-[40px] px-3.5 inline-flex items-center justify-center gap-1.5 text-xs font-semibold bg-[#141413] text-white rounded-lg hover:bg-[#2C2C29] disabled:opacity-50 whitespace-nowrap"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${revising ? 'animate-spin' : ''}`} />
                      <span>{revising ? 'Merevisi...' : 'Terapkan Revisi'}</span>
                    </button>
                  </div>
                </div>

                {/* Hook & Caption Suggestions */}
                <div className="p-3.5 rounded-xl bg-[#F7F7F5] space-y-1.5 text-xs">
                  <p>
                    <span className="font-semibold text-[#141413]">Saran Hook 3 Detik: </span>
                    <span className="text-[#5C5C57]">{activePlan.hookSuggestion}</span>
                  </p>
                  <p>
                    <span className="font-semibold text-[#141413]">Saran Caption: </span>
                    <span className="text-[#5C5C57]">
                      {activePlan.captionSuggestion} {activePlan.hashtags.join(' ')}
                    </span>
                  </p>
                  <p>
                    <span className="font-semibold text-[#141413]">Arah Musik: </span>
                    <span className="text-[#5C5C57]">{activePlan.musicDirection}</span>
                  </p>
                </div>

                {/* Scene Continuity & Visual Quality Check */}
                {activePlan.continuityIssues.length > 0 && (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1">
                    <p className="font-semibold">Pemeriksaan Kontinuitas Adegan</p>
                    {activePlan.continuityIssues.map((issue, idx) => (
                      <p key={idx}>
                        Adegan {issue.sceneNumber}: {issue.message} ({issue.suggestion})
                      </p>
                    ))}
                  </div>
                )}

                {/* Editable Multi-Scene Storyboard (Phase 3 Full Requirements) */}
                <div className="space-y-3">
                  {activePlan.scenes.map((scene, idx) => (
                    <div
                      key={scene.id}
                      className="p-3.5 rounded-xl border border-[#E5E5E0] bg-white grid grid-cols-1 sm:grid-cols-12 gap-3.5 items-start"
                    >
                      {/* Scene Image & Controls */}
                      <div className="sm:col-span-4 space-y-2">
                        <div className="relative group">
                          {scene.referenceImageUrl ? (
                            <button
                              type="button"
                              onClick={() => setPreviewSceneIdx(idx)}
                              className="w-full block text-left rounded-lg overflow-hidden border border-[#E5E5E0] focus:outline-none focus:ring-2 focus:ring-[#D94826]"
                              aria-label={`Pratinjau gambar Adegan ${scene.sceneNumber}`}
                            >
                              <img
                                src={scene.referenceImageUrl}
                                alt={scene.title}
                                referrerPolicy="no-referrer"
                                className="w-full h-32 object-cover object-top bg-[#EFECE6]"
                              />
                            </button>
                          ) : (
                            <div
                              className="w-full h-32 rounded-lg flex flex-col items-center justify-center text-white text-xs font-medium px-3 text-center gap-1"
                              style={{ backgroundColor: scene.colorHex || '#1E293B' }}
                            >
                              <span>Belum Ada Foto</span>
                              <span className="text-[11px] opacity-80">Kartu warna studio</span>
                            </div>
                          )}
                        </div>

                        {/* Per-Scene Image Action Buttons */}
                        <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                          <label className="min-h-[36px] inline-flex items-center justify-center gap-1 px-2 bg-[#141413] text-white font-medium rounded-lg cursor-pointer hover:bg-[#2C2C29] whitespace-nowrap">
                            <Upload className="w-3 h-3 shrink-0" />
                            <span>
                              {uploadingSceneIdx === idx
                                ? 'Mengunggah...'
                                : scene.referenceImageUrl
                                ? 'Ganti Foto'
                                : 'Unggah Foto'}
                            </span>
                            <input
                              type="file"
                              accept="image/png,image/jpeg,image/webp"
                              className="hidden"
                              onChange={(e) => {
                                handleUploadSceneImage(idx, e.target.files?.[0]);
                                e.target.value = '';
                              }}
                            />
                          </label>

                          <button
                            type="button"
                            onClick={() => openPickerForScene(idx)}
                            className="min-h-[36px] inline-flex items-center justify-center gap-1 px-2 bg-[#F7F7F5] border border-[#D8D8D2] text-[#141413] font-medium rounded-lg hover:bg-[#ECECE7] whitespace-nowrap"
                          >
                            <ImageIcon className="w-3 h-3 shrink-0" />
                            <span>Pustaka / AI</span>
                          </button>

                          {scene.referenceImageUrl && (
                            <>
                              <button
                                type="button"
                                onClick={() => setPreviewSceneIdx(idx)}
                                className="min-h-[36px] inline-flex items-center justify-center gap-1 px-2 bg-[#F7F7F5] text-[#141413] font-medium rounded-lg hover:bg-[#ECECE7] whitespace-nowrap"
                              >
                                <Eye className="w-3 h-3 shrink-0" />
                                <span>Pratinjau</span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  updateSceneField(idx, {
                                    referenceImageUrl: undefined,
                                    referenceId: undefined,
                                  })
                                }
                                className="min-h-[36px] inline-flex items-center justify-center gap-1 px-2 bg-rose-50 text-rose-700 font-medium rounded-lg hover:bg-rose-100 whitespace-nowrap"
                              >
                                <Trash2 className="w-3 h-3 shrink-0" />
                                <span>Hapus Foto</span>
                              </button>
                            </>
                          )}
                        </div>
                      </div>

                      {/* Scene Metadata, Order, Duration, Motion & Prompts */}
                      <div className="sm:col-span-8 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <input
                            type="text"
                            aria-label={`Judul adegan ${scene.sceneNumber}`}
                            value={scene.title}
                            onChange={(e) => updateSceneField(idx, { title: e.target.value })}
                            className="flex-1 min-w-[140px] min-h-[36px] px-2.5 text-xs font-semibold text-[#141413] bg-[#F7F7F5] border border-[#E5E5E0] rounded-lg"
                          />
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={idx === 0}
                              aria-label={`Pindah adegan ${scene.sceneNumber} ke atas`}
                              onClick={() => handleMoveScene(idx, idx - 1)}
                              className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center bg-[#F7F7F5] border border-[#E5E5E0] rounded-lg text-[#141413] disabled:opacity-35"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === activePlan.scenes.length - 1}
                              aria-label={`Pindah adegan ${scene.sceneNumber} ke bawah`}
                              onClick={() => handleMoveScene(idx, idx + 1)}
                              className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center bg-[#F7F7F5] border border-[#E5E5E0] rounded-lg text-[#141413] disabled:opacity-35"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            {activePlan.scenes.length > 1 && (
                              <button
                                type="button"
                                aria-label={`Hapus adegan ${scene.sceneNumber}`}
                                onClick={() => handleDeleteScene(idx)}
                                className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center bg-rose-50 text-rose-700 rounded-lg hover:bg-rose-100"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="grid grid-cols-3 gap-2 text-xs">
                          <label className="space-y-1">
                            <span className="block text-[11px] text-[#5C5C57]">Durasi (detik)</span>
                            <input
                              type="number"
                              min={2}
                              max={12}
                              value={scene.durationSec}
                              onChange={(e) =>
                                updateSceneField(idx, {
                                  durationSec: Math.max(2, Math.min(12, Number(e.target.value) || 4)),
                                })
                              }
                              className="w-full min-h-[36px] px-2 bg-[#F7F7F5] border border-[#D8D8D2] rounded-lg font-mono tabular-nums"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="block text-[11px] text-[#5C5C57]">Gerakan Kamera</span>
                            <select
                              value={scene.motionInstruction || 'zoom-in'}
                              onChange={(e) =>
                                updateSceneField(idx, {
                                  motionInstruction: e.target.value as MotionInstruction,
                                })
                              }
                              className="w-full min-h-[36px] px-2 bg-[#F7F7F5] border border-[#D8D8D2] rounded-lg"
                            >
                              {MOTION_OPTIONS.map((m) => (
                                <option key={m.value} value={m.value}>
                                  {m.label}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="space-y-1">
                            <span className="block text-[11px] text-[#5C5C57]">Transisi</span>
                            <select
                              value={scene.transition}
                              onChange={(e) =>
                                updateSceneField(idx, {
                                  transition: e.target.value as StoryboardScene['transition'],
                                })
                              }
                              className="w-full min-h-[36px] px-2 bg-[#F7F7F5] border border-[#D8D8D2] rounded-lg"
                            >
                              <option value="fade">Fade Halus</option>
                              <option value="cut">Potong Langsung</option>
                              <option value="zoom">Zoom</option>
                            </select>
                          </label>
                        </div>

                        <div>
                          <label className="block text-[11px] font-medium text-[#5C5C57] mb-1">
                            Deskripsi Visual & Arahan Adegan
                          </label>
                          <textarea
                            rows={2}
                            value={scene.visualPrompt}
                            onChange={(e) => updateSceneField(idx, { visualPrompt: e.target.value })}
                            className="w-full p-2 text-xs bg-[#F7F7F5] border border-[#D8D8D2] rounded-lg resize-none"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-medium text-[#5C5C57] mb-1">
                            Teks Narasi & Subtitle Adegan
                          </label>
                          <input
                            type="text"
                            value={scene.narration}
                            onChange={(e) => updateSceneField(idx, { narration: e.target.value })}
                            className="w-full min-h-[38px] px-3 text-xs bg-[#F7F7F5] border border-[#D8D8D2] rounded-lg"
                          />
                        </div>
                      </div>
                    </div>
                  ))}

                  <button
                    type="button"
                    onClick={handleAddScene}
                    className="w-full min-h-[42px] inline-flex items-center justify-center gap-1.5 text-xs font-medium text-[#141413] bg-[#F7F7F5] hover:bg-[#ECECE7] border border-dashed border-[#C8C8C2] rounded-xl transition-colors"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Tambah Adegan Baru</span>
                  </button>
                </div>

                {/* Honest Distinction: Ken Burns FFmpeg vs Paid Generative AI Video */}
                <div className="p-3 rounded-xl bg-[#F7F7F5] text-xs text-[#5C5C57] flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-semibold text-[#141413]">Mesin Render Aktif: </span>
                    <span>Ken Burns (Animasi gerak kamera pada foto diam via FFmpeg lokal — gratis).</span>
                  </div>
                  <StatusTag status="WORKING" />
                </div>

                {/* Quick Action Bar: Voice + Video Render */}
                <div className="flex flex-wrap gap-2.5 pt-1">
                  <button
                    type="button"
                    disabled={voicing}
                    onClick={() => handleGenerateVoice(activePlan.narrationScript)}
                    className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 px-4 text-xs font-semibold bg-white border border-[#141413] text-[#141413] rounded-xl hover:bg-[#F2F2EE] transition-colors disabled:opacity-50"
                  >
                    <Volume2 className="w-4 h-4" />
                    <span>{voicing ? 'Membuat Suara AI...' : 'Buat Suara Narasi AI'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={rendering}
                    onClick={handleRenderVideo}
                    className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 px-4 text-xs font-semibold bg-[#141413] text-white rounded-xl hover:bg-[#2C2C29] transition-colors disabled:opacity-50"
                  >
                    <Film className="w-4 h-4" />
                    <span>{rendering ? 'Merender Video MP4...' : 'Render Video Ken Burns (MP4)'}</span>
                  </button>
                </div>
              </div>
            )}

            {/* Rendered Audio & Video Output Previews */}
            {audioUrl && (
              <div className="p-3.5 rounded-xl bg-[#F7F7F5] border border-[#E5E5E0] space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#141413]">Audio Narasi Siap Dipakai</span>
                  <a
                    href={`${audioUrl}?download=1`}
                    download
                    className="inline-flex items-center gap-1 text-[#D94826] font-medium hover:underline"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Unduh WAV</span>
                  </a>
                </div>
                <audio controls src={audioUrl} className="w-full h-10" />
              </div>
            )}

            {renderedVideoUrl && (
              <div className="p-4 rounded-2xl bg-[#141413] text-white space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Play className="w-4 h-4 text-[#D94826]" />
                    <span className="text-sm font-semibold">Pratinjau Video Hasil Render</span>
                  </div>
                  <a
                    href={`${renderedVideoUrl}?download=1`}
                    download
                    className="inline-flex items-center gap-1.5 px-3 min-h-[40px] rounded-xl bg-[#D94826] text-white text-xs font-medium hover:bg-[#BF3B1C] transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Unduh MP4</span>
                  </a>
                </div>
                <video
                  controls
                  src={renderedVideoUrl}
                  className="w-full max-h-[380px] rounded-xl bg-black"
                />
              </div>
            )}
          </div>
        )}

        {/* Sub-tab 2: Voice, Speech Recognition, Music & Paid Adapters */}
        {subTab === 'audio' && (
          <div className="space-y-5">
            {/* TTS Voice & Narration */}
            <div className="space-y-3 pb-4 border-b border-[#E5E5E0]">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[#141413]">Suara & Narasi AI (TTS)</h3>
                <StatusTag status={costGuard.geminiKeyConfigured ? 'WORKING' : 'NEEDS_CONFIGURATION'} />
              </div>
              <textarea
                rows={3}
                value={customVoiceText || activePlan?.narrationScript || ''}
                onChange={(e) => setCustomVoiceText(e.target.value)}
                placeholder="Masukkan naskah yang ingin dibacakan oleh narator AI..."
                className="w-full p-3 text-sm bg-[#F7F7F5] border border-[#D8D8D2] rounded-xl focus:outline-none focus:border-[#D94826]"
              />
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={voicing}
                  onClick={() => handleGenerateVoice(customVoiceText || activePlan?.narrationScript)}
                  className="min-h-[44px] inline-flex items-center gap-2 px-4 text-xs font-semibold bg-[#141413] text-white rounded-xl hover:bg-[#2C2C29] disabled:opacity-50"
                >
                  <Volume2 className="w-4 h-4" />
                  <span>{voicing ? 'Menghasilkan Audio...' : 'Hasilkan Audio Narasi WAV'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const txt = (customVoiceText || activePlan?.narrationScript || '').trim();
                    if (!txt || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
                    window.speechSynthesis.cancel();
                    const utt = new SpeechSynthesisUtterance(txt);
                    utt.lang = 'id-ID';
                    window.speechSynthesis.speak(utt);
                  }}
                  className="min-h-[44px] inline-flex items-center gap-2 px-4 text-xs font-medium bg-[#F7F7F5] border border-[#D8D8D2] text-[#141413] rounded-xl hover:bg-[#ECECE7]"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>Pratinjau Suara Browser</span>
                </button>
              </div>
              {audioUrl && <audio controls src={audioUrl} className="w-full h-10 mt-2" />}
            </div>

            {/* Speech Recognition (File Transcribe) */}
            <div className="space-y-3 pb-4 border-b border-[#E5E5E0]">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[#141413]">Pengenalan Ucapan (Transkrip Berkas)</h3>
                <StatusTag status={costGuard.geminiKeyConfigured ? 'WORKING' : 'NEEDS_CONFIGURATION'} />
              </div>
              <p className="text-xs text-[#5C5C57]">
                Unggah rekaman suara atau video untuk diubah menjadi teks menggunakan Gemini 3.5 Transcribe.
              </p>
              <label className="inline-flex items-center gap-2 px-4 min-h-[44px] text-xs font-medium bg-[#F7F7F5] border border-[#D8D8D2] rounded-xl cursor-pointer hover:bg-[#ECECE7]">
                <Mic className="w-4 h-4" />
                <span>{transcribing ? 'Mentranskripsi...' : 'Pilih Audio / Video (MP3, WAV, MP4)'}</span>
                <input
                  type="file"
                  accept="audio/*,video/*"
                  className="hidden"
                  onChange={(e) => handleTranscribeUpload(e.target.files?.[0])}
                />
              </label>
              {transcriptResult && (
                <div className="p-3 rounded-xl bg-[#F7F7F5] text-xs text-[#141413] whitespace-pre-wrap">
                  {transcriptResult}
                </div>
              )}
            </div>

            {/* Gated Paid AI Music & Video Generators */}
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Music className="w-4 h-4 text-[#5C5C57]" />
                  <h3 className="text-sm font-semibold text-[#141413]">Generator Musik & Video Generatif AI (Opsional Berbayar)</h3>
                </div>
                <StatusTag status={costGuard.allowPaidModels ? 'WORKING' : 'NEEDS_CONFIGURATION'} />
              </div>
              <p className="text-xs text-[#5C5C57]">
                Generator musik Lyria dan video generatif AI memerlukan izin API berbayar. Secara bawaan Cost Guard menahannya agar biaya tetap Rp 0.
              </p>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={paidPrompt}
                  onChange={(e) => setPaidPrompt(e.target.value)}
                  placeholder="Contoh: Musik akustik pagi ceria..."
                  className="flex-1 min-h-[44px] px-3 text-xs bg-[#F7F7F5] border border-[#D8D8D2] rounded-xl"
                />
                <button
                  type="button"
                  onClick={() => handlePaidFeatureCall('/api/creative/generate-music')}
                  className="min-h-[44px] px-4 text-xs font-medium bg-white border border-[#D8D8D2] rounded-xl hover:bg-[#F2F2EE] whitespace-nowrap"
                >
                  Coba Lyria Music
                </button>
              </div>
              {paidNotice && (
                <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 p-2.5 rounded-xl">
                  {paidNotice}{' '}
                  <button
                    type="button"
                    onClick={() => onNavigateTab('control')}
                    className="underline font-semibold"
                  >
                    Buka Kontrol & Biaya
                  </button>
                </p>
              )}
              {paidResultUrl && <audio controls src={paidResultUrl} className="w-full h-10" />}
            </div>
          </div>
        )}

        {/* Sub-tab 3: Canvas Image Editor + Cost-Guarded AI Image Gen */}
        {subTab === 'image' && (
          <div className="space-y-6">
            <CanvasImageStudio
              references={references}
              initialHeadline={activePlan?.title || ''}
              onAssetSaved={onAssetSaved}
            />

            <div className="pt-4 border-t border-[#E5E5E0] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Wand2 className="w-4 h-4 text-[#5C5C57]" />
                  <h4 className="text-sm font-semibold text-[#141413]">Generator Gambar AI (Gemini Image)</h4>
                </div>
                <StatusTag status={costGuard.allowPaidModels ? 'WORKING' : 'NEEDS_CONFIGURATION'} />
              </div>
              <p className="text-xs text-[#5C5C57]">
                Dijaga oleh Cost Guard. Aktifkan persetujuan API berbayar di tab Kontrol jika Anda ingin menggunakan model gambar berbayar.
              </p>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={paidPrompt}
                  onChange={(e) => setPaidPrompt(e.target.value)}
                  placeholder="Deskripsi gambar AI..."
                  className="flex-1 min-h-[44px] px-3 text-xs bg-[#F7F7F5] border border-[#D8D8D2] rounded-xl"
                />
                <button
                  type="button"
                  onClick={() => handlePaidFeatureCall('/api/creative/generate-image')}
                  className="min-h-[44px] px-4 text-xs font-medium bg-white border border-[#D8D8D2] rounded-xl hover:bg-[#F2F2EE] whitespace-nowrap"
                >
                  Buat Gambar AI
                </button>
              </div>
              {paidNotice && <p className="text-xs text-amber-800">{paidNotice}</p>}
            </div>
          </div>
        )}

        {/* Sub-tab 4: Basic Video Editor (Trim + Ratio + Overlay with FFmpeg) */}
        {subTab === 'editor' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#E5E5E0]">
              <div>
                <h3 className="text-base font-semibold text-[#141413]">Editor Video Dasar (FFmpeg Lokal)</h3>
                <p className="text-xs text-[#5C5C57] mt-0.5">
                  Potong durasi video, ubah rasio layar, dan tambahkan teks judul langsung di server lokal.
                </p>
              </div>
              <StatusTag status="WORKING" />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label htmlFor="editor-source-select" className="block font-medium text-[#5C5C57] mb-1">
                  Pilih Video Hasil Studio
                </label>
                <select
                  id="editor-source-select"
                  value={editorSourceUrl}
                  onChange={(e) => {
                    setEditorSourceUrl(e.target.value);
                    setEditorFile(null);
                  }}
                  className="w-full min-h-[42px] px-3 bg-[#F7F7F5] border border-[#D8D8D2] rounded-xl"
                >
                  <option value="">-- Pilih dari hasil studio --</option>
                  {renderedVideoUrl && (
                    <option value={renderedVideoUrl}>Video Render Terbaru</option>
                  )}
                  {videoDownloads.map((asset) => (
                    <option key={asset.id} value={asset.url}>
                      {asset.name} ({asset.sizeLabel})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <span className="block font-medium text-[#5C5C57] mb-1">Atau Unggah Video Sendiri</span>
                <label className="w-full min-h-[42px] px-3 inline-flex items-center justify-between bg-[#F7F7F5] border border-[#D8D8D2] rounded-xl cursor-pointer hover:bg-[#ECECE7]">
                  <span className="truncate text-[#141413]">
                    {editorFile ? editorFile.name : 'Pilih MP4 / WebM / MOV'}
                  </span>
                  <span className="text-[#D94826] font-semibold shrink-0 ml-2">Telusuri</span>
                  <input
                    type="file"
                    accept="video/mp4,video/webm,video/quicktime,video/x-matroska"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0] || null;
                      setEditorFile(f);
                      if (f) setEditorSourceUrl('');
                    }}
                  />
                </label>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3 text-xs">
              <label className="space-y-1">
                <span className="block text-[#5C5C57]">Mulai (detik)</span>
                <input
                  type="number"
                  min={0}
                  step={0.5}
                  value={editorStart}
                  onChange={(e) => setEditorStart(Number(e.target.value))}
                  className="w-full min-h-[40px] px-2.5 bg-[#F7F7F5] border border-[#D8D8D2] rounded-xl font-mono tabular-nums"
                />
              </label>
              <label className="space-y-1">
                <span className="block text-[#5C5C57]">Selesai (detik)</span>
                <input
                  type="number"
                  min={1}
                  step={0.5}
                  value={editorEnd}
                  onChange={(e) => setEditorEnd(Number(e.target.value))}
                  className="w-full min-h-[40px] px-2.5 bg-[#F7F7F5] border border-[#D8D8D2] rounded-xl font-mono tabular-nums"
                />
              </label>
              <label className="space-y-1">
                <span className="block text-[#5C5C57]">Rasio Ekspor</span>
                <select
                  value={editorAspect}
                  onChange={(e) => setEditorAspect(e.target.value as AspectRatioOption)}
                  className="w-full min-h-[40px] px-2.5 bg-[#F7F7F5] border border-[#D8D8D2] rounded-xl"
                >
                  <option value="9:16">9:16 Vertikal</option>
                  <option value="16:9">16:9 Lanskap</option>
                  <option value="1:1">1:1 Persegi</option>
                  <option value="4:3">4:3 Klasik</option>
                </select>
              </label>
            </div>

            <div>
              <label htmlFor="editor-title-overlay" className="block text-xs text-[#5C5C57] mb-1">
                Teks Judul di Video (Opsional)
              </label>
              <input
                id="editor-title-overlay"
                type="text"
                value={editorTitleOverlay}
                onChange={(e) => setEditorTitleOverlay(e.target.value)}
                placeholder="Contoh: Tips Konten Harian"
                className="w-full min-h-[42px] px-3 text-xs bg-[#F7F7F5] border border-[#D8D8D2] rounded-xl"
              />
            </div>

            <button
              type="button"
              disabled={editorProcessing}
              onClick={handleEditVideo}
              className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-5 bg-[#141413] text-white text-xs font-semibold rounded-xl hover:bg-[#2C2C29] disabled:opacity-50"
            >
              <Scissors className="w-4 h-4" />
              <span>{editorProcessing ? 'Memproses Video...' : 'Proses & Ekspor Video Suntingan'}</span>
            </button>

            {editorResultUrl && (
              <div className="p-4 rounded-2xl bg-[#141413] text-white space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold">Hasil Suntingan Siap</span>
                  <a
                    href={`${editorResultUrl}?download=1`}
                    download
                    className="inline-flex items-center gap-1.5 px-3 min-h-[40px] rounded-xl bg-[#D94826] text-white text-xs font-medium hover:bg-[#BF3B1C]"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Unduh MP4</span>
                  </a>
                </div>
                <video controls src={editorResultUrl} className="w-full max-h-[340px] rounded-xl bg-black" />
              </div>
            )}
          </div>
        )}
      </section>

      {/* Modal 1: Selected Scene Image Preview */}
      {previewScene && previewSceneIdx !== null && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Pratinjau Gambar Adegan ${previewScene.sceneNumber}`}
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl max-w-lg w-full overflow-hidden border border-[#E5E5E0] shadow-xl">
            <div className="px-4 py-3 border-b border-[#E5E5E0] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#141413]">
                Pratinjau Foto — Adegan {previewScene.sceneNumber}: {previewScene.title}
              </h3>
              <button
                type="button"
                onClick={() => setPreviewSceneIdx(null)}
                aria-label="Tutup pratinjau"
                className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg hover:bg-[#F7F7F5]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3">
              {previewScene.referenceImageUrl && (
                <img
                  src={previewScene.referenceImageUrl}
                  alt={previewScene.title}
                  className="w-full max-h-[340px] object-contain rounded-xl bg-[#F7F7F5]"
                />
              )}
              <p className="text-xs text-[#5C5C57]">{previewScene.visualPrompt}</p>
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    const idx = previewSceneIdx;
                    setPreviewSceneIdx(null);
                    openPickerForScene(idx);
                  }}
                  className="flex-1 min-h-[42px] px-3 text-xs font-semibold bg-[#141413] text-white rounded-xl"
                >
                  Ganti dari Pustaka / AI
                </button>
                <button
                  type="button"
                  onClick={() => {
                    updateSceneField(previewSceneIdx, {
                      referenceImageUrl: undefined,
                      referenceId: undefined,
                    });
                    setPreviewSceneIdx(null);
                  }}
                  className="min-h-[42px] px-3 text-xs font-semibold bg-rose-50 text-rose-700 rounded-xl"
                >
                  Hapus Foto
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal 2: Reference Library & AI Recommendations Picker (Preview separated from "Gunakan Foto Ini") */}
      {pickerSceneIdx !== null && pickerScene && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Pilih Foto untuk Adegan ${pickerScene.sceneNumber}`}
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl max-w-3xl w-full max-h-[90vh] flex flex-col overflow-hidden border border-[#E5E5E0] shadow-xl">
            <div className="px-4 py-3 border-b border-[#E5E5E0] flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-[#141413]">
                  Pilih Foto untuk Adegan {pickerScene.sceneNumber}: {pickerScene.title}
                </h3>
                <p className="text-[11px] text-[#5C5C57]">
                  Klik gambar untuk pratinjau detail, lalu tekan "Gunakan Foto Ini" untuk memasangnya.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPickerSceneIdx(null)}
                aria-label="Tutup pemilih foto"
                className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg hover:bg-[#F7F7F5]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 overflow-y-auto grid grid-cols-1 md:grid-cols-12 gap-4">
              {/* Left: Thumbnails for Preview Only */}
              <div className="md:col-span-7 space-y-4">
                {pickerAiMatches.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-[#D94826]">
                      Rekomendasi AI untuk Adegan Ini
                    </p>
                    <div className="grid grid-cols-3 gap-2">
                      {pickerAiMatches.slice(0, 3).map((ref) => (
                        <button
                          key={`ai_${ref.id}`}
                          type="button"
                          onClick={() => setPickerPreviewRef(ref)}
                          className={`rounded-xl overflow-hidden border text-left transition-all ${
                            pickerPreviewRef?.id === ref.id
                              ? 'border-[#D94826] ring-2 ring-[#D94826]/30'
                              : 'border-[#E5E5E0] hover:border-[#141413]'
                          }`}
                        >
                          <img
                            src={ref.imageUrl}
                            alt={ref.name}
                            className="w-full h-20 object-cover object-top bg-[#EFECE6]"
                          />
                          <span className="block px-2 py-1 text-[11px] font-medium truncate">
                            {ref.name}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="space-y-2">
                  <p className="text-xs font-semibold text-[#141413]">
                    Semua Foto Pustaka Referensi ({references.length})
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    {references.map((ref) => (
                      <button
                        key={ref.id}
                        type="button"
                        onClick={() => setPickerPreviewRef(ref)}
                        className={`rounded-xl overflow-hidden border text-left transition-all ${
                          pickerPreviewRef?.id === ref.id
                            ? 'border-[#D94826] ring-2 ring-[#D94826]/30'
                            : 'border-[#E5E5E0] hover:border-[#141413]'
                        }`}
                      >
                        <img
                          src={ref.imageUrl}
                          alt={ref.name}
                          className="w-full h-20 object-cover object-top bg-[#EFECE6]"
                        />
                        <span className="block px-2 py-1 text-[11px] font-medium truncate">
                          {ref.name}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Right: Dedicated Preview + Explicit "Gunakan Foto Ini" Button */}
              <div className="md:col-span-5 p-3.5 rounded-xl bg-[#F7F7F5] space-y-3 flex flex-col justify-between">
                {pickerPreviewRef ? (
                  <>
                    <div className="space-y-2">
                      <img
                        src={pickerPreviewRef.imageUrl}
                        alt={pickerPreviewRef.name}
                        className="w-full h-44 object-cover object-top rounded-xl bg-white border border-[#E5E5E0]"
                      />
                      <div>
                        <span className="text-[11px] font-medium text-[#D94826] capitalize">
                          {pickerPreviewRef.category}
                        </span>
                        <h4 className="text-sm font-semibold text-[#141413]">{pickerPreviewRef.name}</h4>
                        <p className="text-xs text-[#5C5C57] mt-1">{pickerPreviewRef.description}</p>
                        <p className="text-[11px] text-[#5C5C57] mt-1">
                          Konsistensi: {pickerPreviewRef.consistencyNotes}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={confirmPickerSelection}
                      className="w-full min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 bg-[#D94826] hover:bg-[#BF3B1C] text-white text-xs font-semibold rounded-xl transition-colors"
                    >
                      <Check className="w-4 h-4" />
                      <span>Gunakan Foto Ini</span>
                    </button>
                  </>
                ) : (
                  <p className="text-xs text-[#5C5C57]">
                    Pilih salah satu gambar di sebelah kiri untuk melihat pratinjau sebelum memasangnya.
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
