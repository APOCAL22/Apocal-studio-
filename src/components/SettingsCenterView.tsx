import { useState } from 'react';
import { Coins, Cpu, Database, Lock, LogOut, Shield, Trash2 } from 'lucide-react';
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
            ? 'Persetujuan model berbayar diaktifkan oleh pengguna.'
            : 'Free Guard kembali dikunci ke mode Gratis Saja (Rp 0).'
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
        setNotice('Batas kuota permintaan harian berhasil diperbarui.');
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
      setNotice('Semua unggahan sementara, foto galeri, hasil ekspor, dan riwayat lokal telah dibersihkan.');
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
    if (target === 'photo') return 'Foto Studio';
    if (target === 'video') return 'Video Studio';
    if (target === 'clips') return 'Klip Video';
    return 'Semua Studio';
  };

  return (
    <div className="space-y-6">
      {/* Row 1: Credit Manager & Free Guard + Security/Recovery */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-6 bg-white border border-[#E5E5E0] rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="flex items-start justify-between gap-2 pb-3 border-b border-[#E5E5E0]">
            <div>
              <h1 className="text-lg font-semibold text-[#141413] flex items-center gap-2">
                <Coins className="w-5 h-5 text-[#D94826]" />
                <span>Manajemen Kredit & Free-First Protection</span>
              </h1>
              <p className="text-xs text-[#5C5C57] mt-0.5">
                Pemisahan transparan antara Kuota Gratis Harian, Kredit Promo, Kredit Internal APOCAL, dan Pemrosesan Lokal Rp 0.
              </p>
            </div>
            <Shield className="w-5 h-5 text-[#D94826] shrink-0" />
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-[#F7F7F5]">
              <span className="text-[#5C5C57] block">Kuota Gratis Tersisa</span>
              <span className="text-lg font-mono font-semibold text-[#141413] tabular-nums">
                {creditLedger.freeQuotaRemaining} / {creditLedger.freeQuotaLimit} req
              </span>
              <span className="block text-[11px] text-[#5C5C57] mt-0.5">{creditLedger.resetScheduleLabel}</span>
            </div>
            <div className="p-3 rounded-xl bg-[#F7F7F5]">
              <span className="text-[#5C5C57] block">Kredit Promo</span>
              <span className="text-sm font-semibold text-[#141413] mt-1 block">
                {creditLedger.promoCreditsStatus === 'unverified'
                  ? '0 (Belum Terverifikasi)'
                  : `${creditLedger.promoCreditsRemaining}`}
              </span>
              <span className="block text-[11px] text-[#5C5C57] mt-0.5">
                Tidak ada endpoint saldo promo resmi di SDK
              </span>
            </div>
            <div className="p-3 rounded-xl bg-[#F7F7F5]">
              <span className="text-[#5C5C57] block">Kredit Internal APOCAL</span>
              <span className="text-sm font-mono font-semibold text-[#141413] mt-1 block tabular-nums">
                {creditLedger.apocalInternalCredits} unit
              </span>
            </div>
            <div className="p-3 rounded-xl bg-[#F7F7F5]">
              <span className="text-[#5C5C57] block">Biaya Pemrosesan Lokal</span>
              <span className="text-sm font-mono font-semibold text-emerald-700 mt-1 block">
                Rp {creditLedger.localProcessingCostRp} (FFmpeg/Canvas)
              </span>
            </div>
          </div>

          {/* Free Guard Toggle */}
          <div className="p-3.5 rounded-xl bg-[#F7F7F5] space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-[#141413]">Izinkan Model Berbayar (Opsional)</p>
                <p className="text-[11px] text-[#5C5C57] mt-0.5">
                  Biarkan terkunci untuk menjaga pemakaian tetap Rp 0 menggunakan Gemini Free Tier, FFmpeg, dan Canvas.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={costGuard.allowPaidModels}
                disabled={updating}
                onClick={() => handleTogglePaid(!costGuard.allowPaidModels)}
                className={`min-h-[40px] px-3.5 rounded-xl text-xs font-semibold border transition-colors shrink-0 ${
                  costGuard.allowPaidModels
                    ? 'bg-[#D94826] text-white border-[#D94826]'
                    : 'bg-white text-[#141413] border-[#D8D8D2]'
                }`}
              >
                {costGuard.allowPaidModels ? 'Aktif' : 'Terkunci Rp 0'}
              </button>
            </div>

            <div className="flex items-center gap-2 pt-2 border-t border-[#E5E5E0] text-xs">
              <label htmlFor="daily-limit-input" className="text-[#5C5C57] shrink-0">
                Batas Request/Hari:
              </label>
              <input
                id="daily-limit-input"
                type="number"
                min={10}
                max={1000}
                value={dailyLimitInput}
                onChange={(e) => setDailyLimitInput(Number(e.target.value))}
                className="w-24 min-h-[36px] px-2 bg-white border border-[#D8D8D2] rounded-lg font-mono tabular-nums"
              />
              <button
                type="button"
                disabled={updating}
                onClick={handleUpdateDailyLimit}
                className="min-h-[36px] px-3 bg-[#141413] text-white text-xs font-medium rounded-lg hover:bg-[#2C2C29]"
              >
                Simpan Batas
              </button>
            </div>
          </div>

          {notice && <p className="text-xs text-emerald-700 font-medium">{notice}</p>}
        </section>

        {/* Security, Recovery & Transaction Ledger */}
        <section className="lg:col-span-6 space-y-6">
          <div className="bg-white border border-[#E5E5E0] rounded-2xl p-4 sm:p-5 space-y-3">
            <h2 className="text-base font-semibold text-[#141413] flex items-center gap-2 pb-2 border-b border-[#E5E5E0]">
              <Lock className="w-4 h-4 text-[#D94826]" />
              <span>Keamanan API & Pemulihan Database</span>
            </h2>
            <p className="text-xs text-[#5C5C57]">
              Seluruh endpoint dilindungi autentikasi ({envPasscodeConfigured ? 'APOCAL_ADMIN_PASSCODE' : 'hash scrypt server'}), CSRF/Origin check, rate limit, dan validasi biner FFprobe/Magic-Byte.
            </p>
            <div className="p-3 rounded-xl bg-[#F7F7F5] text-xs space-y-1">
              <p className="font-semibold text-[#141413] flex items-center gap-1.5">
                <Database className="w-3.5 h-3.5 text-[#D94826]" />
                <span>Status Pemulihan Penyimpanan</span>
              </p>
              <p className="text-[#5C5C57]">
                Dimuat terakhir: {recovery?.lastLoadedAt ? new Date(recovery.lastLoadedAt).toLocaleString('id-ID') : '-'}
              </p>
              <p className="text-[#5C5C57]">
                Dipulihkan dari backup: {recovery?.recoveredFromBackup ? 'Ya' : 'Tidak (Normal)'}
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              {onLogout && (
                <button
                  type="button"
                  onClick={onLogout}
                  className="inline-flex items-center gap-1.5 px-3.5 min-h-[40px] bg-white border border-[#D8D8D2] text-[#141413] text-xs font-semibold rounded-xl hover:bg-[#ECECE7]"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Kunci Sesi Studio</span>
                </button>
              )}
              {!confirmPurge ? (
                <button
                  type="button"
                  onClick={() => setConfirmPurge(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 min-h-[40px] text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-xl hover:bg-rose-100"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Hapus Data Lokal</span>
                </button>
              ) : (
                <div className="w-full p-3 rounded-xl bg-rose-50 border border-rose-200 space-y-2 text-xs">
                  <p className="font-semibold text-rose-900">
                    Konfirmasi: hapus semua media, foto galeri, hasil video & riwayat proyek?
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={updating}
                      onClick={handlePurge}
                      className="flex-1 min-h-[38px] bg-rose-700 text-white font-semibold rounded-lg"
                    >
                      Ya, Bersihkan
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmPurge(false)}
                      className="flex-1 min-h-[38px] bg-white border border-rose-200 text-rose-900 font-medium rounded-lg"
                    >
                      Batal
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Atomic Credit Ledger History */}
          <div className="bg-white border border-[#E5E5E0] rounded-2xl p-4 sm:p-5 space-y-3">
            <h2 className="text-base font-semibold text-[#141413]">Catatan Transaksi Kuota (Reserve / Settle / Refund)</h2>
            {creditLedger.transactions.length === 0 ? (
              <p className="text-xs text-[#5C5C57]">
                Belum ada permintaan API Gemini pada sesi database ini.
              </p>
            ) : (
              <div className="divide-y divide-[#ECECE7] max-h-56 overflow-y-auto text-xs">
                {creditLedger.transactions.slice(0, 15).map((tx) => (
                  <div key={tx.id} className="py-2 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold text-[#141413] truncate">{tx.operation}</p>
                      <p className="text-[11px] text-[#5C5C57] font-mono truncate">
                        {tx.model} · {tx.status.toUpperCase()}
                        {tx.tokenCount ? ` · ${tx.tokenCount} tok` : ''}
                      </p>
                    </div>
                    <span className="font-mono text-[11px] font-semibold text-[#141413] shrink-0">
                      {tx.actualAmount} req
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Row 2: Full AI Provider & Capabilities Center */}
      <section className="bg-white border border-[#E5E5E0] rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[#E5E5E0]">
          <div>
            <h2 className="text-lg font-semibold text-[#141413] flex items-center gap-2">
              <Cpu className="w-5 h-5 text-[#D94826]" />
              <span>AI Provider Center & Kapabilitas Mesin ({filteredModels.length})</span>
            </h2>
            <p className="text-xs text-[#5C5C57] mt-0.5">
              Daftar jujur setiap model AI dan mesin pemrosesan lokal beserta status integrasi, batas kuota, rate limit, dan alasan jika tidak tersedia.
            </p>
          </div>
        </div>

        {/* Studio & Status Filters */}
        <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center justify-between bg-[#F7F7F5] p-3 rounded-xl text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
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
                className={`px-3 min-h-[34px] rounded-lg font-medium whitespace-nowrap ${
                  studioFilter === s.id ? 'bg-[#141413] text-white' : 'bg-white text-[#5C5C57] border border-[#E5E5E0]'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>

          <select
            aria-label="Filter status model"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | ModelIntegrationStatus)}
            className="min-h-[36px] px-3 bg-white border border-[#D8D8D2] rounded-lg text-xs"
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

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredModels.map((model) => (
            <article
              key={model.id}
              className="p-4 rounded-xl border border-[#E5E5E0] bg-white space-y-2.5 text-xs"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-[#141413]">{model.name}</h3>
                  <p className="text-[11px] font-mono text-[#5C5C57]">
                    {model.provider} · {model.version}
                  </p>
                </div>
                <ModelStatusBadge status={model.integrationStatus} />
              </div>

              <div className="flex flex-wrap gap-1.5 text-[11px] font-mono text-[#5C5C57]">
                <span>Studio: {model.studioTargets.map(studioBadgeLabel).join(', ')}</span>
                <span aria-hidden="true">·</span>
                <span>API: {model.apiStatus}</span>
                <span aria-hidden="true">·</span>
                <span>Kuota: {model.quotaStatus}</span>
              </div>

              <div className="p-2.5 rounded-lg bg-[#F7F7F5] space-y-1 text-[11px]">
                <p>
                  <strong className="text-[#141413]">Kemampuan: </strong>
                  {model.capabilities.join(' · ')}
                </p>
                <p>
                  <strong className="text-[#141413]">Input / Output: </strong>
                  {model.inputTypes.join(', ')} → {model.outputTypes.join(', ')}
                </p>
                <p>
                  <strong className="text-[#141413]">Batas: </strong>
                  {model.durationLimitLabel} · {model.resolutionLimitLabel} · {model.fileLimitLabel}
                </p>
                <p>
                  <strong className="text-[#141413]">Gratis & Rate Limit: </strong>
                  {model.freeUsageInfo} ({model.rateLimitInfo})
                </p>
                <p>
                  <strong className="text-[#141413]">Promo & Lisensi: </strong>
                  {model.promoCreditInfo} · {model.licenseTerms}
                </p>
              </div>

              {model.unavailableReason && (
                <p className="text-[11px] text-rose-800 bg-rose-50 border border-rose-200 p-2 rounded-lg">
                  <strong>Catatan Status: </strong>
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
