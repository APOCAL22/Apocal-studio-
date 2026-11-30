import { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Coins, Cpu, ShieldCheck, Sparkles } from 'lucide-react';
import type {
  CostGuardState,
  CreditLedgerState,
  ProviderSelectionMode,
  StudioTarget,
  StudioTaskType,
} from '../shared/types.ts';
import { buildModelCatalog, directSmartAI } from '../shared/studioLogic.ts';
import { ModelStatusBadge } from './StatusTag.tsx';

interface ModelSelectorPanelProps {
  studio: StudioTarget;
  task: StudioTaskType;
  prompt: string;
  costGuard: CostGuardState;
  creditLedger: CreditLedgerState;
  selectionMode: ProviderSelectionMode;
  onSelectionModeChange: (mode: ProviderSelectionMode) => void;
  manualModelId: string;
  onManualModelIdChange: (modelId: string) => void;
  quotaConfirmed: boolean;
  onQuotaConfirmedChange: (confirmed: boolean) => void;
  onNavigateSettings?: () => void;
}

export function ModelSelectorPanel({
  studio,
  task,
  prompt,
  costGuard,
  creditLedger,
  selectionMode,
  onSelectionModeChange,
  manualModelId,
  onManualModelIdChange,
  quotaConfirmed,
  onQuotaConfirmedChange,
  onNavigateSettings,
}: ModelSelectorPanelProps) {
  const [showQuotaDetails, setShowQuotaDetails] = useState(false);

  const studioModels = useMemo(
    () =>
      buildModelCatalog(costGuard, creditLedger).filter((m) =>
        m.studioTargets.includes(studio)
      ),
    [studio, costGuard, creditLedger]
  );

  const plan = useMemo(
    () =>
      directSmartAI({
        studio,
        task,
        prompt,
        selectionMode,
        manualModelId: selectionMode === 'manual' ? manualModelId : undefined,
        costGuard,
        creditLedger,
      }),
    [studio, task, prompt, selectionMode, manualModelId, costGuard, creditLedger]
  );

  const needsQuotaConfirm = plan.estimatedUsage > 0 && plan.allowed;

  return (
    <div className="p-3 rounded-xl bg-[#1B1E26] space-y-2.5 text-xs">
      {/* Smart Mode vs Manual Mode Switch */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-medium text-[#D1D5DB]">
          <Cpu className="w-3.5 h-3.5 text-[#E55331]" />
          <span>Model AI</span>
        </div>
        <div className="inline-flex p-0.5 rounded-lg bg-[#14161B]">
          <button
            type="button"
            onClick={() => onSelectionModeChange('smart')}
            className={`px-2.5 min-h-[32px] rounded-md text-[11px] font-medium transition-colors inline-flex items-center gap-1 whitespace-nowrap ${
              selectionMode === 'smart'
                ? 'bg-[#E55331] text-white'
                : 'text-[#9CA3AF] hover:text-white'
            }`}
          >
            <Sparkles className="w-3 h-3" />
            <span>Smart</span>
          </button>
          <button
            type="button"
            onClick={() => onSelectionModeChange('manual')}
            className={`px-2.5 min-h-[32px] rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
              selectionMode === 'manual'
                ? 'bg-[#252932] text-white'
                : 'text-[#9CA3AF] hover:text-white'
            }`}
          >
            <span>Manual</span>
          </button>
        </div>
      </div>

      {/* Selected Model Info */}
      <div className="pt-2 border-t border-[#252932] space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="font-semibold text-[#F3F4F6] truncate">{plan.selectedModel.name}</p>
            <p className="text-[11px] text-[#9CA3AF] truncate">
              {plan.selectedModel.provider} · {plan.selectedModel.version}
            </p>
          </div>
          <ModelStatusBadge status={plan.selectedModel.integrationStatus} />
        </div>

        {selectionMode === 'manual' && (
          <select
            aria-label="Pilih model AI manual"
            value={manualModelId || plan.selectedModel.id}
            onChange={(e) => onManualModelIdChange(e.target.value)}
            className="w-full min-h-[38px] px-2.5 bg-[#14161B] text-[#F3F4F6] rounded-lg text-xs focus:outline-none"
          >
            {studioModels.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} · {m.estimatedCostLabel || (m.isPaidModel ? 'Berbayar' : 'Rp 0')} (
                {m.integrationStatus === 'NEEDS_SETUP' ? 'NEEDS SETUP' : m.integrationStatus})
              </option>
            ))}
          </select>
        )}

        <p className="text-[11px] text-[#9CA3AF] leading-relaxed">{plan.reason}</p>
      </div>

      {/* Compact Credit & Cost Guard Strip */}
      <div className="pt-2 border-t border-[#252932] space-y-2">
        <button
          type="button"
          onClick={() => setShowQuotaDetails((v) => !v)}
          className="w-full flex items-center justify-between gap-2 text-left min-h-[28px]"
        >
          <span className="font-medium text-[#D1D5DB] inline-flex items-center gap-1.5">
            <Coins className="w-3.5 h-3.5 text-[#E55331]" />
            <span>
              {plan.estimatedUsage === 0
                ? 'Gratis Lokal Rp 0'
                : plan.selectedModel.costTier === 'free-daily'
                ? `Gratis Harian · Sisa ${plan.remainingAfter} req`
                : `${plan.selectedModel.estimatedCostLabel || 'Berbayar'} · Sisa ${plan.remainingAfter} req`}
            </span>
          </span>
          <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[#9CA3AF]">
            <span>{costGuard.allowPaidModels ? 'Berbayar Aktif' : 'Rp 0'}</span>
            {showQuotaDetails ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </span>
        </button>

        {showQuotaDetails && (
          <div className="space-y-2 pt-1">
            <div className="grid grid-cols-3 gap-2 text-[11px] font-mono tabular-nums">
              <div className="p-2 rounded-lg bg-[#14161B]">
                <span className="block text-[#9CA3AF]">Saldo</span>
                <span className="font-semibold text-[#F3F4F6]">
                  {plan.estimatedUsage === 0 ? 'Rp 0' : `${plan.remainingBefore} req`}
                </span>
              </div>
              <div className="p-2 rounded-lg bg-[#14161B]">
                <span className="block text-[#9CA3AF]">Perkiraan</span>
                <span className="font-semibold text-[#E55331]">
                  {plan.estimatedUsage === 0 ? '0 kuota' : `~${plan.estimatedUsage} req`}
                </span>
              </div>
              <div className="p-2 rounded-lg bg-[#14161B]">
                <span className="block text-[#9CA3AF]">Setelah</span>
                <span className="font-semibold text-[#F3F4F6]">
                  {plan.estimatedUsage === 0 ? 'Tak Terbatas' : `${plan.remainingAfter} req`}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#9CA3AF]">
              <span>
                Promo: {creditLedger.promoCreditsStatus === 'unverified' ? '0' : creditLedger.promoCreditsRemaining}
              </span>
              {onNavigateSettings && (
                <button
                  type="button"
                  onClick={onNavigateSettings}
                  className="text-[#E55331] font-medium hover:underline"
                >
                  Atur Free Guard
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Explicit Confirmation before Quota-Consuming Run */}
      {needsQuotaConfirm && (
        <label className="flex items-start gap-2.5 pt-2 border-t border-[#252932] cursor-pointer min-h-[36px]">
          <input
            type="checkbox"
            checked={quotaConfirmed}
            onChange={(e) => onQuotaConfirmedChange(e.target.checked)}
            className="mt-0.5 w-4 h-4 accent-[#E55331]"
          />
          <span className="text-[11px] text-[#D1D5DB] leading-snug">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 inline mr-1" />
            Gunakan estimasi <strong>{plan.estimatedUsage} request</strong> kuota{' '}
            {plan.requiresPaidApproval ? 'berbayar' : 'gratis Rp 0'}.
          </span>
        </label>
      )}
    </div>
  );
}
