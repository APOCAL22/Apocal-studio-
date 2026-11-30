import type { CreativeSubTab, RouteEntry, StudioTab } from './types.ts';

export const ROOT_ROUTE: RouteEntry = {
  tab: 'creative',
  creativeSubTab: 'storyboard',
  viralThumbnailOpen: false,
};

export function routesEqual(a: RouteEntry, b: RouteEntry): boolean {
  return (
    a.tab === b.tab &&
    a.creativeSubTab === b.creativeSubTab &&
    Boolean(a.viralThumbnailOpen) === Boolean(b.viralThumbnailOpen)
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
  if (route.tab === 'creative') {
    const map: Record<CreativeSubTab, string> = {
      storyboard: 'Studio Kreatif',
      audio: 'Suara & Musik',
      image: 'Gambar & Thumbnail',
      editor: 'Editor Video Dasar',
    };
    return map[route.creativeSubTab];
  }
  const tabMap: Record<StudioTab, string> = {
    creative: 'Studio Kreatif',
    viral: route.viralThumbnailOpen ? 'Pembuat Thumbnail Klip' : 'Klip Viral',
    library: 'Pustaka & Proyek',
    control: 'Kontrol & Biaya',
  };
  return tabMap[route.tab];
}

export function routeToHash(route: RouteEntry): string {
  const params = new URLSearchParams();
  params.set('tab', route.tab);
  if (route.tab === 'creative' && route.creativeSubTab !== 'storyboard') {
    params.set('sub', route.creativeSubTab);
  }
  if (route.tab === 'viral' && route.viralThumbnailOpen) {
    params.set('thumb', '1');
  }
  return `#${params.toString()}`;
}

export function hashToRoute(hash: string): RouteEntry {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  const params = new URLSearchParams(raw);
  const tabParam = params.get('tab');
  const subParam = params.get('sub');
  const thumbParam = params.get('thumb');

  const validTabs = new Set<StudioTab>(['creative', 'viral', 'library', 'control']);
  const validSubs = new Set<CreativeSubTab>(['storyboard', 'audio', 'image', 'editor']);

  const tab: StudioTab = validTabs.has(tabParam as StudioTab) ? (tabParam as StudioTab) : 'creative';
  const creativeSubTab: CreativeSubTab = validSubs.has(subParam as CreativeSubTab)
    ? (subParam as CreativeSubTab)
    : 'storyboard';

  return {
    tab,
    creativeSubTab,
    viralThumbnailOpen: tab === 'viral' && thumbParam === '1',
  };
}
