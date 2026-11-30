import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Clapperboard,
  FolderOpen,
  Image as ImageIcon,
  RotateCcw,
  Scissors,
  Settings,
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

  const navItems: Array<{ id: StudioTab; label: string; shortLabel: string; icon: typeof ImageIcon }> = [
    { id: 'photo', label: 'Foto Studio', shortLabel: 'Foto', icon: ImageIcon },
    { id: 'video', label: 'Video Studio', shortLabel: 'Video', icon: Clapperboard },
    { id: 'clips', label: 'Klip Video', shortLabel: 'Klip Video', icon: Scissors },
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
      <div className="min-h-screen bg-[#F7F7F5] text-[#141413] flex items-center justify-center p-4">
        <div className="p-6 rounded-2xl bg-white border border-[#E5E5E0] text-sm text-[#5C5C57]">
          Memeriksa sesi keamanan APOCAL STUDIO...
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
    <div className="min-h-screen flex flex-col bg-[#F7F7F5] text-[#141413]">
      {/* Top Bar: Brand + 4 Primary Studios + Settings & Assistant */}
      <header className="sticky top-0 z-30 h-[52px] md:h-16 bg-white/95 backdrop-blur-md border-b border-[#E5E5E0]">
        <div className="max-w-7xl mx-auto h-full px-3 sm:px-6 flex items-center justify-between gap-4">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              navigateTo(ROOT_ROUTE);
            }}
            className="font-display text-base sm:text-lg font-bold tracking-tight text-[#141413] whitespace-nowrap shrink-0"
          >
            APOCAL STUDIO
          </a>

          <nav aria-label="Navigasi Utama" className="hidden md:flex items-center gap-6">
            {navItems.map((item) => (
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
                className={`text-sm font-medium transition-colors whitespace-nowrap shrink-0 py-1 border-b-2 ${
                  activeTab === item.id
                    ? 'text-[#141413] border-[#D94826]'
                    : 'text-[#5C5C57] border-transparent hover:text-[#141413]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                navigateTo({ tab: 'settings', videoSubTab: 'storyboard', viralThumbnailOpen: false })
              }
              aria-label="Pengaturan & AI Provider"
              className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 min-h-[38px] text-xs font-medium rounded-xl border transition-colors whitespace-nowrap ${
                activeTab === 'settings'
                  ? 'bg-[#141413] text-white border-[#141413]'
                  : 'bg-white text-[#141413] border-[#E5E5E0] hover:border-[#141413]'
              }`}
            >
              <Settings className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Pengaturan</span>
            </button>
            <button
              type="button"
              onClick={() => setAssistantOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 min-h-[38px] bg-[#141413] hover:bg-[#2C2C29] text-white text-xs font-semibold rounded-xl transition-colors whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#D94826]" />
              <span>Asisten</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Workspace */}
      <main id="top" className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-4 pb-24 md:pb-10 space-y-4">
        {showBackBar && (
          <div className="flex items-center justify-between gap-3 py-1">
            <button
              type="button"
              onClick={handleBack}
              className="inline-flex items-center gap-2 px-3.5 min-h-[40px] bg-white border border-[#E5E5E0] hover:border-[#141413] text-xs font-semibold text-[#141413] rounded-xl transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Kembali ke {getRouteLabel(prevRoute)}</span>
            </button>
            <span className="text-xs font-medium text-[#5C5C57] truncate">
              {getRouteLabel(currentRoute)}
            </span>
          </div>
        )}

        {recoverableDraft && (
          <div className="p-3.5 rounded-2xl bg-white border border-[#D8D8D2] flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs">
              <span className="font-semibold text-[#141413]">Draf Tersimpan Otomatis Ditemukan</span>
              <span className="text-[#5C5C57] ml-2">
                {new Date(recoverableDraft.savedAt).toLocaleTimeString('id-ID')}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleRestoreDraft}
                className="inline-flex items-center gap-1.5 px-3 min-h-[38px] bg-[#D94826] text-white text-xs font-semibold rounded-xl"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Pulihkan Draf</span>
              </button>
              <button
                type="button"
                onClick={() => setRecoverableDraft(null)}
                className="px-3 min-h-[38px] text-xs font-medium text-[#5C5C57] hover:text-[#141413]"
              >
                Abaikan
              </button>
            </div>
          </div>
        )}

        {loadingBootstrap ? (
          <div className="p-8 rounded-2xl bg-white border border-[#E5E5E0] text-center text-sm text-[#5C5C57]">
            Memuat ruang kerja APOCAL STUDIO...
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
                jobs={jobs}
                downloads={downloads}
                activeScenes={activePlan?.scenes ?? []}
                onUseReferenceInVideoStudio={handleUseReferenceInVideoStudio}
                onUseReferenceInPhotoStudio={handleUseReferenceInPhotoStudio}
                onLoadProject={handleLoadProject}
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

      {/* Mobile Android 4 Primary Menus Bottom Bar (64px) */}
      <nav
        aria-label="Navigasi Bawah"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-16 pb-safe bg-white/95 backdrop-blur-md border-t border-[#E5E5E0] grid grid-cols-4 items-center"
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
                active ? 'text-[#D94826]' : 'text-[#5C5C57]'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="truncate max-w-[76px]">{item.shortLabel}</span>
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
