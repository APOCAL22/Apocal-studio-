import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Clapperboard,
  FolderOpen,
  Image as ImageIcon,
  RotateCcw,
  Scissors,
  Settings,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type {
  CostGuardState,
  CreativePlan,
  CreativeProject,
  CreditLedgerState,
  DownloadAsset,
  JobItem,
  ModelCatalogEntry,
  PhotoGalleryItem,
  ReferenceItem,
  RouteEntry,
  StudioBootstrapResponse,
  StudioTab,
  UploadedVideoInfo,
  VideoSubTab,
  ViralAnalysis,
} from './shared/types.ts';
import {
  ROOT_ROUTE,
  getRouteLabel,
  hashToRoute,
  isRootRoute,
  popRoute,
  pushRoute,
  routeToHash,
  routesEqual,
} from './shared/navigation.ts';
import { checkSceneContinuity } from './shared/studioLogic.ts';
import { apiFetch, clearSessionToken, setOnUnauthorized } from './lib/apiFetch.ts';
import { AssistantDrawer } from './components/AssistantDrawer.tsx';
import { AuthGate } from './components/AuthGate.tsx';
import { PhotoStudioView } from './components/PhotoStudioView.tsx';
import { ProjectsHubView } from './components/ProjectsHubView.tsx';
import { SettingsCenterView } from './components/SettingsCenterView.tsx';
import { VideoStudioView } from './components/VideoStudioView.tsx';
import { ViralClipStudioView } from './components/ViralClipStudioView.tsx';

interface AutoSaveDraft {
  prompt: string;
  activePlan: CreativePlan | null;
  videoInfo: UploadedVideoInfo | null;
  viralAnalysis: ViralAnalysis | null;
  audioUrl: string;
  renderedVideoUrl: string;
  savedAt: string;
}

const AUTOSAVE_KEY = 'apocal_studio_autosave';

const DEFAULT_COST_GUARD: CostGuardState = {
  allowPaidModels: false,
  dailyFreeCallsLimit: 120,
  dailyFreeCallsUsed: 0,
  maxUploadMb: 150,
  lastResetDate: '',
  geminiKeyConfigured: false,
};

const DEFAULT_CREDIT_LEDGER: CreditLedgerState = {
  freeQuotaUnit: 'request',
  freeQuotaRemaining: 120,
  freeQuotaLimit: 120,
  promoCreditsRemaining: 0,
  promoCreditsStatus: 'unverified',
  apocalInternalCredits: 1200,
  localProcessingCostRp: 0,
  resetScheduleLabel: 'Reset harian',
  transactions: [],
};

export default function App() {
  const [navStack, setNavStack] = useState<RouteEntry[]>(() => {
    if (typeof window !== 'undefined' && window.location.hash) {
      const initial = hashToRoute(window.location.hash);
      return isRootRoute(initial) ? [ROOT_ROUTE] : [ROOT_ROUTE, initial];
    }
    return [ROOT_ROUTE];
  });
  const currentRoute = navStack[navStack.length - 1] ?? ROOT_ROUTE;
  const activeTab = currentRoute.tab;
  const videoSubTab = currentRoute.videoSubTab;
  const viralThumbnailOpen = Boolean(currentRoute.viralThumbnailOpen);
  const pushedHistoryRef = useRef<number>(0);

  const [assistantOpen, setAssistantOpen] = useState(false);
  const [loadingBootstrap, setLoadingBootstrap] = useState(true);
  const [authChecking, setAuthChecking] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);
  const [requiresAuthSetup, setRequiresAuthSetup] = useState(false);
  const [envPasscodeConfigured, setEnvPasscodeConfigured] = useState(false);

  const [references, setReferences] = useState<ReferenceItem[]>([]);
  const [projects, setProjects] = useState<CreativeProject[]>([]);
  const [jobs, setJobs] = useState<JobItem[]>([]);
  const [downloads, setDownloads] = useState<DownloadAsset[]>([]);
  const [photoGallery, setPhotoGallery] = useState<PhotoGalleryItem[]>([]);
  const [costGuard, setCostGuard] = useState<CostGuardState>(DEFAULT_COST_GUARD);
  const [creditLedger, setCreditLedger] = useState<CreditLedgerState>(DEFAULT_CREDIT_LEDGER);
  const [modelCatalog, setModelCatalog] = useState<ModelCatalogEntry[]>([]);
  const [recovery, setRecovery] = useState<StudioBootstrapResponse['recovery']>(undefined);

  // Active workspace state (preserved across navigation + auto-saved)
  const [activeProjectId, setActiveProjectId] = useState<string>('');
  const [prompt, setPrompt] = useState('');
  const [activePlan, setActivePlan] = useState<CreativePlan | null>(null);
  const [audioUrl, setAudioUrl] = useState('');
  const [renderedVideoUrl, setRenderedVideoUrl] = useState('');
  const [videoInfo, setVideoInfo] = useState<UploadedVideoInfo | null>(null);
  const [viralAnalysis, setViralAnalysis] = useState<ViralAnalysis | null>(null);
  const [recoverableDraft, setRecoverableDraft] = useState<AutoSaveDraft | null>(null);
  const [lastSyncedSig, setLastSyncedSig] = useState<string>('');

  const workspaceSig = useMemo(
    () =>
      JSON.stringify({
        prompt,
        planId: activePlan?.id,
        sceneCount: activePlan?.scenes?.length ?? 0,
        scenes: activePlan?.scenes?.map((s) => ({
          id: s.id,
          img: s.referenceImageUrl,
          dur: s.durationSec,
          mot: s.motionInstruction,
          nar: s.narration,
          sub: s.subtitleText,
          vis: s.visualPrompt,
        })),
        audioUrl,
        renderedVideoUrl,
        videoId: videoInfo?.id,
      }),
    [prompt, activePlan, audioUrl, renderedVideoUrl, videoInfo]
  );

  const hasUnsavedWork = Boolean(
    (prompt.trim() || activePlan || renderedVideoUrl || videoInfo) && workspaceSig !== lastSyncedSig
  );

  const navigateTo = useCallback((next: RouteEntry) => {
    setNavStack((prev) => {
      const curr = prev[prev.length - 1] ?? ROOT_ROUTE;
      if (routesEqual(curr, next)) return prev;
      const updated = pushRoute(prev, next);
      if (typeof window !== 'undefined') {
        pushedHistoryRef.current += 1;
        window.history.pushState({ route: next }, '', routeToHash(next));
        if (curr.tab !== next.tab) {
          window.scrollTo({ top: 0, behavior: 'auto' });
        }
      }
      return updated;
    });
  }, []);

  const handleBack = useCallback(() => {
    if (navStack.length <= 1 && isRootRoute(currentRoute)) return;
    if (typeof window !== 'undefined' && pushedHistoryRef.current > 0) {
      window.history.back();
      return;
    }
    setNavStack((prev) => {
      const { nextStack, current } = popRoute(prev);
      if (typeof window !== 'undefined') {
        window.history.replaceState({ route: current }, '', routeToHash(current));
      }
      return nextStack;
    });
  }, [navStack.length, currentRoute]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.history.replaceState({ route: currentRoute }, '', routeToHash(currentRoute));
    const onPopState = (ev: PopStateEvent) => {
      if (pushedHistoryRef.current > 0) {
        pushedHistoryRef.current -= 1;
      }
      setNavStack((prev) => {
        if (prev.length > 1) {
          return popRoute(prev).nextStack;
        }
        const stateRoute = (ev.state as { route?: RouteEntry } | null)?.route;
        const resolved = stateRoute || hashToRoute(window.location.hash);
        return isRootRoute(resolved) ? [ROOT_ROUTE] : [ROOT_ROUTE, resolved];
      });
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!hasUnsavedWork) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [hasUnsavedWork]);

  const fetchBootstrap = useCallback(async () => {
    try {
      const res = await apiFetch('/api/studio/bootstrap');
      if (res.status === 401) {
        setAuthenticated(false);
        return;
      }
      if (!res.ok) return;
      const data = (await res.json()) as StudioBootstrapResponse;
      setReferences(data.references ?? []);
      setProjects(data.projects ?? []);
      setJobs(data.jobs ?? []);
      setDownloads(data.downloads ?? []);
      setPhotoGallery(data.photoGallery ?? []);
      setCostGuard(data.costGuard ?? DEFAULT_COST_GUARD);
      setCreditLedger(data.creditLedger ?? DEFAULT_CREDIT_LEDGER);
      setModelCatalog(data.modelCatalog ?? []);
      setRecovery(data.recovery);
      setAuthenticated(true);
    } finally {
      setLoadingBootstrap(false);
    }
  }, []);

  const checkAuthAndLoad = useCallback(async () => {
    setAuthChecking(true);
    try {
      const res = await apiFetch('/api/auth/status');
      if (res.ok) {
        const status = (await res.json()) as {
          authenticated: boolean;
          requiresSetup: boolean;
          envPasscodeConfigured: boolean;
        };
        setRequiresAuthSetup(Boolean(status.requiresSetup));
        setEnvPasscodeConfigured(Boolean(status.envPasscodeConfigured));
        setAuthenticated(Boolean(status.authenticated));
        if (status.authenticated) {
          await fetchBootstrap();
        } else {
          setLoadingBootstrap(false);
        }
      } else {
        setLoadingBootstrap(false);
      }
    } catch {
      setLoadingBootstrap(false);
    } finally {
      setAuthChecking(false);
    }
  }, [fetchBootstrap]);

  useEffect(() => {
    setOnUnauthorized(() => {
      clearSessionToken();
      setAuthenticated(false);
    });
    return () => setOnUnauthorized(null);
  }, []);

  useEffect(() => {
    checkAuthAndLoad();
    try {
      const raw = localStorage.getItem(AUTOSAVE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as AutoSaveDraft;
        if (parsed.prompt || parsed.activePlan || parsed.videoInfo) {
          setRecoverableDraft(parsed);
        }
      }
    } catch {
      // Ignore corrupt local draft
    }
  }, [checkAuthAndLoad]);

  // Auto-save active draft safely to localStorage + debounced project sync to server
  useEffect(() => {
    if (!prompt && !activePlan && !videoInfo && !viralAnalysis && !audioUrl && !renderedVideoUrl) {
      return;
    }
    const draft: AutoSaveDraft = {
      prompt,
      activePlan,
      videoInfo,
      viralAnalysis,
      audioUrl,
      renderedVideoUrl,
      savedAt: new Date().toISOString(),
    };
    try {
      localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(draft));
    } catch {
      // Ignore storage quota errors
    }

    if (!activePlan && !videoInfo) return;
    const timer = window.setTimeout(async () => {
      const projId = activeProjectId || activePlan?.id || videoInfo?.id || `proj_${Date.now()}`;
      if (!activeProjectId) setActiveProjectId(projId);
      const proj: CreativeProject = {
        id: projId,
        title: activePlan?.title || videoInfo?.originalName || 'Proyek Studio',
        mode: activePlan ? 'creative' : 'viral',
        prompt: prompt.trim() || activePlan?.title || 'Proyek APOCAL STUDIO',
        plan: activePlan || undefined,
        videoInfo: videoInfo || undefined,
        viralAnalysis: viralAnalysis || undefined,
        audioUrl: audioUrl || undefined,
        renderedVideoUrl: renderedVideoUrl || undefined,
        updatedAt: new Date().toISOString(),
      };
      if (!authenticated) return;
      try {
        const res = await apiFetch('/api/projects', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ project: proj }),
        });
        if (res.ok) {
          setLastSyncedSig(workspaceSig);
        }
      } catch {
        // Non-blocking auto-sync
      }
    }, 1200);

    return () => window.clearTimeout(timer);
  }, [
    prompt,
    activePlan,
    videoInfo,
    viralAnalysis,
    audioUrl,
    renderedVideoUrl,
    activeProjectId,
    workspaceSig,
    authenticated,
  ]);

  const handleRestoreDraft = () => {
    if (!recoverableDraft) return;
    setPrompt(recoverableDraft.prompt || '');
    setActivePlan(recoverableDraft.activePlan || null);
    setVideoInfo(recoverableDraft.videoInfo || null);
    setViralAnalysis(recoverableDraft.viralAnalysis || null);
    setAudioUrl(recoverableDraft.audioUrl || '');
    setRenderedVideoUrl(recoverableDraft.renderedVideoUrl || '');
    setRecoverableDraft(null);
  };

  const handleSaveProject = async (project: CreativeProject) => {
    setActiveProjectId(project.id);
    try {
      const res = await apiFetch('/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ project }),
      });
      if (res.ok) {
        setLastSyncedSig(workspaceSig);
        fetchBootstrap();
      }
    } catch {
      // Non-blocking save
    }
  };

  const handleLoadProject = (proj: CreativeProject) => {
    setActiveProjectId(proj.id);
    setPrompt(proj.prompt || '');
    setActivePlan(proj.plan || null);
    setVideoInfo(proj.videoInfo || null);
    setViralAnalysis(proj.viralAnalysis || null);
    setAudioUrl(proj.audioUrl || '');
    setRenderedVideoUrl(proj.renderedVideoUrl || '');
    navigateTo({
      tab: proj.mode === 'viral' ? 'clips' : proj.mode === 'photo' ? 'photo' : 'video',
      videoSubTab: 'storyboard',
      viralThumbnailOpen: false,
    });
  };

  const handleUseReferenceInPhotoStudio = (ref: ReferenceItem) => {
    setPrompt((prev) => prev || `Foto editorial menggunakan referensi ${ref.name}: ${ref.description}`);
    navigateTo({ tab: 'photo', videoSubTab: 'storyboard', viralThumbnailOpen: false });
  };

  const handleUseReferenceInVideoStudio = (ref: ReferenceItem, sceneIndex?: number) => {
    if (activePlan && activePlan.scenes.length > 0) {
      const targetIdx = typeof sceneIndex === 'number' && activePlan.scenes[sceneIndex] ? sceneIndex : 0;
      const nextScenes = activePlan.scenes.map((sc, i) =>
        i === targetIdx ? { ...sc, referenceId: ref.id, referenceImageUrl: ref.imageUrl } : sc
      );
      setActivePlan({
        ...activePlan,
        scenes: nextScenes,
        continuityIssues: checkSceneContinuity(nextScenes),
      });
    } else {
      setActivePlan({
        id: `plan_ref_${Date.now()}`,
        title: `Video dengan ${ref.name}`,
        summary: `Storyboard menggunakan referensi ${ref.name}.`,
        targetFormat: '9:16',
        mood: 'Autentik dan konsisten',
        musicDirection: 'Akustik santai',
        hookSuggestion: `Perkenalkan ${ref.name} dalam 3 detik pertama.`,
        captionSuggestion: `${ref.description}`,
        hashtags: ['#ApocalStudio'],
        narrationScript: `${ref.name}. ${ref.description}`,
        scenes: [
          {
            id: `sc_${Date.now()}_1`,
            sceneNumber: 1,
            title: ref.name,
            visualPrompt: ref.description,
            motionInstruction: 'zoom-in',
            narration: ref.description,
            subtitleText: ref.description,
            cameraAngle: 'Medium shot',
            lightingMood: 'Hangat alami',
            durationSec: 4,
            colorHex: '#1E293B',
            referenceId: ref.id,
            referenceImageUrl: ref.imageUrl,
            transition: 'fade',
          },
        ],
        matchedReferenceIds: [ref.id],
        continuityIssues: [],
        qualityNotes: [ref.consistencyNotes],
        modelUsed: 'manual-reference',
        capabilityStatus: 'WORKING',
        createdAt: new Date().toISOString(),
      });
    }
    navigateTo({ tab: 'video', videoSubTab: 'storyboard', viralThumbnailOpen: false });
  };

  const handleAssetSaved = (asset: DownloadAsset) => {
    setDownloads((prev) => [asset, ...prev.filter((d) => d.id !== asset.id)]);
  };

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const navItems: Array<{ id: StudioTab; label: string; shortLabel: string; icon: typeof ImageIcon }> = [
    { id: 'photo', label: 'Foto Studio', shortLabel: 'Foto', icon: ImageIcon },
    { id: 'video', label: 'Video Studio', shortLabel: 'Video', icon: Clapperboard },
    { id: 'clips', label: 'Klip Video', shortLabel: 'Klip', icon: Scissors },
    { id: 'projects', label: 'Proyek Saya', shortLabel: 'Proyek', icon: FolderOpen },
  ];

  const handleLogout = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } finally {
      clearSessionToken();
      setAuthenticated(false);
      setRequiresAuthSetup(false);
    }
  };

  if (authChecking) {
    return (
      <div className="min-h-screen bg-[#0C0D10] text-[#F3F4F6] flex items-center justify-center p-4">
        <div className="px-5 py-4 rounded-xl bg-[#14161B] text-sm text-[#9CA3AF]">
          Memeriksa sesi studio...
        </div>
      </div>
    );
  }

  if (!authenticated) {
    return (
      <AuthGate
        requiresSetup={requiresAuthSetup}
        envPasscodeConfigured={envPasscodeConfigured}
        onAuthenticated={() => {
          setAuthenticated(true);
          setRequiresAuthSetup(false);
          setLoadingBootstrap(true);
          fetchBootstrap();
        }}
      />
    );
  }

  const showBackBar = !isRootRoute(currentRoute);
  const prevRoute = navStack.length > 1 ? navStack[navStack.length - 2] : ROOT_ROUTE;

  return (
    <div className="min-h-screen flex bg-[#0C0D10] text-[#F3F4F6]">
      {/* Desktop Left Sidebar */}
      <aside
        aria-label="Navigasi Sidebar Desktop"
        className="hidden md:flex md:w-56 lg:w-60 shrink-0 flex-col justify-between bg-[#0E1014] border-r border-[#1E222B] sticky top-0 h-screen p-4"
      >
        <div className="space-y-6">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              navigateTo(ROOT_ROUTE);
            }}
            className="block px-2 py-1"
          >
            <span className="font-display text-base font-bold tracking-tight text-[#F3F4F6] block">
              APOCAL STUDIO
            </span>
          </a>

          <nav aria-label="Menu Utama Studio" className="space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() =>
                    navigateTo({
                      tab: item.id,
                      videoSubTab: item.id === 'video' ? videoSubTab : 'storyboard',
                      viralThumbnailOpen: false,
                    })
                  }
                  className={`w-full min-h-[44px] px-3 rounded-xl flex items-center gap-3 text-sm font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#181B22] text-[#F3F4F6]'
                      : 'bg-transparent text-[#9CA3AF] hover:bg-[#14161B] hover:text-white'
                  }`}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#E55331]' : 'text-[#9CA3AF]'}`} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="space-y-1.5 pt-4 border-t border-[#1E222B]">
          <p className="px-3 pb-1.5 text-[11px] text-[#9CA3AF] font-mono tabular-nums">
            {costGuard.allowPaidModels ? 'Berbayar Aktif' : 'Mode Rp 0'} · {creditLedger.freeQuotaRemaining}/{creditLedger.freeQuotaLimit} req
          </p>

          <button
            type="button"
            onClick={() =>
              navigateTo({ tab: 'settings', videoSubTab: 'storyboard', viralThumbnailOpen: false })
            }
            className={`w-full min-h-[42px] px-3 rounded-xl flex items-center gap-2.5 text-xs font-medium transition-colors ${
              activeTab === 'settings'
                ? 'bg-[#181B22] text-[#F3F4F6]'
                : 'bg-transparent text-[#9CA3AF] hover:bg-[#14161B] hover:text-white'
            }`}
          >
            <Settings className="w-4 h-4 shrink-0" />
            <span>Pengaturan</span>
          </button>

          <button
            type="button"
            onClick={() => setAssistantOpen(true)}
            className="w-full min-h-[42px] px-3 rounded-xl flex items-center gap-2.5 text-xs font-medium text-[#9CA3AF] hover:bg-[#14161B] hover:text-white transition-colors"
          >
            <Sparkles className="w-4 h-4 text-[#E55331] shrink-0" />
            <span>Asisten AI</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Minimal Header (52px mobile / 52px desktop) */}
        <header className="sticky top-0 z-30 h-[52px] bg-[#0C0D10]/95 backdrop-blur-md border-b border-[#1E222B]">
          <div className="max-w-6xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <a
                href="#top"
                onClick={(e) => {
                  e.preventDefault();
                  navigateTo(ROOT_ROUTE);
                }}
                className="md:hidden font-display text-sm font-bold tracking-wider text-[#F3F4F6] whitespace-nowrap shrink-0"
              >
                APOCAL STUDIO
              </a>

              {showBackBar ? (
                <button
                  type="button"
                  onClick={handleBack}
                  className="hidden md:inline-flex items-center gap-1.5 text-xs font-medium text-[#9CA3AF] hover:text-white transition-colors whitespace-nowrap"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>{getRouteLabel(prevRoute)}</span>
                </button>
              ) : (
                <span className="hidden md:inline text-xs font-medium text-[#9CA3AF]">
                  {getRouteLabel(currentRoute)}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Menu Studio"
                className="md:hidden inline-flex items-center justify-center min-h-[44px] min-w-[44px] text-[#D1D5DB] hover:text-white rounded-xl transition-colors"
              >
                <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <line x1="5" y1="9" x2="19" y2="9" />
                  <line x1="5" y1="15" x2="14" y2="15" />
                </svg>
              </button>

              <button
                type="button"
                onClick={() => setAssistantOpen(true)}
                className="hidden md:inline-flex items-center gap-1.5 px-3 min-h-[36px] text-xs font-medium text-[#D1D5DB] hover:text-white hover:bg-[#14161B] rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#E55331]" />
                <span>Asisten AI</span>
              </button>
            </div>
          </div>
        </header>

        {/* Main Workspace */}
        <main id="top" className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-5 pb-24 md:pb-10 space-y-5">
          {showBackBar && activeTab === 'settings' && (
            <div className="md:hidden flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={handleBack}
                className="inline-flex items-center gap-1.5 min-h-[40px] text-xs font-medium text-[#D1D5DB] hover:text-white"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Kembali</span>
              </button>
              <span className="text-xs text-[#9CA3AF] truncate">{getRouteLabel(currentRoute)}</span>
            </div>
          )}

          {recoverableDraft && (
            <div className="px-4 py-3 rounded-xl bg-[#14161B] flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-[#9CA3AF]">
                <span className="font-medium text-[#F3F4F6]">Draf tersimpan</span>
                <span className="ml-2">{new Date(recoverableDraft.savedAt).toLocaleTimeString('id-ID')}</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleRestoreDraft}
                  className="inline-flex items-center gap-1.5 px-3 min-h-[38px] bg-[#E55331] text-white text-xs font-semibold rounded-lg hover:bg-[#CF4526]"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Pulihkan</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRecoverableDraft(null)}
                  className="px-2.5 min-h-[38px] text-xs text-[#9CA3AF] hover:text-white"
                >
                  Tutup
                </button>
              </div>
            </div>
          )}

          {loadingBootstrap ? (
            <div className="py-12 text-center text-sm text-[#9CA3AF]">
              Memuat studio...
            </div>
          ) : (
            <>
              {activeTab === 'photo' && (
                <PhotoStudioView
                  references={references}
                  photoGallery={photoGallery}
                  costGuard={costGuard}
                  creditLedger={creditLedger}
                  prompt={prompt}
                  onPromptChange={setPrompt}
                  onAssetSaved={handleAssetSaved}
                  onPhotoGalleryChange={setPhotoGallery}
                  onRefreshBootstrap={fetchBootstrap}
                  onNavigateTab={(tab) =>
                    navigateTo({ tab, videoSubTab: 'storyboard', viralThumbnailOpen: false })
                  }
                />
              )}

              {activeTab === 'video' && (
                <VideoStudioView
                  subTab={videoSubTab}
                  onSubTabChange={(sub: VideoSubTab) =>
                    navigateTo({ tab: 'video', videoSubTab: sub, viralThumbnailOpen: false })
                  }
                  references={references}
                  downloads={downloads}
                  costGuard={costGuard}
                  creditLedger={creditLedger}
                  prompt={prompt}
                  onPromptChange={setPrompt}
                  activePlan={activePlan}
                  onPlanChange={setActivePlan}
                  audioUrl={audioUrl}
                  onAudioUrlChange={setAudioUrl}
                  renderedVideoUrl={renderedVideoUrl}
                  onRenderedVideoUrlChange={setRenderedVideoUrl}
                  onSaveProject={handleSaveProject}
                  onAssetSaved={handleAssetSaved}
                  onRefreshBootstrap={fetchBootstrap}
                  onNavigateTab={(tab) =>
                    navigateTo({ tab, videoSubTab: 'storyboard', viralThumbnailOpen: false })
                  }
                />
              )}

              {activeTab === 'clips' && (
                <ViralClipStudioView
                  costGuard={costGuard}
                  creditLedger={creditLedger}
                  references={references}
                  existingVideoProjects={projects}
                  videoInfo={videoInfo}
                  onVideoInfoChange={setVideoInfo}
                  analysis={viralAnalysis}
                  onAnalysisChange={setViralAnalysis}
                  showThumbStudio={viralThumbnailOpen}
                  onShowThumbStudioChange={(open) =>
                    navigateTo({ tab: 'clips', videoSubTab: 'storyboard', viralThumbnailOpen: open })
                  }
                  onAssetSaved={handleAssetSaved}
                  onRefreshBootstrap={fetchBootstrap}
                  onNavigateTab={(tab) =>
                    navigateTo({ tab, videoSubTab: 'storyboard', viralThumbnailOpen: false })
                  }
                />
              )}

              {activeTab === 'projects' && (
                <ProjectsHubView
                  references={references}
                  projects={projects}
                  photoGallery={photoGallery}
                  jobs={jobs}
                  downloads={downloads}
                  activeScenes={activePlan?.scenes ?? []}
                  onUseReferenceInVideoStudio={handleUseReferenceInVideoStudio}
                  onUseReferenceInPhotoStudio={handleUseReferenceInPhotoStudio}
                  onLoadProject={handleLoadProject}
                  onOpenPhotoStudio={() =>
                    navigateTo({ tab: 'photo', videoSubTab: 'storyboard', viralThumbnailOpen: false })
                  }
                  onRefreshBootstrap={fetchBootstrap}
                />
              )}

              {activeTab === 'settings' && (
                <SettingsCenterView
                  costGuard={costGuard}
                  creditLedger={creditLedger}
                  modelCatalog={modelCatalog}
                  recovery={recovery}
                  envPasscodeConfigured={envPasscodeConfigured}
                  onLogout={handleLogout}
                  onRefreshBootstrap={fetchBootstrap}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Mobile Compact Menu Sheet */}
      {mobileMenuOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Menu Studio"
          className="md:hidden fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div
            className="w-full bg-[#14161B] border-t border-[#252932] rounded-t-3xl p-4 pb-8 space-y-2"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 bg-[#2F3542] rounded-full mx-auto mb-3" />
            <div className="px-3 py-2 flex items-center justify-between text-xs text-[#9CA3AF]">
              <span className="inline-flex items-center gap-1.5 text-[#F3F4F6] font-medium">
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                <span>{costGuard.allowPaidModels ? 'Mode Berbayar Aktif' : 'Mode Gratis Rp 0'}</span>
              </span>
              <span className="font-mono tabular-nums">
                {creditLedger.freeQuotaRemaining}/{creditLedger.freeQuotaLimit} req
              </span>
            </div>

            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                setAssistantOpen(true);
              }}
              className="w-full min-h-[48px] px-3.5 rounded-xl bg-[#1B1E26] text-[#F3F4F6] flex items-center gap-3 text-sm font-medium"
            >
              <Sparkles className="w-4 h-4 text-[#E55331]" />
              <span>Asisten Kreatif AI</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                navigateTo({ tab: 'settings', videoSubTab: 'storyboard', viralThumbnailOpen: false });
              }}
              className="w-full min-h-[48px] px-3.5 rounded-xl bg-[#1B1E26] text-[#F3F4F6] flex items-center gap-3 text-sm font-medium"
            >
              <Settings className="w-4 h-4 text-[#9CA3AF]" />
              <span>Pengaturan &amp; AI Center</span>
            </button>

            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="w-full min-h-[44px] text-xs font-medium text-[#9CA3AF] pt-1"
            >
              Tutup
            </button>
          </div>
        </div>
      )}

      {/* Mobile Android 4 Primary Menus Bottom Bar (64px) */}
      <nav
        aria-label="Navigasi Bawah"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-16 pb-safe bg-[#0C0D10]/95 backdrop-blur-md border-t border-[#1E222B] grid grid-cols-4 items-center"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() =>
                navigateTo({
                  tab: item.id,
                  videoSubTab: item.id === 'video' ? videoSubTab : 'storyboard',
                  viralThumbnailOpen: false,
                })
              }
              className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
                active ? 'text-[#E55331]' : 'text-[#9CA3AF]'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="truncate max-w-[72px]">{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>

      {/* Central AI Assistant */}
      <AssistantDrawer
        open={assistantOpen}
        onClose={() => setAssistantOpen(false)}
        activeTab={activeTab}
        onApplySuggestion={(tab, suggestedPrompt) => {
          navigateTo({ tab, videoSubTab: 'storyboard', viralThumbnailOpen: false });
          if (suggestedPrompt) setPrompt(suggestedPrompt);
        }}
      />
    </div>
  );
}
