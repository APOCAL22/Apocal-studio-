import { useState } from 'react';
import { Lock, LogOut, Trash2 } from 'lucide-react';
import type {
  CostGuardState,
  CreditLedgerState,
  ModelCatalogEntry,
  ModelIntegrationStatus,
  StudioTarget,
} from '../shared/types.ts';
import { apiFetch } from '../lib/apiFetch.ts';
import { ModelStatusBadge } from './StatusTag.tsx';

interface SettingsCenterViewProps {
  costGuard: CostGuardState;
  creditLedger: CreditLedgerState;
  modelCatalog: ModelCatalogEntry[];
  recovery?: {
    lastLoadedAt: string;
    recoveredFromBackup: boolean;
    lastCorruptBackupPath?: string;
  };
  envPasscodeConfigured?: boolean;
  onLogout?: () => void;
  onRefreshBootstrap: () => void;
}

export function SettingsCenterView({
  costGuard,
  creditLedger,
  modelCatalog,
  recovery,
  envPasscodeConfigured = false,
  onLogout,
  onRefreshBootstrap,
}: SettingsCenterViewProps) {
  const [studioFilter, setStudioFilter] = useState<'all' | StudioTarget>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | ModelIntegrationStatus>('all');
  const [dailyLimitInput, setDailyLimitInput] = useState<number>(costGuard.dailyFreeCallsLimit);
  const [updating, setUpdating] = useState(false);
  const [confirmPurge, setConfirmPurge] = useState(false);
  const [notice, setNotice] = useState('');

  const handleTogglePaid = async (nextAllow: boolean) => {
    setUpdating(true);
    setNotice('');
    try {
      const res = await apiFetch('/api/control/cost-guard', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ allowPaidModels: nextAllow }),
      });
      if (res.ok) {
        onRefreshBootstrap();
        setNotice(
          nextAllow
            ? 'Persetujuan model berbayar diaktifkan.'
            : 'Free Guard terkunci ke mode Gratis (Rp 0).'
        );
      } else {
        const json = (await res.json()) as { error?: string };
        setNotice(json.error || 'Gagal memperbarui Free Guard.');
      }
    } finally {
      setUpdating(false);
    }
  };

  const handleUpdateDailyLimit = async () => {
    setUpdating(true);
    setNotice('');
    try {
      const res = await apiFetch('/api/control/cost-guard', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dailyFreeCallsLimit: Number(dailyLimitInput) || 120 }),
      });
      if (res.ok) {
        onRefreshBootstrap();
        setNotice('Batas kuota harian diperbarui.');
      }
    } finally {
      setUpdating(false);
    }
  };

  const handlePurge = async () => {
    setUpdating(true);
    setNotice('');
    try {
      const res = await apiFetch('/api/control/purge-local', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmPurge: 'HAPUS_SEMUA_DATA_LOKAL' }),
      });
      if (!res.ok) {
        const json = (await res.json()) as { error?: string };
        setNotice(json.error || 'Gagal membersihkan data lokal.');
        return;
      }
      localStorage.removeItem('apocal_studio_autosave');
      setConfirmPurge(false);
      setNotice('Data media, galeri, hasil ekspor, dan riwayat lokal dibersihkan.');
      onRefreshBootstrap();
    } finally {
      setUpdating(false);
    }
  };

  const filteredModels = modelCatalog.filter((m) => {
    const matchStudio =
      studioFilter === 'all' ||
      m.studioTargets.includes(studioFilter) ||
      m.studioTargets.includes('shared');
    const matchStatus = statusFilter === 'all' || m.integrationStatus === statusFilter;
    return matchStudio && matchStatus;
  });

  const studioBadgeLabel = (target: StudioTarget) => {
    if (target === 'photo') return 'Foto';
    if (target === 'video') return 'Video';
    if (target === 'clips') return 'Klip';
    return 'Semua';
  };

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#F3F4F6]">Pengaturan</h1>
        <p className="text-sm text-[#9CA3AF]">
          Free Guard Rp 0, kuota harian, keamanan, dan katalog model AI.
        </p>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Credit Manager & Free Guard */}
        <section className="lg:col-span-6 bg-[#14161B] rounded-2xl p-4 sm:p-5 space-y-5">
          <div className="space-y-1 pb-3 border-b border-[#252932]">
            <h2 className="text-sm font-semibold text-[#F3F4F6]">Kredit &amp; Free Guard</h2>
            <p className="text-xs text-[#9CA3AF]">
              Kuota gratis harian terpisah dari pemrosesan lokal Rp 0.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="p-3.5 rounded-xl bg-[#1B1E26]">
              <span className="text-[#9CA3AF] block">Kuota Gratis</span>
              <span className="text-base font-mono font-semibold text-[#F3F4F6] tabular-nums mt-0.5 block">
                {creditLedger.freeQuotaRemaining} / {creditLedger.freeQuotaLimit} req
              </span>
              <span className="block text-[11px] text-[#9CA3AF] mt-0.5">{creditLedger.resetScheduleLabel}</span>
            </div>
            <div className="p-3.5 rounded-xl bg-[#1B1E26]">
              <span className="text-[#9CA3AF] block">Kredit Promo</span>
              <span className="text-sm font-semibold text-[#F3F4F6] mt-0.5 block">
                {creditLedger.promoCreditsStatus === 'unverified'
                  ? '0 (Belum Terverifikasi)'
                  : `${creditLedger.promoCreditsRemaining}`}
              </span>
              <span className="block text-[11px] text-[#9CA3AF] mt-0.5">Tidak tersedia di SDK</span>
            </div>
            <div className="p-3.5 rounded-xl bg-[#1B1E26]">
              <span className="text-[#9CA3AF] block">Kredit Internal</span>
              <span className="text-sm font-mono font-semibold text-[#F3F4F6] mt-0.5 block tabular-nums">
                {creditLedger.apocalInternalCredits} unit
              </span>
            </div>
            <div className="p-3.5 rounded-xl bg-[#1B1E26]">
              <span className="text-[#9CA3AF] block">Pemrosesan Lokal</span>
              <span className="text-sm font-mono font-semibold text-emerald-300 mt-0.5 block">
                Rp {creditLedger.localProcessingCostRp}
              </span>
            </div>
          </div>

          <div className="pt-4 border-t border-[#252932] space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-[#F3F4F6]">Izinkan Model Berbayar</p>
                <p className="text-[11px] text-[#9CA3AF] mt-0.5">
                  Biarkan terkunci agar tetap Rp 0 (Gemini Gratis, FFmpeg, Canvas).
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={costGuard.allowPaidModels}
                disabled={updating}
                onClick={() => handleTogglePaid(!costGuard.allowPaidModels)}
                className={`min-h-[42px] px-3.5 rounded-xl text-xs font-semibold transition-colors shrink-0 whitespace-nowrap ${
                  costGuard.allowPaidModels
                    ? 'bg-[#E55331] text-white'
                    : 'bg-[#1B1E26] text-[#F3F4F6] hover:bg-[#232732]'
                }`}
              >
                {costGuard.allowPaidModels ? 'Aktif' : 'Terkunci Rp 0'}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <label htmlFor="daily-limit-input" className="text-[#9CA3AF] shrink-0">
                Batas Request/Hari:
              </label>
              <input
                id="daily-limit-input"
                type="number"
                min={10}
                max={1000}
                value={dailyLimitInput}
                onChange={(e) => setDailyLimitInput(Number(e.target.value))}
                className="w-24 min-h-[38px] px-2.5 bg-[#1B1E26] text-[#F3F4F6] rounded-lg font-mono tabular-nums focus:outline-none"
              />
              <button
                type="button"
                disabled={updating}
                onClick={handleUpdateDailyLimit}
                className="min-h-[38px] px-3.5 bg-[#F3F4F6] text-[#0C0D10] text-xs font-semibold rounded-lg hover:bg-white"
              >
                Simpan Batas
              </button>
            </div>
          </div>

          {notice && <p className="text-xs text-emerald-300 font-medium">{notice}</p>}
        </section>

        {/* Security, Recovery & Transaction Ledger */}
        <section className="lg:col-span-6 space-y-6">
          <div className="bg-[#14161B] rounded-2xl p-4 sm:p-5 space-y-4">
            <h2 className="text-sm font-semibold text-[#F3F4F6] flex items-center gap-2 pb-3 border-b border-[#252932]">
              <Lock className="w-4 h-4 text-[#E55331]" />
              <span>Keamanan &amp; Penyimpanan</span>
            </h2>
            <p className="text-xs text-[#9CA3AF] leading-relaxed">
              Endpoint dilindungi autentikasi ({envPasscodeConfigured ? 'APOCAL_ADMIN_PASSCODE' : 'hash scrypt'}), validasi Origin/CSRF, dan verifikasi berkas media.
            </p>
            <div className="text-xs text-[#9CA3AF] space-y-1">
              <p>
                Database dimuat: {recovery?.lastLoadedAt ? new Date(recovery.lastLoadedAt).toLocaleString('id-ID') : '-'}
              </p>
              <p>
                Pemulihan backup: {recovery?.recoveredFromBackup ? 'Ya' : 'Tidak (Normal)'}
              </p>
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              {onLogout && (
                <button
                  type="button"
                  onClick={onLogout}
                  className="inline-flex items-center gap-1.5 px-3.5 min-h-[42px] bg-[#1B1E26] text-[#F3F4F6] text-xs font-semibold rounded-xl hover:bg-[#232732]"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Kunci Sesi Studio</span>
                </button>
              )}
              {!confirmPurge ? (
                <button
                  type="button"
                  onClick={() => setConfirmPurge(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 min-h-[42px] text-xs font-medium text-rose-300 bg-rose-500/12 rounded-xl hover:bg-rose-500/20"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Hapus Data Lokal</span>
                </button>
              ) : (
                <div className="w-full p-3 rounded-xl bg-rose-500/12 space-y-2 text-xs">
                  <p className="font-semibold text-rose-200">
                    Konfirmasi: hapus semua media, foto galeri, hasil video &amp; riwayat proyek?
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={updating}
                      onClick={handlePurge}
                      className="flex-1 min-h-[40px] bg-rose-600 text-white font-semibold rounded-lg hover:bg-rose-700"
                    >
                      Ya, Bersihkan
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmPurge(false)}
                      className="flex-1 min-h-[40px] bg-[#1B1E26] text-[#F3F4F6] font-medium rounded-lg"
                    >
                      Batal
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="bg-[#14161B] rounded-2xl p-4 sm:p-5 space-y-3">
            <h2 className="text-sm font-semibold text-[#F3F4F6]">Riwayat Kuota</h2>
            {creditLedger.transactions.length === 0 ? (
              <p className="text-xs text-[#9CA3AF]">
                Belum ada permintaan API AI pada sesi ini.
              </p>
            ) : (
              <div className="divide-y divide-[#252932] max-h-56 overflow-y-auto text-xs">
                {creditLedger.transactions.slice(0, 15).map((tx) => (
                  <div key={tx.id} className="py-2 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold text-[#F3F4F6] truncate">{tx.operation}</p>
                      <p className="text-[11px] text-[#9CA3AF] font-mono truncate">
                        {tx.model} · {tx.status.toUpperCase()}
                        {tx.tokenCount ? ` · ${tx.tokenCount} tok` : ''}
                      </p>
                    </div>
                    <span className="font-mono text-[11px] font-semibold text-[#F3F4F6] shrink-0 tabular-nums">
                      {tx.actualAmount} req
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* AI Provider & Capabilities Center */}
      <section className="bg-[#14161B] rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#252932]">
          <div>
            <h2 className="text-sm font-semibold text-[#F3F4F6]">
              Katalog Model AI ({filteredModels.length})
            </h2>
            <p className="text-xs text-[#9CA3AF] mt-0.5">
              Status integrasi, kuota, rate limit, dan ketersediaan setiap mesin AI.
            </p>
          </div>
          <select
            aria-label="Filter status model"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | ModelIntegrationStatus)}
            className="min-h-[38px] px-3 bg-[#1B1E26] text-[#F3F4F6] rounded-xl text-xs focus:outline-none"
          >
            <option value="all">Semua Status</option>
            <option value="ACTIVE">ACTIVE</option>
            <option value="LIMITED">LIMITED</option>
            <option value="DEMO">DEMO</option>
            <option value="NEEDS_SETUP">NEEDS SETUP</option>
            <option value="UNAVAILABLE">UNAVAILABLE</option>
            <option value="NOT_TESTED">NOT TESTED</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {([
            { id: 'all', label: 'Semua Studio' },
            { id: 'photo', label: 'Foto Studio' },
            { id: 'video', label: 'Video Studio' },
            { id: 'clips', label: 'Klip Video' },
          ] as const).map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setStudioFilter(s.id)}
              className={`px-3 min-h-[36px] rounded-xl font-medium whitespace-nowrap transition-colors ${
                studioFilter === s.id
                  ? 'bg-[#E55331] text-white'
                  : 'bg-[#1B1E26] text-[#9CA3AF] hover:text-white'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {filteredModels.map((model) => (
            <article
              key={model.id}
              className="p-4 rounded-xl bg-[#1B1E26] space-y-2.5 text-xs"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-[#F3F4F6]">{model.name}</h3>
                  <p className="text-[11px] font-mono text-[#9CA3AF]">
                    {model.provider} · {model.version}
                  </p>
                </div>
                <ModelStatusBadge status={model.integrationStatus} />
              </div>

              <p className="text-[11px] font-mono text-[#9CA3AF]">
                {model.studioTargets.map(studioBadgeLabel).join(', ')} · API: {model.apiStatus} · {model.quotaStatus}
              </p>

              <div className="space-y-1 text-[11px] text-[#D1D5DB] pt-1 border-t border-[#252932]">
                <p>
                  <span className="text-[#9CA3AF]">Kemampuan: </span>
                  {model.capabilities.join(' · ')}
                </p>
                <p>
                  <span className="text-[#9CA3AF]">Batas: </span>
                  {model.durationLimitLabel} · {model.resolutionLimitLabel} · {model.fileLimitLabel}
                </p>
                <p>
                  <span className="text-[#9CA3AF]">Kuota &amp; Rate: </span>
                  {model.freeUsageInfo} ({model.rateLimitInfo})
                  {model.estimatedCostLabel ? ` · Estimasi: ${model.estimatedCostLabel}` : ''}
                </p>
              </div>

              {model.unavailableReason && (
                <p className="text-[11px] text-rose-300 bg-rose-500/10 p-2 rounded-lg">
                  {model.unavailableReason}
                </p>
              )}
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
