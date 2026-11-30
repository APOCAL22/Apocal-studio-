import { useMemo } from 'react';
import { Coins, Cpu, ShieldCheck, Sparkles } from 'lucide-react';
import type {
  CostGuardState,
  CreditLedgerState,
  ProviderSelectionMode,
  StudioTarget,
  StudioTaskType,
} from '../shared/types.ts';
import { directSmartAI } from '../shared/studioLogic.ts';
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

  // Filter compatible models for manual mode dropdown
  const studioModels = useMemo(() => {
    const res = directSmartAI({
      studio,
      task,
      prompt: '',
      selectionMode: 'smart',
      costGuard,
      creditLedger,
    });
    void res;
    // Use buildModelCatalog indirectly through allowed targets by importing? Actually pass filtered choices:
    return [plan.selectedModel, plan.fallbackModel].filter(
      (x): x is NonNullable<typeof x> => Boolean(x)
    );
  }, [studio, task, costGuard, creditLedger, plan.selectedModel, plan.fallbackModel]);

  const needsQuotaConfirm = plan.estimatedUsage > 0 && plan.allowed;

  return (
    <div className="p-3.5 rounded-xl bg-[#F7F7F5] border border-[#E5E5E0] space-y-3 text-xs">
      {/* Row 1: Smart Mode vs Manual Mode Switch */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-semibold text-[#141413]">
          <Cpu className="w-3.5 h-3.5 text-[#D94826]" />
          <span>Pemilihan AI</span>
        </div>
        <div className="inline-flex p-0.5 rounded-lg bg-white border border-[#E5E5E0]">
          <button
            type="button"
            onClick={() => onSelectionModeChange('smart')}
            className={`px-2.5 min-h-[32px] rounded-md text-[11px] font-semibold transition-colors inline-flex items-center gap-1 ${
              selectionMode === 'smart'
                ? 'bg-[#141413] text-white'
                : 'text-[#5C5C57] hover:text-[#141413]'
            }`}
          >
            <Sparkles className="w-3 h-3" />
            <span>Smart Mode</span>
          </button>
          <button
            type="button"
            onClick={() => onSelectionModeChange('manual')}
            className={`px-2.5 min-h-[32px] rounded-md text-[11px] font-semibold transition-colors ${
              selectionMode === 'manual'
                ? 'bg-[#141413] text-white'
                : 'text-[#5C5C57] hover:text-[#141413]'
            }`}
          >
            <span>Manual</span>
          </button>
        </div>
      </div>

      {/* Selected Model Card */}
      <div className="p-2.5 rounded-lg bg-white border border-[#E5E5E0] space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="font-semibold text-[#141413] truncate">{plan.selectedModel.name}</p>
            <p className="text-[11px] text-[#5C5C57] truncate">
              {plan.selectedModel.provider} · {plan.selectedModel.version}
            </p>
          </div>
          <ModelStatusBadge status={plan.selectedModel.integrationStatus} />
        </div>

        {selectionMode === 'manual' && studioModels.length > 0 && (
          <div className="pt-1">
            <label className="block text-[11px] text-[#5C5C57] mb-1">
              Pilih model manual untuk tugas ini:
            </label>
            <select
              aria-label="Pilih model AI manual"
              value={manualModelId || plan.selectedModel.id}
              onChange={(e) => onManualModelIdChange(e.target.value)}
              className="w-full min-h-[36px] px-2.5 bg-[#F7F7F5] border border-[#D8D8D2] rounded-lg text-xs"
            >
              {studio === 'photo' ? (
                <>
                  <option value="html5-canvas-compositor">HTML5 Canvas Foto Editor (Lokal Rp 0)</option>
                  <option value="gemini-3.1-flash-lite-image">Gemini 3.1 Flash Lite Image (Berbayar)</option>
                  <option value="gemini-nano-banana-2.1">Gemini Nano Banana 2.1 (Berbayar)</option>
                </>
              ) : studio === 'video' ? (
                <>
                  <option value="gemini-4-hydrogen">Gemini 4 Hydrogen (Gratis Harian)</option>
                  <option value="gemini-3.1-flash-lite">Gemini 3.1 Flash Lite (Cadangan Gratis)</option>
                  <option value="ffmpeg-local-x264">FFmpeg & FFprobe Lokal (Rp 0)</option>
                  <option value="gemini-3.8-flash-lite-tts">Gemini 3.8 Flash Lite TTS (Suara)</option>
                  <option value="gemini-omni-1.2-flash">Gemini Omni 1.2 Flash (UNAVAILABLE)</option>
                </>
              ) : (
                <>
                  <option value="gemini-4-hydrogen">Gemini 4 Hydrogen (Analisis Video Gratis)</option>
                  <option value="gemini-3.5-transcribe">Gemini 3.5 Transcribe (Transkrip Audio)</option>
                  <option value="ffmpeg-local-x264">FFmpeg Reframe & Potong Klip (Lokal Rp 0)</option>
                </>
              )}
            </select>
          </div>
        )}

        <p className="text-[11px] text-[#5C5C57] leading-relaxed">{plan.reason}</p>
      </div>

      {/* Transparent Credit Summary Before Execution */}
      <div className="p-2.5 rounded-lg bg-white border border-[#E5E5E0] space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold text-[#141413] inline-flex items-center gap-1.5">
            <Coins className="w-3.5 h-3.5 text-[#D94826]" />
            <span>Estimasi Kuota & Kredit</span>
          </span>
          <span className="font-mono text-[11px] text-[#5C5C57]">
            {costGuard.allowPaidModels ? 'Izin Berbayar Aktif' : 'Mode Gratis Rp 0'}
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2 pt-0.5 text-[11px] font-mono tabular-nums">
          <div className="p-2 rounded bg-[#F7F7F5]">
            <span className="block text-[#5C5C57]">Saldo Saat Ini</span>
            <span className="font-semibold text-[#141413]">
              {plan.estimatedUsage === 0 ? 'Rp 0 (Lokal)' : `${plan.remainingBefore} req`}
            </span>
          </div>
          <div className="p-2 rounded bg-[#F7F7F5]">
            <span className="block text-[#5C5C57]">Perkiraan</span>
            <span className="font-semibold text-[#D94826]">
              {plan.estimatedUsage === 0 ? '0 kuota' : `~${plan.estimatedUsage} req`}
            </span>
          </div>
          <div className="p-2 rounded bg-[#F7F7F5]">
            <span className="block text-[#5C5C57]">Sisa Setelah</span>
            <span className="font-semibold text-[#141413]">
              {plan.estimatedUsage === 0 ? 'Tak Terbatas' : `${plan.remainingAfter} req`}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#5C5C57] pt-0.5">
          <span>
            Kredit Promo: {creditLedger.promoCreditsStatus === 'unverified' ? 'Belum terverifikasi (0)' : creditLedger.promoCreditsRemaining}
          </span>
          {onNavigateSettings && (
            <button
              type="button"
              onClick={onNavigateSettings}
              className="text-[#D94826] font-medium hover:underline"
            >
              Atur Model & Free Guard
            </button>
          )}
        </div>
      </div>

      {/* Explicit Confirmation before Quota-Consuming Run */}
      {needsQuotaConfirm && (
        <label className="flex items-start gap-2 p-2.5 rounded-lg bg-white border border-[#D8D8D2] cursor-pointer">
          <input
            type="checkbox"
            checked={quotaConfirmed}
            onChange={(e) => onQuotaConfirmedChange(e.target.checked)}
            className="mt-0.5 w-4 h-4 accent-[#D94826]"
          />
          <span className="text-[11px] text-[#141413] leading-snug">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 inline mr-1" />
            Saya setuju proses ini memakai estimasi <strong>{plan.estimatedUsage} request</strong> dari kuota{' '}
            {plan.requiresPaidApproval ? 'berbayar yang telah diizinkan' : 'gratis harian Rp 0'}.
          </span>
        </label>
      )}
    </div>
  );
}
