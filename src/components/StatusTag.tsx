import type { CapabilityStatus, ModelIntegrationStatus, MomentCategory } from '../shared/types.ts';

export function StatusTag({ status }: { status: CapabilityStatus }) {
  const styles: Record<CapabilityStatus, string> = {
    WORKING: 'border-emerald-700/25 bg-emerald-50 text-emerald-800',
    DEMO: 'border-amber-700/25 bg-amber-50 text-amber-800',
    UNAVAILABLE: 'border-rose-700/25 bg-rose-50 text-rose-800',
    NEEDS_CONFIGURATION: 'border-stone-300 bg-stone-100 text-stone-700',
  };

  const labels: Record<CapabilityStatus, string> = {
    WORKING: 'WORKING',
    DEMO: 'DEMO',
    UNAVAILABLE: 'UNAVAILABLE',
    NEEDS_CONFIGURATION: 'NEEDS CONFIGURATION',
  };

  return (
    <span
      className={`inline-flex items-center px-1.5 py-0.5 text-[10px] font-mono font-medium tracking-wide border rounded ${styles[status]} whitespace-nowrap shrink-0`}
    >
      {labels[status]}
    </span>
  );
}

export function ModelStatusBadge({ status }: { status: ModelIntegrationStatus }) {
  const styles: Record<ModelIntegrationStatus, string> = {
    ACTIVE: 'border-emerald-700/25 bg-emerald-50 text-emerald-800',
    LIMITED: 'border-amber-700/25 bg-amber-50 text-amber-800',
    DEMO: 'border-sky-700/25 bg-sky-50 text-sky-800',
    UNAVAILABLE: 'border-rose-700/25 bg-rose-50 text-rose-800',
    NEEDS_SETUP: 'border-stone-300 bg-stone-100 text-stone-700',
    NOT_TESTED: 'border-purple-700/25 bg-purple-50 text-purple-800',
  };

  const labels: Record<ModelIntegrationStatus, string> = {
    ACTIVE: 'ACTIVE',
    LIMITED: 'LIMITED',
    DEMO: 'DEMO',
    UNAVAILABLE: 'UNAVAILABLE',
    NEEDS_SETUP: 'NEEDS SETUP',
    NOT_TESTED: 'NOT TESTED',
  };

  return (
    <span
      className={`inline-flex items-center px-1.5 py-0.5 text-[10px] font-mono font-medium tracking-wide border rounded ${styles[status]} whitespace-nowrap shrink-0`}
    >
      {labels[status]}
    </span>
  );
}

export function MomentLabel({ category }: { category: MomentCategory }) {
  const map: Record<MomentCategory, { label: string; tone: string }> = {
    lucu: { label: 'Lucu', tone: 'text-amber-700' },
    emosional: { label: 'Emosional', tone: 'text-rose-700' },
    mengejutkan: { label: 'Mengejutkan', tone: 'text-[#D94826]' },
    informatif: { label: 'Informatif', tone: 'text-emerald-700' },
  };
  const item = map[category] || map.informatif;
  return <span className={`font-semibold ${item.tone}`}>{item.label}</span>;
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}
