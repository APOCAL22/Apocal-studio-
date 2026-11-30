import type { RouteEntry, StudioTab, VideoSubTab } from './types.ts';

export const ROOT_ROUTE: RouteEntry = {
  tab: 'photo',
  videoSubTab: 'storyboard',
  viralThumbnailOpen: false,
  photoEditorOpen: false,
};

export function routesEqual(a: RouteEntry, b: RouteEntry): boolean {
  return (
    a.tab === b.tab &&
    a.videoSubTab === b.videoSubTab &&
    Boolean(a.viralThumbnailOpen) === Boolean(b.viralThumbnailOpen) &&
    Boolean(a.photoEditorOpen) === Boolean(b.photoEditorOpen)
  );
}

export function isRootRoute(route: RouteEntry): boolean {
  return routesEqual(route, ROOT_ROUTE);
}

export function pushRoute(stack: RouteEntry[], next: RouteEntry): RouteEntry[] {
  const current = stack[stack.length - 1] ?? ROOT_ROUTE;
  if (routesEqual(current, next)) {
    return stack;
  }
  const trimmed = stack.slice(-24);
  return [...trimmed, next];
}

export function popRoute(stack: RouteEntry[]): { nextStack: RouteEntry[]; current: RouteEntry } {
  if (stack.length <= 1) {
    return { nextStack: [ROOT_ROUTE], current: ROOT_ROUTE };
  }
  const nextStack = stack.slice(0, stack.length - 1);
  return {
    nextStack,
    current: nextStack[nextStack.length - 1] ?? ROOT_ROUTE,
  };
}

export function getRouteLabel(route: RouteEntry): string {
  if (route.tab === 'photo') {
    return route.photoEditorOpen ? 'Editor Foto Kanvas' : 'Foto Studio';
  }
  if (route.tab === 'video') {
    const map: Record<VideoSubTab, string> = {
      storyboard: 'Video Studio',
      audio: 'Suara & Transkrip',
      editor: 'Editor Video FFmpeg',
    };
    return map[route.videoSubTab];
  }
  const tabMap: Record<StudioTab, string> = {
    photo: 'Foto Studio',
    video: 'Video Studio',
    clips: route.viralThumbnailOpen ? 'Pembuat Thumbnail Klip' : 'Klip Video',
    projects: 'Proyek Saya',
    settings: 'Pengaturan & AI Center',
  };
  return tabMap[route.tab];
}

export function routeToHash(route: RouteEntry): string {
  const params = new URLSearchParams();
  params.set('tab', route.tab);
  if (route.tab === 'video' && route.videoSubTab !== 'storyboard') {
    params.set('sub', route.videoSubTab);
  }
  if (route.tab === 'clips' && route.viralThumbnailOpen) {
    params.set('thumb', '1');
  }
  if (route.tab === 'photo' && route.photoEditorOpen) {
    params.set('editor', '1');
  }
  return `#${params.toString()}`;
}

export function hashToRoute(hash: string): RouteEntry {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  const params = new URLSearchParams(raw);
  const tabParam = params.get('tab');
  const subParam = params.get('sub');
  const thumbParam = params.get('thumb');
  const editorParam = params.get('editor');

  // Legacy hash mapping for full compatibility
  const legacyMap: Record<string, StudioTab> = {
    creative: 'video',
    viral: 'clips',
    library: 'projects',
    control: 'settings',
  };

  const validTabs = new Set<StudioTab>(['photo', 'video', 'clips', 'projects', 'settings']);
  const mappedTab = tabParam && legacyMap[tabParam] ? legacyMap[tabParam] : tabParam;
  const tab: StudioTab = validTabs.has(mappedTab as StudioTab) ? (mappedTab as StudioTab) : 'photo';

  const validSubs = new Set<VideoSubTab>(['storyboard', 'audio', 'editor']);
  const videoSubTab: VideoSubTab = validSubs.has(subParam as VideoSubTab)
    ? (subParam as VideoSubTab)
    : 'storyboard';

  return {
    tab,
    videoSubTab,
    viralThumbnailOpen: tab === 'clips' && thumbParam === '1',
    photoEditorOpen: tab === 'photo' && editorParam === '1',
  };
}
