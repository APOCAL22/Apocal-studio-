import type { CapabilityStatus, ModelIntegrationStatus, MomentCategory } from '../shared/types.ts';

export function StatusTag({ status }: { status: CapabilityStatus }) {
  const styles: Record<CapabilityStatus, string> = {
    WORKING: 'border-emerald-500/30 bg-emerald-500/12 text-emerald-300',
    DEMO: 'border-amber-500/30 bg-amber-500/12 text-amber-300',
    UNAVAILABLE: 'border-rose-500/30 bg-rose-500/12 text-rose-300',
    NEEDS_CONFIGURATION: 'border-[#323846] bg-[#1D212B] text-[#9CA3AF]',
  };

  const labels: Record<CapabilityStatus, string> = {
    WORKING: 'WORKING',
    DEMO: 'DEMO',
    UNAVAILABLE: 'UNAVAILABLE',
    NEEDS_CONFIGURATION: 'NEEDS SETUP',
  };

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 text-[10px] font-mono font-medium tracking-wide border rounded-md ${styles[status]} whitespace-nowrap shrink-0`}
    >
      {labels[status]}
    </span>
  );
}

export function ModelStatusBadge({ status }: { status: ModelIntegrationStatus }) {
  const styles: Record<ModelIntegrationStatus, string> = {
    ACTIVE: 'border-emerald-500/30 bg-emerald-500/12 text-emerald-300',
    LIMITED: 'border-amber-500/30 bg-amber-500/12 text-amber-300',
    DEMO: 'border-sky-500/30 bg-sky-500/12 text-sky-300',
    UNAVAILABLE: 'border-rose-500/30 bg-rose-500/12 text-rose-300',
    NEEDS_SETUP: 'border-[#323846] bg-[#1D212B] text-[#9CA3AF]',
    NOT_TESTED: 'border-violet-500/30 bg-violet-500/12 text-violet-300',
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
      className={`inline-flex items-center px-2 py-0.5 text-[10px] font-mono font-medium tracking-wide border rounded-md ${styles[status]} whitespace-nowrap shrink-0`}
    >
      {labels[status]}
    </span>
  );
}

export function MomentLabel({ category }: { category: MomentCategory }) {
  const map: Record<MomentCategory, { label: string; tone: string }> = {
    lucu: { label: 'Lucu', tone: 'text-amber-300' },
    emosional: { label: 'Emosional', tone: 'text-rose-300' },
    mengejutkan: { label: 'Mengejutkan', tone: 'text-[#F07154]' },
    informatif: { label: 'Informatif', tone: 'text-emerald-300' },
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
