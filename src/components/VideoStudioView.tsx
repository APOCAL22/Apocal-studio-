import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  Clapperboard,
  Copy,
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
  Save,
  Scissors,
  SlidersHorizontal,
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
  CreditLedgerState,
  DownloadAsset,
  MotionInstruction,
  ProviderSelectionMode,
  ReferenceItem,
  StoryboardScene,
  VideoSubTab,
} from '../shared/types.ts';
import {
  checkSceneContinuity,
  duplicateScene,
  matchReferencesForPrompt,
  reorderScenes,
} from '../shared/studioLogic.ts';
import { apiFetch } from '../lib/apiFetch.ts';
import { ModelSelectorPanel } from './ModelSelectorPanel.tsx';
import { ModelStatusBadge } from './StatusTag.tsx';

interface VideoStudioViewProps {
  subTab: VideoSubTab;
  onSubTabChange: (sub: VideoSubTab) => void;
  references: ReferenceItem[];
  downloads: DownloadAsset[];
  costGuard: CostGuardState;
  creditLedger: CreditLedgerState;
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
  onNavigateTab: (tab: 'photo' | 'video' | 'clips' | 'projects' | 'settings') => void;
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

export function VideoStudioView({
  subTab,
  onSubTabChange,
  references,
  downloads,
  costGuard,
  creditLedger,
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
}: VideoStudioViewProps) {
  const [selectedRefId, setSelectedRefId] = useState<string>('');
  const [showAdvanced, setShowAdvanced] = useState<boolean>(false);
  const [aspectRatio, setAspectRatio] = useState<AspectRatioOption>('9:16');
  const [sceneCount, setSceneCount] = useState<number>(4);
  const [voiceName, setVoiceName] = useState<'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr'>('Kore');
  const [dualSpeaker, setDualSpeaker] = useState<boolean>(false);
  const [includeAmbientMusic, setIncludeAmbientMusic] = useState<boolean>(true);

  const [selectionMode, setSelectionMode] = useState<ProviderSelectionMode>('smart');
  const [manualModelId, setManualModelId] = useState<string>('gemini-4-hydrogen');
  const [quotaConfirmed, setQuotaConfirmed] = useState<boolean>(true);

  const PAID_VIDEO_STUDIO_MODELS = new Set([
    'fal-hailuo-video',
    'fal-wan-video',
    'deepgram-nova-3',
    'lyria-3-clip-preview',
  ]);

  const handleManualModelChange = (nextModelId: string) => {
    setManualModelId(nextModelId);
    if (PAID_VIDEO_STUDIO_MODELS.has(nextModelId)) {
      setQuotaConfirmed(false);
    }
  };

  const [enhancing, setEnhancing] = useState<boolean>(false);
  const [planning, setPlanning] = useState<boolean>(false);
  const [revising, setRevising] = useState<boolean>(false);
  const [revisionInput, setRevisionInput] = useState<string>('');
  const [voicing, setVoicing] = useState<boolean>(false);
  const [rendering, setRendering] = useState<boolean>(false);
  const [generatingAiVideo, setGeneratingAiVideo] = useState<boolean>(false);
  const [transcribing, setTranscribing] = useState<boolean>(false);
  const [listeningMic, setListeningMic] = useState<boolean>(false);
  const [uploadingSceneIdx, setUploadingSceneIdx] = useState<number | null>(null);

  const [errorMsg, setErrorMsg] = useState<string>('');
  const [infoMsg, setInfoMsg] = useState<string>('');
  const [transcriptResult, setTranscriptResult] = useState<string>('');
  const [customVoiceText, setCustomVoiceText] = useState<string>('');

  const [previewSceneIdx, setPreviewSceneIdx] = useState<number | null>(null);
  const [pickerSceneIdx, setPickerSceneIdx] = useState<number | null>(null);
  const [pickerPreviewRef, setPickerPreviewRef] = useState<ReferenceItem | null>(null);

  const videoDownloads = downloads.filter((d) => d.kind === 'video');
  const [editorSourceUrl, setEditorSourceUrl] = useState<string>(renderedVideoUrl || '');
  const [editorFile, setEditorFile] = useState<File | null>(null);
  const [editorStart, setEditorStart] = useState<number>(0);
  const [editorEnd, setEditorEnd] = useState<number>(8);
  const [editorAspect, setEditorAspect] = useState<AspectRatioOption>('9:16');
  const [editorTitleOverlay, setEditorTitleOverlay] = useState<string>('');
  const [editorProcessing, setEditorProcessing] = useState<boolean>(false);
  const [editorResultUrl, setEditorResultUrl] = useState<string>('');

  const [paidMusicPrompt, setPaidMusicPrompt] = useState<string>('');
  const [paidMusicUrl, setPaidMusicUrl] = useState<string>('');
  const [paidMusicNotice, setPaidMusicNotice] = useState<string>('');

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
      setErrorMsg('Browser ini tidak mendukung dikte mikrofon langsung. Anda dapat mengunggah audio pada tab Suara & Musik.');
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
      const res = await apiFetch('/api/creative/enhance-prompt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: prompt.trim() }),
      });
      const json = (await res.json()) as { enhancedPrompt?: string; error?: string };
      if (!res.ok || !json.enhancedPrompt) {
        throw new Error(json.error || 'Gagal memperjelas prompt.');
      }
      onPromptChange(json.enhancedPrompt);
      setInfoMsg('Ide berhasil diperjelas.');
      onRefreshBootstrap();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memperjelas prompt.');
    } finally {
      setEnhancing(false);
    }
  };

  const handleCreatePlan = async () => {
    if (!prompt.trim()) {
      setErrorMsg('Tuliskan ide atau cerita video terlebih dahulu.');
      return;
    }
    if (!quotaConfirmed) {
      setErrorMsg('Centang konfirmasi kuota di Pengaturan sebelum membuat storyboard.');
      return;
    }
    if (selectionMode === 'manual' && manualModelId === 'gemini-omni-1.2-flash') {
      setErrorMsg('Gemini Omni 1.2 Flash belum aktif pada mode Rp 0. Pilih Gemini 4 Hydrogen atau FFmpeg Ken Burns.');
      return;
    }
    setErrorMsg('');
    setInfoMsg('');
    setPlanning(true);
    try {
      const res = await apiFetch('/api/creative/plan', {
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
        throw new Error(json.error || 'Gagal menyusun storyboard.');
      }
      onPlanChange(json.plan);
      setCustomVoiceText(json.plan.narrationScript);
      onSubTabChange('storyboard');
      setInfoMsg('Storyboard dan naskah narasi selesai disusun.');
      onSaveProject({
        id: `proj_${Date.now()}`,
        title: json.plan.title,
        mode: 'creative',
        prompt: prompt.trim(),
        plan: json.plan,
        referenceIdsUsed: json.plan.matchedReferenceIds,
        modelsUsed: [json.plan.modelUsed],
        audioUrl: audioUrl || undefined,
        renderedVideoUrl: renderedVideoUrl || undefined,
        updatedAt: new Date().toISOString(),
      });
      onRefreshBootstrap();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuat storyboard.');
    } finally {
      setPlanning(false);
    }
  };

  const handleManualSaveProject = () => {
    if (!activePlan) return;
    onSaveProject({
      id: activePlan.id || `proj_${Date.now()}`,
      title: activePlan.title,
      mode: 'creative',
      prompt: prompt.trim() || activePlan.title,
      plan: activePlan,
      referenceIdsUsed: activePlan.matchedReferenceIds,
      modelsUsed: [activePlan.modelUsed],
      audioUrl: audioUrl || undefined,
      renderedVideoUrl: renderedVideoUrl || undefined,
      updatedAt: new Date().toISOString(),
    });
    setInfoMsg(`"${activePlan.title}" disimpan ke Proyek Saya.`);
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
      const res = await apiFetch('/api/creative/revise-plan', {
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
      setInfoMsg('Revisi storyboard diterapkan.');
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
      summary: 'Storyboard manual dengan foto, gerakan kamera, dan narasi per adegan.',
      targetFormat: aspectRatio,
      mood: 'Autentik',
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
          subtitleText: prompt.trim() || 'Adegan pembuka.',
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
      setErrorMsg('Maksimal 8 adegan per video agar render tetap cepat.');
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
      subtitleText: '',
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
    setInfoMsg(`Adegan ${nextNum} ditambahkan.`);
  };

  const handleDuplicateScene = (idx: number) => {
    if (!activePlan) return;
    if (activePlan.scenes.length >= 8) {
      setErrorMsg('Maksimal 8 adegan per video.');
      return;
    }
    const nextScenes = duplicateScene(activePlan.scenes, idx);
    onPlanChange({
      ...activePlan,
      scenes: nextScenes,
      continuityIssues: checkSceneContinuity(nextScenes),
    });
    setInfoMsg(`Adegan ${idx + 1} diduplikasi.`);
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
      const res = await apiFetch('/api/creative/upload-scene-image', { method: 'POST', body: form });
      const json = (await res.json()) as { imageUrl?: string; error?: string };
      if (!res.ok || !json.imageUrl) {
        throw new Error(json.error || 'Gagal mengunggah foto adegan.');
      }
      updateSceneField(sceneIdx, { referenceImageUrl: json.imageUrl, referenceId: undefined });
      setInfoMsg(`Foto dipasang ke Adegan ${sceneIdx + 1}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengunggah foto.');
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
      setErrorMsg('Tuliskan naskah narasi terlebih dahulu.');
      return;
    }
    setErrorMsg('');
    setInfoMsg('');
    setVoicing(true);
    try {
      const res = await apiFetch('/api/creative/voice', {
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
      setInfoMsg('Audio narasi WAV selesai dibuat.');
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
            subtitleText: prompt || 'Dibuat di APOCAL STUDIO',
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
      const res = await apiFetch('/api/creative/render-video', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: activePlan?.title || 'Video Studio',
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
      setInfoMsg('Video MP4 selesai dirender.');
      onRefreshBootstrap();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal merender video.');
    } finally {
      setRendering(false);
    }
  };

  const handleEditVideo = async () => {
    if (!editorFile && !editorSourceUrl) {
      setErrorMsg('Pilih video hasil studio atau unggah berkas MP4.');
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
        res = await apiFetch('/api/creative/edit-video', { method: 'POST', body: form });
      } else {
        res = await apiFetch('/api/creative/edit-video', {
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
      setInfoMsg('Video hasil suntingan selesai diproses.');
      onRefreshBootstrap();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyunting video.');
    } finally {
      setEditorProcessing(false);
    }
  };

  const handleGenerateAiVideo = async () => {
    if (!prompt.trim()) {
      setErrorMsg('Tuliskan prompt cerita video terlebih dahulu.');
      return;
    }
    if (!quotaConfirmed) {
      setShowAdvanced(true);
      setErrorMsg('Centang persetujuan estimasi kuota berbayar pada Pengaturan sebelum membuat video AI.');
      return;
    }
    setErrorMsg('');
    setInfoMsg('');
    setGeneratingAiVideo(true);
    try {
      const chosenModel = manualModelId === 'fal-wan-video' ? 'fal-wan-video' : 'fal-hailuo-video';
      const refObj = references.find((r) => r.id === selectedRefId);
      const res = await apiFetch('/api/creative/generate-video', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: prompt.trim(),
          aspectRatio,
          modelId: chosenModel,
          referenceImageUrl: refObj?.imageUrl,
        }),
      });
      const json = (await res.json()) as { videoUrl?: string; asset?: DownloadAsset; error?: string };
      if (!res.ok || !json.videoUrl) {
        throw new Error(json.error || 'Gagal membuat video AI generatif.');
      }
      onRenderedVideoUrlChange(json.videoUrl);
      setEditorSourceUrl(json.videoUrl);
      if (json.asset) onAssetSaved(json.asset);
      setInfoMsg('Klip video AI berhasil dibuat dan disimpan.');
      onRefreshBootstrap();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuat video AI.');
    } finally {
      setGeneratingAiVideo(false);
    }
  };

  const handleTranscribeUpload = async (file: File | undefined) => {
    if (!file) return;
    if (selectionMode === 'manual' && manualModelId === 'deepgram-nova-3' && !quotaConfirmed) {
      setShowAdvanced(true);
      setErrorMsg('Centang persetujuan estimasi kuota berbayar sebelum memakai Deepgram Nova-3.');
      return;
    }
    setErrorMsg('');
    setTranscribing(true);
    try {
      const form = new FormData();
      if (
        selectionMode === 'manual' &&
        (manualModelId === 'deepgram-nova-3' ||
          manualModelId === 'groq-whisper-v3-turbo' ||
          manualModelId === 'gemini-3.5-transcribe')
      ) {
        form.append('modelId', manualModelId);
      }
      form.append('file', file);
      const res = await apiFetch('/api/creative/transcribe', { method: 'POST', body: form });
      const json = (await res.json()) as { transcript?: string; error?: string };
      if (!res.ok || !json.transcript) {
        throw new Error(json.error || 'Gagal mentranskripsi berkas.');
      }
      setTranscriptResult(json.transcript);
      setInfoMsg('Transkrip audio selesai.');
      onRefreshBootstrap();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mentranskripsi audio.');
    } finally {
      setTranscribing(false);
    }
  };

  const handlePaidMusicCall = async () => {
    if (!paidMusicPrompt.trim()) {
      setPaidMusicNotice('Tuliskan arahan musik terlebih dahulu.');
      return;
    }
    setPaidMusicNotice('');
    try {
      const res = await apiFetch('/api/creative/generate-music', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: paidMusicPrompt.trim() }),
      });
      const json = (await res.json()) as { audioUrl?: string; error?: string };
      if (!res.ok) {
        setPaidMusicNotice(json.error || 'Diblokir oleh Free Guard.');
        return;
      }
      setPaidMusicUrl(json.audioUrl || '');
      onRefreshBootstrap();
    } catch (err) {
      setPaidMusicNotice(err instanceof Error ? err.message : 'Permintaan gagal.');
    }
  };

  const pickerScene = pickerSceneIdx !== null ? activePlan?.scenes[pickerSceneIdx] : undefined;
  const pickerAiMatches = pickerScene
    ? matchReferencesForPrompt(`${prompt} ${pickerScene.title} ${pickerScene.visualPrompt}`, references)
    : [];
  const previewScene = previewSceneIdx !== null ? activePlan?.scenes[previewSceneIdx] : undefined;
  const totalDurationSec = (activePlan?.scenes ?? []).reduce((sum, s) => sum + (Number(s.durationSec) || 0), 0);
  const selectedRefObj = references.find((r) => r.id === selectedRefId) || null;
  const previewThumbUrl =
    selectedRefObj?.imageUrl || activePlan?.scenes.find((s) => s.referenceImageUrl)?.referenceImageUrl || '';
  const isAiVideoModelSelected =
    selectionMode === 'manual' && (manualModelId === 'fal-hailuo-video' || manualModelId === 'fal-wan-video');
  const isSttModelSelected =
    selectionMode === 'manual' &&
    (manualModelId === 'groq-whisper-v3-turbo' ||
      manualModelId === 'deepgram-nova-3' ||
      manualModelId === 'gemini-3.5-transcribe');

  return (
    <div className="space-y-6">
      {/* Studio Heading & Clean Sub-tab Switch */}
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#F3F4F6]">
            Video Studio
          </h1>
          <p className="text-sm text-[#9CA3AF]">
            Susun ide cerita menjadi storyboard dan video.
          </p>
        </div>

        <div className="grid grid-cols-3 gap-1 p-1 bg-[#14161B] rounded-xl w-full sm:w-auto sm:min-w-[340px]">
          <button
            type="button"
            onClick={() => onSubTabChange('storyboard')}
            className={`inline-flex items-center justify-center gap-1.5 px-3 min-h-[40px] rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              subTab === 'storyboard' ? 'bg-[#E55331] text-white' : 'text-[#9CA3AF] hover:text-white'
            }`}
          >
            <Clapperboard className="w-3.5 h-3.5 shrink-0" />
            <span>Storyboard</span>
          </button>
          <button
            type="button"
            onClick={() => onSubTabChange('audio')}
            className={`inline-flex items-center justify-center gap-1.5 px-3 min-h-[40px] rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              subTab === 'audio' ? 'bg-[#E55331] text-white' : 'text-[#9CA3AF] hover:text-white'
            }`}
          >
            <Volume2 className="w-3.5 h-3.5 shrink-0" />
            <span>Suara &amp; Musik</span>
          </button>
          <button
            type="button"
            onClick={() => onSubTabChange('editor')}
            className={`inline-flex items-center justify-center gap-1.5 px-3 min-h-[40px] rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              subTab === 'editor' ? 'bg-[#E55331] text-white' : 'text-[#9CA3AF] hover:text-white'
            }`}
          >
            <Scissors className="w-3.5 h-3.5 shrink-0" />
            <span>Editor Video</span>
          </button>
        </div>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Main Workspace Card */}
        <section className="lg:col-span-5 bg-[#14161B] rounded-2xl p-4 sm:p-5 space-y-4">
          {/* Compact Visual Reference / Video Preview Area */}
          {renderedVideoUrl ? (
            <div className="rounded-xl overflow-hidden bg-[#0E1014]">
              <video controls src={renderedVideoUrl} className="w-full max-h-[220px] bg-black" />
            </div>
          ) : (
            <div className="rounded-xl bg-[#1F232B] overflow-hidden min-h-[140px] flex items-center justify-between gap-3 p-3.5">
              {previewThumbUrl ? (
                <div className="flex items-center gap-3 min-w-0">
                  <img
                    src={previewThumbUrl}
                    alt={selectedRefObj?.name || 'Referensi adegan'}
                    className="w-16 h-20 rounded-lg object-cover object-top bg-[#0E1014] shrink-0"
                  />
                  <div className="min-w-0 space-y-1">
                    <p className="text-xs font-semibold text-[#F3F4F6] truncate">
                      {selectedRefObj ? selectedRefObj.name : activePlan ? activePlan.title : 'Referensi Siap'}
                    </p>
                    <p className="text-[11px] text-[#9CA3AF] line-clamp-2">
                      {selectedRefObj?.consistencyNotes || 'Karakter dan suasana akan dijaga konsisten.'}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="w-full text-center py-4 space-y-1.5">
                  <Film className="w-7 h-7 text-[#9CA3AF] mx-auto" />
                  <p className="text-xs text-[#9CA3AF]">Pilih referensi atau tulis cerita di bawah</p>
                </div>
              )}
            </div>
          )}

          {/* Clean Prompt Input */}
          <div className="border-b border-[#252932] pb-2.5 space-y-2">
            <textarea
              id="video-prompt"
              aria-label="Ide atau cerita video"
              rows={3}
              value={prompt}
              onChange={(e) => onPromptChange(e.target.value)}
              placeholder="Tulis ide atau cerita video..."
              className="w-full py-1 text-sm sm:text-base bg-transparent text-[#F3F4F6] placeholder-[#6B7280] focus:outline-none resize-none"
            />
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleStartSpeechDictation}
                  className={`inline-flex items-center gap-1.5 px-2.5 min-h-[34px] text-xs rounded-lg transition-colors ${
                    listeningMic ? 'text-[#E55331] bg-[#E55331]/15' : 'text-[#9CA3AF] hover:text-white bg-[#1B1E26]'
                  }`}
                >
                  {listeningMic ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5 text-[#E55331]" />}
                  <span>{listeningMic ? 'Mendengarkan...' : 'Dikte'}</span>
                </button>
                <button
                  type="button"
                  disabled={enhancing}
                  onClick={handleEnhancePrompt}
                  className="inline-flex items-center gap-1.5 px-2.5 min-h-[34px] text-xs rounded-lg text-[#9CA3AF] hover:text-white bg-[#1B1E26] disabled:opacity-50"
                >
                  <Wand2 className="w-3.5 h-3.5 text-[#E55331]" />
                  <span>{enhancing ? 'Memperjelas...' : 'Perjelas AI'}</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => onNavigateTab('projects')}
                className="text-xs text-[#9CA3AF] hover:text-[#E55331] whitespace-nowrap"
              >
                Referensi
              </button>
            </div>
          </div>

          {/* Compact Reference Strip */}
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedRefId('')}
              className={`min-h-[36px] px-3 rounded-xl text-xs font-medium transition-colors whitespace-nowrap ${
                selectedRefId === ''
                  ? 'bg-[#E55331] text-white'
                  : 'bg-[#1B1E26] text-[#9CA3AF] hover:text-white'
              }`}
            >
              Otomatis
            </button>
            {references.map((ref) => (
              <button
                key={ref.id}
                type="button"
                onClick={() => setSelectedRefId(ref.id)}
                className={`min-h-[36px] inline-flex items-center gap-1.5 pr-2.5 pl-1.5 py-1 rounded-xl text-xs transition-colors whitespace-nowrap ${
                  selectedRefId === ref.id
                    ? 'bg-[#E55331]/20 text-[#F3F4F6] ring-1 ring-[#E55331]'
                    : 'bg-[#1B1E26] text-[#9CA3AF] hover:text-white'
                }`}
              >
                <img
                  src={ref.imageUrl}
                  alt={ref.name}
                  className="w-5 h-5 rounded-md object-cover object-top bg-[#090A0D]"
                />
                <span>{ref.name}</span>
              </button>
            ))}
          </div>

          {/* Collapsible Pengaturan */}
          <div>
            <button
              type="button"
              aria-expanded={showAdvanced}
              onClick={() => setShowAdvanced(!showAdvanced)}
              className="w-full min-h-[44px] flex items-center justify-between text-sm font-medium text-[#D1D5DB] hover:text-white transition-colors"
            >
              <span>Pengaturan</span>
              <SlidersHorizontal className="w-4 h-4 text-[#9CA3AF]" />
            </button>

            {showAdvanced && (
              <div className="pt-3 mt-2 border-t border-[#252932] space-y-4 text-xs">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="adv-aspect" className="block text-[#9CA3AF] mb-1">
                      Rasio Video
                    </label>
                    <select
                      id="adv-aspect"
                      value={aspectRatio}
                      onChange={(e) => setAspectRatio(e.target.value as AspectRatioOption)}
                      className="w-full min-h-[40px] px-2.5 bg-[#1B1E26] text-[#F3F4F6] rounded-xl focus:outline-none"
                    >
                      <option value="9:16">Vertikal 9:16</option>
                      <option value="16:9">Lanskap 16:9</option>
                      <option value="1:1">Persegi 1:1</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="adv-scenes" className="block text-[#9CA3AF] mb-1">
                      Durasi / Adegan
                    </label>
                    <select
                      id="adv-scenes"
                      value={sceneCount}
                      onChange={(e) => setSceneCount(Number(e.target.value))}
                      className="w-full min-h-[40px] px-2.5 bg-[#1B1E26] text-[#F3F4F6] rounded-xl focus:outline-none"
                    >
                      <option value={2}>2 Adegan (~8 dtk)</option>
                      <option value={3}>3 Adegan (~12 dtk)</option>
                      <option value={4}>4 Adegan (~16 dtk)</option>
                      <option value={5}>5 Adegan (~20 dtk)</option>
                      <option value={6}>6 Adegan (~24 dtk)</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="adv-voice" className="block text-[#9CA3AF] mb-1">
                      Karakter Suara AI
                    </label>
                    <select
                      id="adv-voice"
                      value={voiceName}
                      onChange={(e) => setVoiceName(e.target.value as typeof voiceName)}
                      className="w-full min-h-[40px] px-2.5 bg-[#1B1E26] text-[#F3F4F6] rounded-xl focus:outline-none"
                    >
                      <option value="Kore">Kore (Jelas &amp; Ramah)</option>
                      <option value="Puck">Puck (Ceria &amp; Enerjik)</option>
                      <option value="Charon">Charon (Berwibawa)</option>
                      <option value="Fenrir">Fenrir (Hangat Dalam)</option>
                      <option value="Zephyr">Zephyr (Ringan Santai)</option>
                    </select>
                  </div>
                  <div className="flex flex-col justify-end gap-2">
                    <label className="inline-flex items-center gap-2 text-[#D1D5DB] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeAmbientMusic}
                        onChange={(e) => setIncludeAmbientMusic(e.target.checked)}
                        className="w-4 h-4 accent-[#E55331]"
                      />
                      <span>Musik latar lembut</span>
                    </label>
                    <label className="inline-flex items-center gap-2 text-[#D1D5DB] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={dualSpeaker}
                        onChange={(e) => setDualSpeaker(e.target.checked)}
                        className="w-4 h-4 accent-[#E55331]"
                      />
                      <span>Mode Podcast (2 suara)</span>
                    </label>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="block text-[#9CA3AF]">Contoh Ide Cepat</span>
                  <div className="flex flex-wrap gap-1.5">
                    {STARTER_IDEAS.map((idea) => (
                      <button
                        key={idea.label}
                        type="button"
                        onClick={() => {
                          onPromptChange(idea.prompt);
                          setSelectedRefId(idea.refId);
                        }}
                        className="px-2.5 min-h-[34px] text-[11px] bg-[#1B1E26] hover:bg-[#232732] text-[#D1D5DB] rounded-lg whitespace-nowrap"
                      >
                        {idea.label}
                      </button>
                    ))}
                  </div>
                </div>

                <ModelSelectorPanel
                  studio="video"
                  task={
                    isAiVideoModelSelected
                      ? 'ai-video-gen'
                      : isSttModelSelected
                      ? 'audio-transcription'
                      : subTab === 'editor'
                      ? 'video-render-local'
                      : subTab === 'audio'
                      ? 'voice-tts'
                      : 'creative-direction'
                  }
                  prompt={prompt}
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

                {isAiVideoModelSelected && (
                  <button
                    type="button"
                    disabled={generatingAiVideo}
                    onClick={handleGenerateAiVideo}
                    className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 px-4 bg-[#1B1E26] hover:bg-[#232732] text-[#F3F4F6] text-xs font-semibold rounded-xl transition-colors disabled:opacity-50"
                  >
                    <Film className="w-3.5 h-3.5 text-[#E55331]" />
                    <span>{generatingAiVideo ? 'Membuat Klip AI...' : 'Buat Klip Video AI (Berbayar)'}</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Primary Single CTA */}
          <div className="space-y-2 pt-1">
            <button
              type="button"
              disabled={planning}
              onClick={handleCreatePlan}
              className="w-full min-h-[50px] inline-flex items-center justify-center gap-2 px-5 bg-[#E55331] hover:bg-[#CF4526] active:scale-[0.99] text-white font-semibold text-sm rounded-xl transition-all disabled:opacity-60"
            >
              <span>{planning ? 'Menyusun Storyboard...' : 'Buat Storyboard'}</span>
            </button>

            {activePlan && (
              <button
                type="button"
                onClick={handleManualSaveProject}
                className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 px-4 bg-[#1B1E26] hover:bg-[#232732] text-[#D1D5DB] text-xs font-medium rounded-xl transition-colors"
              >
                <Save className="w-3.5 h-3.5 text-[#E55331]" />
                <span>Simpan ke Proyek Saya</span>
              </button>
            )}
          </div>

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

        {/* Right / Bottom Area: Hasil Terakhir / Storyboard / Audio / Editor */}
        <section className="lg:col-span-7 space-y-4">
          {subTab === 'storyboard' && (
            <div className="space-y-3">
              <h2 className="text-xs font-semibold tracking-wider text-[#9CA3AF] uppercase">
                Hasil Terakhir
              </h2>

              {!activePlan ? (
                <div className="bg-[#14161B] rounded-2xl p-5 sm:p-6 space-y-4">
                  <p className="text-sm text-[#9CA3AF] text-center py-2">
                    Belum ada storyboard terbaru
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2.5">
                    <button
                      type="button"
                      onClick={ensureEditablePlan}
                      className="inline-flex items-center gap-1.5 px-4 min-h-[44px] bg-[#1B1E26] hover:bg-[#232732] text-[#F3F4F6] text-xs font-medium rounded-xl transition-colors"
                    >
                      <Plus className="w-4 h-4 text-[#E55331]" />
                      <span>Susun Manual</span>
                    </button>
                    <button
                      type="button"
                      disabled={rendering}
                      onClick={handleRenderVideo}
                      className="inline-flex items-center gap-1.5 px-4 min-h-[44px] bg-[#1B1E26] hover:bg-[#232732] text-[#F3F4F6] text-xs font-medium rounded-xl transition-colors disabled:opacity-50"
                    >
                      <Film className="w-4 h-4 text-[#E55331]" />
                      <span>{rendering ? 'Merender...' : 'Render Cepat (Rp 0)'}</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="bg-[#14161B] rounded-2xl p-4 sm:p-5 space-y-4">
                  <div className="space-y-1 pb-3 border-b border-[#252932]">
                    <h3 className="text-base font-semibold text-[#F3F4F6]">{activePlan.title}</h3>
                    <p className="text-xs text-[#9CA3AF]">{activePlan.summary}</p>
                    <p className="text-xs text-[#9CA3AF] font-mono pt-1">
                      {activePlan.targetFormat} · {activePlan.scenes.length} adegan · {totalDurationSec} detik
                    </p>
                  </div>

                  {/* Smart Revision Bar */}
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      id="smart-revision-input"
                      type="text"
                      value={revisionInput}
                      onChange={(e) => setRevisionInput(e.target.value)}
                      placeholder="Revisi AI: mis. Ubah adegan 2 menjadi pan ke kanan..."
                      className="flex-1 min-h-[40px] px-3 text-xs bg-[#1B1E26] text-[#F3F4F6] placeholder-[#6B7280] rounded-xl focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={revising}
                      onClick={handleRevisePlan}
                      className="min-h-[40px] px-3.5 inline-flex items-center justify-center gap-1.5 text-xs font-semibold bg-[#F3F4F6] text-[#0C0D10] rounded-xl hover:bg-white disabled:opacity-50 whitespace-nowrap"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${revising ? 'animate-spin' : ''}`} />
                      <span>{revising ? 'Merevisi...' : 'Revisi AI'}</span>
                    </button>
                  </div>

                  {activePlan.continuityIssues.length > 0 && (
                    <div className="p-3 rounded-xl bg-amber-500/10 text-xs text-amber-200 space-y-1">
                      <p className="font-semibold">Catatan Kontinuitas</p>
                      {activePlan.continuityIssues.map((issue, idx) => (
                        <p key={idx}>
                          Adegan {issue.sceneNumber}: {issue.message} ({issue.suggestion})
                        </p>
                      ))}
                    </div>
                  )}

                  {/* Clean Scene List */}
                  <div className="divide-y divide-[#252932]">
                    {activePlan.scenes.map((scene, idx) => (
                      <div key={scene.id} className="py-4 first:pt-1 last:pb-1 grid grid-cols-1 sm:grid-cols-12 gap-3.5 items-start">
                        {/* Scene Image & Actions */}
                        <div className="sm:col-span-4 space-y-2">
                          {scene.referenceImageUrl ? (
                            <button
                              type="button"
                              onClick={() => setPreviewSceneIdx(idx)}
                              className="w-full block text-left rounded-xl overflow-hidden bg-[#0E1014]"
                              aria-label={`Pratinjau gambar Adegan ${scene.sceneNumber}`}
                            >
                              <img
                                src={scene.referenceImageUrl}
                                alt={scene.title}
                                className="w-full h-28 object-cover object-top"
                              />
                            </button>
                          ) : (
                            <div
                              className="w-full h-28 rounded-xl flex flex-col items-center justify-center text-white text-xs px-3 text-center gap-1"
                              style={{ backgroundColor: scene.colorHex || '#1F232B' }}
                            >
                              <span>Belum Ada Foto</span>
                            </div>
                          )}

                          <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                            <label className="min-h-[34px] inline-flex items-center justify-center gap-1 px-2 bg-[#E55331] text-white font-medium rounded-lg cursor-pointer hover:bg-[#CF4526] whitespace-nowrap">
                              <Upload className="w-3 h-3 shrink-0" />
                              <span>
                                {uploadingSceneIdx === idx
                                  ? 'Unggah...'
                                  : scene.referenceImageUrl
                                  ? 'Ganti'
                                  : 'Unggah'}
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
                              className="min-h-[34px] inline-flex items-center justify-center gap-1 px-2 bg-[#1B1E26] text-[#D1D5DB] font-medium rounded-lg hover:text-white whitespace-nowrap"
                            >
                              <ImageIcon className="w-3 h-3 shrink-0" />
                              <span>Referensi</span>
                            </button>

                            {scene.referenceImageUrl && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => setPreviewSceneIdx(idx)}
                                  className="min-h-[34px] inline-flex items-center justify-center gap-1 px-2 bg-[#1B1E26] text-[#D1D5DB] font-medium rounded-lg hover:text-white whitespace-nowrap"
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
                                  className="min-h-[34px] inline-flex items-center justify-center gap-1 px-2 bg-rose-500/12 text-rose-300 font-medium rounded-lg hover:bg-rose-500/20 whitespace-nowrap"
                                >
                                  <Trash2 className="w-3 h-3 shrink-0" />
                                  <span>Hapus</span>
                                </button>
                              </>
                            )}
                          </div>
                        </div>

                        {/* Scene Controls */}
                        <div className="sm:col-span-8 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 flex-1 min-w-[150px]">
                              <span className="font-mono text-xs font-semibold text-[#E55331] shrink-0">
                                {String(scene.sceneNumber).padStart(2, '0')}
                              </span>
                              <input
                                type="text"
                                aria-label={`Judul adegan ${scene.sceneNumber}`}
                                value={scene.title}
                                onChange={(e) => updateSceneField(idx, { title: e.target.value })}
                                className="flex-1 min-h-[38px] px-2.5 text-xs font-semibold text-[#F3F4F6] bg-[#1B1E26] rounded-lg focus:outline-none"
                              />
                            </div>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                aria-label={`Duplikasi adegan ${scene.sceneNumber}`}
                                title="Duplikasi adegan"
                                onClick={() => handleDuplicateScene(idx)}
                                className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center bg-[#1B1E26] rounded-lg text-[#D1D5DB] hover:text-white"
                              >
                                <Copy className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === 0}
                                aria-label={`Pindah adegan ${scene.sceneNumber} ke atas`}
                                onClick={() => handleMoveScene(idx, idx - 1)}
                                className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center bg-[#1B1E26] rounded-lg text-[#D1D5DB] hover:text-white disabled:opacity-35"
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === activePlan.scenes.length - 1}
                                aria-label={`Pindah adegan ${scene.sceneNumber} ke bawah`}
                                onClick={() => handleMoveScene(idx, idx + 1)}
                                className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center bg-[#1B1E26] rounded-lg text-[#D1D5DB] hover:text-white disabled:opacity-35"
                              >
                                <ArrowDown className="w-3.5 h-3.5" />
                              </button>
                              {activePlan.scenes.length > 1 && (
                                <button
                                  type="button"
                                  aria-label={`Hapus adegan ${scene.sceneNumber}`}
                                  onClick={() => handleDeleteScene(idx)}
                                  className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center bg-rose-500/12 text-rose-300 rounded-lg hover:bg-rose-500/20"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>

                          <div className="grid grid-cols-3 gap-2 text-xs">
                            <label className="space-y-1">
                              <span className="block text-[11px] text-[#9CA3AF]">Durasi (dtk)</span>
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
                                className="w-full min-h-[36px] px-2 bg-[#1B1E26] text-[#F3F4F6] rounded-lg font-mono tabular-nums focus:outline-none"
                              />
                            </label>
                            <label className="space-y-1">
                              <span className="block text-[11px] text-[#9CA3AF]">Gerakan</span>
                              <select
                                value={scene.motionInstruction || 'zoom-in'}
                                onChange={(e) =>
                                  updateSceneField(idx, {
                                    motionInstruction: e.target.value as MotionInstruction,
                                  })
                                }
                                className="w-full min-h-[36px] px-2 bg-[#1B1E26] text-[#F3F4F6] rounded-lg focus:outline-none"
                              >
                                {MOTION_OPTIONS.map((m) => (
                                  <option key={m.value} value={m.value}>
                                    {m.label}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <label className="space-y-1">
                              <span className="block text-[11px] text-[#9CA3AF]">Transisi</span>
                              <select
                                value={scene.transition}
                                onChange={(e) =>
                                  updateSceneField(idx, {
                                    transition: e.target.value as StoryboardScene['transition'],
                                  })
                                }
                                className="w-full min-h-[36px] px-2 bg-[#1B1E26] text-[#F3F4F6] rounded-lg focus:outline-none"
                              >
                                <option value="fade">Fade</option>
                                <option value="cut">Potong</option>
                                <option value="zoom">Zoom</option>
                              </select>
                            </label>
                          </div>

                          <textarea
                            aria-label={`Deskripsi visual adegan ${scene.sceneNumber}`}
                            rows={2}
                            value={scene.visualPrompt}
                            onChange={(e) => updateSceneField(idx, { visualPrompt: e.target.value })}
                            placeholder="Deskripsi visual adegan..."
                            className="w-full p-2 text-xs bg-[#1B1E26] text-[#F3F4F6] placeholder-[#6B7280] rounded-lg resize-none focus:outline-none"
                          />

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <input
                              aria-label={`Narasi adegan ${scene.sceneNumber}`}
                              type="text"
                              value={scene.narration}
                              onChange={(e) => updateSceneField(idx, { narration: e.target.value })}
                              placeholder="Teks narasi suara..."
                              className="w-full min-h-[36px] px-2.5 text-xs bg-[#1B1E26] text-[#F3F4F6] placeholder-[#6B7280] rounded-lg focus:outline-none"
                            />
                            <input
                              aria-label={`Subtitle adegan ${scene.sceneNumber}`}
                              type="text"
                              value={scene.subtitleText ?? scene.narration}
                              onChange={(e) => updateSceneField(idx, { subtitleText: e.target.value })}
                              placeholder="Teks subtitle layar..."
                              className="w-full min-h-[36px] px-2.5 text-xs bg-[#1B1E26] text-[#F3F4F6] placeholder-[#6B7280] rounded-lg focus:outline-none"
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={handleAddScene}
                    className="w-full min-h-[42px] inline-flex items-center justify-center gap-1.5 text-xs font-medium text-[#D1D5DB] hover:text-white bg-[#1B1E26] hover:bg-[#232732] rounded-xl transition-colors"
                  >
                    <Plus className="w-4 h-4 text-[#E55331]" />
                    <span>Tambah Adegan</span>
                  </button>

                  <p className="text-[11px] text-[#9CA3AF]">
                    Render storyboard menggunakan FFmpeg Ken Burns lokal (Rp 0). Video AI generatif (Hailuo/Wan) tersedia opsional di Pengaturan.
                  </p>

                  {/* Action Bar: Voice + Video Render */}
                  <div className="flex flex-wrap gap-2.5 pt-1">
                    <button
                      type="button"
                      disabled={voicing}
                      onClick={() => handleGenerateVoice(activePlan.narrationScript)}
                      className="flex-1 min-h-[46px] inline-flex items-center justify-center gap-2 px-4 text-xs font-semibold bg-[#1B1E26] text-[#F3F4F6] rounded-xl hover:bg-[#232732] transition-colors disabled:opacity-50"
                    >
                      <Volume2 className="w-4 h-4 text-[#E55331]" />
                      <span>{voicing ? 'Membuat Suara...' : 'Buat Suara'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={rendering}
                      onClick={handleRenderVideo}
                      className="flex-1 min-h-[46px] inline-flex items-center justify-center gap-2 px-4 text-xs font-semibold bg-[#E55331] text-white rounded-xl hover:bg-[#CF4526] transition-colors disabled:opacity-50"
                    >
                      <Film className="w-4 h-4" />
                      <span>{rendering ? 'Merender...' : 'Render Video MP4'}</span>
                    </button>
                  </div>
                </div>
              )}

              {audioUrl && (
                <div className="bg-[#14161B] rounded-2xl p-4 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#F3F4F6]">Audio Narasi Siap</span>
                    <a
                      href={`${audioUrl}?download=1`}
                      download
                      className="inline-flex items-center gap-1 text-[#E55331] font-medium hover:underline"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Unduh WAV</span>
                    </a>
                  </div>
                  <audio controls src={audioUrl} className="w-full h-10" />
                </div>
              )}

              {renderedVideoUrl && (
                <div className="bg-[#14161B] rounded-2xl p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-sm font-semibold text-[#F3F4F6]">
                      <Play className="w-4 h-4 text-[#E55331]" />
                      <span>Video Hasil Render</span>
                    </div>
                    <a
                      href={`${renderedVideoUrl}?download=1`}
                      download
                      className="inline-flex items-center gap-1.5 px-3 min-h-[38px] rounded-xl bg-[#E55331] text-white text-xs font-semibold hover:bg-[#CF4526] transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Unduh MP4</span>
                    </a>
                  </div>
                  <video controls src={renderedVideoUrl} className="w-full max-h-[380px] rounded-xl bg-black" />
                </div>
              )}
            </div>
          )}

          {/* Sub-tab 2: Audio TTS, Transcribe & Cost-Guarded Music */}
          {subTab === 'audio' && (
            <div className="bg-[#14161B] rounded-2xl p-4 sm:p-5 divide-y divide-[#252932]">
              <div className="pb-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-[#F3F4F6]">Suara &amp; Narasi AI (TTS)</h2>
                  <ModelStatusBadge status={costGuard.geminiKeyConfigured ? 'ACTIVE' : 'NEEDS_SETUP'} />
                </div>
                <textarea
                  rows={3}
                  value={customVoiceText || activePlan?.narrationScript || ''}
                  onChange={(e) => setCustomVoiceText(e.target.value)}
                  placeholder="Masukkan naskah yang ingin dibacakan..."
                  className="w-full p-3 text-sm bg-[#1B1E26] text-[#F3F4F6] placeholder-[#6B7280] rounded-xl focus:outline-none"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={voicing}
                    onClick={() => handleGenerateVoice(customVoiceText || activePlan?.narrationScript)}
                    className="min-h-[44px] inline-flex items-center gap-2 px-4 text-xs font-semibold bg-[#E55331] text-white rounded-xl hover:bg-[#CF4526] disabled:opacity-50"
                  >
                    <Volume2 className="w-4 h-4" />
                    <span>{voicing ? 'Menghasilkan...' : 'Hasilkan Audio WAV'}</span>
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
                    className="min-h-[44px] inline-flex items-center gap-2 px-4 text-xs font-medium bg-[#1B1E26] text-[#F3F4F6] rounded-xl hover:bg-[#232732]"
                  >
                    <Play className="w-3.5 h-3.5 text-[#E55331]" />
                    <span>Pratinjau Suara</span>
                  </button>
                </div>
                {audioUrl && <audio controls src={audioUrl} className="w-full h-10 mt-2" />}
              </div>

              <div className="py-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-[#F3F4F6]">Transkrip Audio / Video</h2>
                  <ModelStatusBadge
                    status={
                      costGuard.providers?.groq ||
                      costGuard.geminiKeyConfigured ||
                      (costGuard.allowPaidModels && costGuard.providers?.deepgram)
                        ? 'ACTIVE'
                        : 'NEEDS_SETUP'
                    }
                  />
                </div>
                <label className="inline-flex items-center gap-2 px-4 min-h-[44px] text-xs font-medium bg-[#1B1E26] text-[#F3F4F6] rounded-xl cursor-pointer hover:bg-[#232732]">
                  <Mic className="w-4 h-4 text-[#E55331]" />
                  <span>{transcribing ? 'Mentranskripsi...' : 'Pilih Audio / Video (MP3, WAV, MP4)'}</span>
                  <input
                    type="file"
                    accept="audio/*,video/*"
                    className="hidden"
                    onChange={(e) => handleTranscribeUpload(e.target.files?.[0])}
                  />
                </label>
                {transcriptResult && (
                  <div className="p-3 rounded-xl bg-[#1B1E26] text-xs text-[#E5E7EB] whitespace-pre-wrap">
                    {transcriptResult}
                  </div>
                )}
              </div>

              <div className="pt-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Music className="w-4 h-4 text-[#9CA3AF]" />
                    <h2 className="text-sm font-semibold text-[#F3F4F6]">Musik AI (Lyria 3 — Opsional Berbayar)</h2>
                  </div>
                  <ModelStatusBadge status={costGuard.allowPaidModels ? 'LIMITED' : 'NEEDS_SETUP'} />
                </div>
                <p className="text-xs text-[#9CA3AF]">
                  Musik latar lembut FFmpeg tersedia gratis saat render video. Lyria AI terkunci Free Guard secara default.
                </p>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={paidMusicPrompt}
                    onChange={(e) => setPaidMusicPrompt(e.target.value)}
                    placeholder="Contoh: Musik akustik pagi ceria..."
                    className="flex-1 min-h-[44px] px-3 text-xs bg-[#1B1E26] text-[#F3F4F6] placeholder-[#6B7280] rounded-xl focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handlePaidMusicCall}
                    className="min-h-[44px] px-4 text-xs font-medium bg-[#1B1E26] text-[#F3F4F6] rounded-xl hover:bg-[#232732] whitespace-nowrap"
                  >
                    Coba Lyria Music
                  </button>
                </div>
                {paidMusicNotice && (
                  <p className="text-xs text-amber-300 bg-amber-500/10 p-2.5 rounded-xl">
                    {paidMusicNotice}{' '}
                    <button
                      type="button"
                      onClick={() => onNavigateTab('settings')}
                      className="underline font-semibold text-white"
                    >
                      Buka Pengaturan
                    </button>
                  </p>
                )}
                {paidMusicUrl && <audio controls src={paidMusicUrl} className="w-full h-10" />}
              </div>
            </div>
          )}

          {/* Sub-tab 3: FFmpeg Basic Video Editor */}
          {subTab === 'editor' && (
            <div className="bg-[#14161B] rounded-2xl p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#252932]">
                <div>
                  <h2 className="text-base font-semibold text-[#F3F4F6]">Editor Video Lokal (Rp 0)</h2>
                  <p className="text-xs text-[#9CA3AF] mt-0.5">
                    Potong durasi, ubah rasio, dan tambah judul video di server lokal.
                  </p>
                </div>
                <ModelStatusBadge status="ACTIVE" />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label htmlFor="editor-source-select" className="block font-medium text-[#9CA3AF] mb-1">
                    Video Studio
                  </label>
                  <select
                    id="editor-source-select"
                    value={editorSourceUrl}
                    onChange={(e) => {
                      setEditorSourceUrl(e.target.value);
                      setEditorFile(null);
                    }}
                    className="w-full min-h-[42px] px-3 bg-[#1B1E26] text-[#F3F4F6] rounded-xl focus:outline-none"
                  >
                    <option value="">-- Pilih dari hasil studio --</option>
                    {renderedVideoUrl && <option value={renderedVideoUrl}>Video Render Terbaru</option>}
                    {videoDownloads.map((asset) => (
                      <option key={asset.id} value={asset.url}>
                        {asset.name} ({asset.sizeLabel})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <span className="block font-medium text-[#9CA3AF] mb-1">Atau Unggah Sendiri</span>
                  <label className="w-full min-h-[42px] px-3 inline-flex items-center justify-between bg-[#1B1E26] rounded-xl cursor-pointer hover:bg-[#232732]">
                    <span className="truncate text-[#F3F4F6]">
                      {editorFile ? editorFile.name : 'Pilih MP4 / WebM / MOV'}
                    </span>
                    <span className="text-[#E55331] font-semibold shrink-0 ml-2">Telusuri</span>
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
                  <span className="block text-[#9CA3AF]">Mulai (dtk)</span>
                  <input
                    type="number"
                    min={0}
                    step={0.5}
                    value={editorStart}
                    onChange={(e) => setEditorStart(Number(e.target.value))}
                    className="w-full min-h-[40px] px-2.5 bg-[#1B1E26] text-[#F3F4F6] rounded-xl font-mono tabular-nums focus:outline-none"
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[#9CA3AF]">Selesai (dtk)</span>
                  <input
                    type="number"
                    min={1}
                    step={0.5}
                    value={editorEnd}
                    onChange={(e) => setEditorEnd(Number(e.target.value))}
                    className="w-full min-h-[40px] px-2.5 bg-[#1B1E26] text-[#F3F4F6] rounded-xl font-mono tabular-nums focus:outline-none"
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[#9CA3AF]">Rasio</span>
                  <select
                    value={editorAspect}
                    onChange={(e) => setEditorAspect(e.target.value as AspectRatioOption)}
                    className="w-full min-h-[40px] px-2.5 bg-[#1B1E26] text-[#F3F4F6] rounded-xl focus:outline-none"
                  >
                    <option value="9:16">9:16 Vertikal</option>
                    <option value="16:9">16:9 Lanskap</option>
                    <option value="1:1">1:1 Persegi</option>
                    <option value="4:3">4:3 Klasik</option>
                  </select>
                </label>
              </div>

              <div>
                <label htmlFor="editor-title-overlay" className="block text-xs text-[#9CA3AF] mb-1">
                  Teks Judul (Opsional)
                </label>
                <input
                  id="editor-title-overlay"
                  type="text"
                  value={editorTitleOverlay}
                  onChange={(e) => setEditorTitleOverlay(e.target.value)}
                  placeholder="Contoh: Tips Konten Harian"
                  className="w-full min-h-[42px] px-3 text-xs bg-[#1B1E26] text-[#F3F4F6] placeholder-[#6B7280] rounded-xl focus:outline-none"
                />
              </div>

              <button
                type="button"
                disabled={editorProcessing}
                onClick={handleEditVideo}
                className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-5 bg-[#E55331] text-white text-xs font-semibold rounded-xl hover:bg-[#CF4526] disabled:opacity-50"
              >
                <Scissors className="w-4 h-4" />
                <span>{editorProcessing ? 'Memproses Video...' : 'Proses & Ekspor Video'}</span>
              </button>

              {editorResultUrl && (
                <div className="pt-2 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[#F3F4F6]">Hasil Suntingan</span>
                    <a
                      href={`${editorResultUrl}?download=1`}
                      download
                      className="inline-flex items-center gap-1.5 px-3 min-h-[38px] rounded-xl bg-[#E55331] text-white text-xs font-semibold hover:bg-[#CF4526]"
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
      </div>

      {/* Modal 1: Scene Preview */}
      {previewScene && previewSceneIdx !== null && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Pratinjau Gambar Adegan ${previewScene.sceneNumber}`}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-[#14161B] rounded-2xl max-w-lg w-full overflow-hidden shadow-2xl text-[#F3F4F6]">
            <div className="px-4 py-3 border-b border-[#252932] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#F3F4F6]">
                Adegan {previewScene.sceneNumber}: {previewScene.title}
              </h3>
              <button
                type="button"
                onClick={() => setPreviewSceneIdx(null)}
                aria-label="Tutup pratinjau"
                className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-[#9CA3AF] hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3">
              {previewScene.referenceImageUrl && (
                <img
                  src={previewScene.referenceImageUrl}
                  alt={previewScene.title}
                  className="w-full max-h-[340px] object-contain rounded-xl bg-[#090A0D]"
                />
              )}
              <p className="text-xs text-[#9CA3AF]">{previewScene.visualPrompt}</p>
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    const idx = previewSceneIdx;
                    setPreviewSceneIdx(null);
                    openPickerForScene(idx);
                  }}
                  className="flex-1 min-h-[44px] px-3 text-xs font-semibold bg-[#F3F4F6] text-[#0C0D10] rounded-xl hover:bg-white"
                >
                  Ganti dari Referensi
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
                  className="min-h-[44px] px-3 text-xs font-semibold bg-rose-500/12 text-rose-300 rounded-xl hover:bg-rose-500/20"
                >
                  Hapus Foto
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal 2: Reference Picker */}
      {pickerSceneIdx !== null && pickerScene && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Pilih Foto untuk Adegan ${pickerScene.sceneNumber}`}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-[#14161B] rounded-2xl max-w-3xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-2xl text-[#F3F4F6]">
            <div className="px-4 py-3 border-b border-[#252932] flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-[#F3F4F6]">
                  Pilih Foto Adegan {pickerScene.sceneNumber}: {pickerScene.title}
                </h3>
                <p className="text-[11px] text-[#9CA3AF]">
                  Pilih gambar lalu tekan Gunakan Foto Ini.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPickerSceneIdx(null)}
                aria-label="Tutup pemilih foto"
                className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-[#9CA3AF] hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 overflow-y-auto grid grid-cols-1 md:grid-cols-12 gap-4">
              <div className="md:col-span-7 space-y-4">
                {pickerAiMatches.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-[#E55331]">Rekomendasi Adegan</p>
                    <div className="grid grid-cols-3 gap-2">
                      {pickerAiMatches.slice(0, 3).map((ref) => (
                        <button
                          key={`ai_${ref.id}`}
                          type="button"
                          onClick={() => setPickerPreviewRef(ref)}
                          className={`rounded-xl overflow-hidden text-left transition-all bg-[#1B1E26] ${
                            pickerPreviewRef?.id === ref.id
                              ? 'ring-2 ring-[#E55331]'
                              : 'hover:bg-[#232732]'
                          }`}
                        >
                          <img
                            src={ref.imageUrl}
                            alt={ref.name}
                            className="w-full h-20 object-cover object-top bg-[#090A0D]"
                          />
                          <span className="block px-2 py-1 text-[11px] font-medium truncate text-[#F3F4F6]">{ref.name}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="space-y-2">
                  <p className="text-xs font-semibold text-[#F3F4F6]">
                    Semua Referensi ({references.length})
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    {references.map((ref) => (
                      <button
                        key={ref.id}
                        type="button"
                        onClick={() => setPickerPreviewRef(ref)}
                        className={`rounded-xl overflow-hidden text-left transition-all bg-[#1B1E26] ${
                          pickerPreviewRef?.id === ref.id
                            ? 'ring-2 ring-[#E55331]'
                            : 'hover:bg-[#232732]'
                        }`}
                      >
                        <img
                          src={ref.imageUrl}
                          alt={ref.name}
                          className="w-full h-20 object-cover object-top bg-[#090A0D]"
                        />
                        <span className="block px-2 py-1 text-[11px] font-medium truncate text-[#F3F4F6]">{ref.name}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="md:col-span-5 p-3.5 rounded-xl bg-[#1B1E26] space-y-3 flex flex-col justify-between">
                {pickerPreviewRef ? (
                  <>
                    <div className="space-y-2">
                      <img
                        src={pickerPreviewRef.imageUrl}
                        alt={pickerPreviewRef.name}
                        className="w-full h-44 object-cover object-top rounded-xl bg-[#090A0D]"
                      />
                      <div>
                        <span className="text-[11px] font-medium text-[#E55331] capitalize">
                          {pickerPreviewRef.category}
                        </span>
                        <h4 className="text-sm font-semibold text-[#F3F4F6]">{pickerPreviewRef.name}</h4>
                        <p className="text-xs text-[#9CA3AF] mt-1">{pickerPreviewRef.description}</p>
                        <p className="text-[11px] text-[#9CA3AF] mt-1">
                          Konsistensi: {pickerPreviewRef.consistencyNotes}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={confirmPickerSelection}
                      className="w-full min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 bg-[#E55331] hover:bg-[#CF4526] text-white text-xs font-semibold rounded-xl transition-colors"
                    >
                      <Check className="w-4 h-4" />
                      <span>Gunakan Foto Ini</span>
                    </button>
                  </>
                ) : (
                  <p className="text-xs text-[#9CA3AF]">
                    Pilih salah satu gambar di sebelah kiri.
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
