import { useState } from 'react';
import { Lock, Shield, Trash2 } from 'lucide-react';
import type { CapabilityMatrixItem, CostGuardState } from '../shared/types.ts';
import { StatusTag } from './StatusTag.tsx';

interface ControlCenterViewProps {
  costGuard: CostGuardState;
  capabilities: CapabilityMatrixItem[];
  onRefreshBootstrap: () => void;
}

export function ControlCenterView({
  costGuard,
  capabilities,
  onRefreshBootstrap,
}: ControlCenterViewProps) {
  const [updating, setUpdating] = useState(false);
  const [confirmPurge, setConfirmPurge] = useState(false);
  const [notice, setNotice] = useState('');

  const handleTogglePaid = async (nextAllow: boolean) => {
    setUpdating(true);
    setNotice('');
    try {
      const res = await fetch('/api/control/cost-guard', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ allowPaidModels: nextAllow }),
      });
      if (res.ok) {
        onRefreshBootstrap();
        setNotice(
          nextAllow
            ? 'Persetujuan model berbayar diaktifkan oleh pengguna.'
            : 'Cost Guard kembali dikunci ke mode Gratis Saja.'
        );
      }
    } finally {
      setUpdating(false);
    }
  };

  const handlePurge = async () => {
    setUpdating(true);
    try {
      await fetch('/api/control/purge-local', { method: 'POST' });
      localStorage.removeItem('apocal_studio_autosave');
      setConfirmPurge(false);
      setNotice('Semua unggahan sementara, hasil ekspor, dan riwayat lokal telah dibersihkan.');
      onRefreshBootstrap();
    } finally {
      setUpdating(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Cost Guard & Privacy */}
        <section className="lg:col-span-5 bg-white border border-[#E5E5E0] rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="flex items-start justify-between gap-2 pb-3 border-b border-[#E5E5E0]">
            <div>
              <h2 className="text-lg font-semibold text-[#141413]">Cost Guard & Privasi</h2>
              <p className="text-xs text-[#5C5C57] mt-0.5">
                Perlindungan otomatis agar tidak ada biaya API tanpa persetujuan Anda.
              </p>
            </div>
            <Shield className="w-5 h-5 text-[#D94826] shrink-0" />
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-[#F7F7F5]">
              <span className="text-[#5C5C57] block">Pemakaian Gratis Hari Ini</span>
              <span className="text-lg font-mono font-semibold text-[#141413] tabular-nums">
                {costGuard.dailyFreeCallsUsed} / {costGuard.dailyFreeCallsLimit}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-[#F7F7F5]">
              <span className="text-[#5C5C57] block">Status Model Berbayar</span>
              <span className="text-sm font-semibold text-[#141413] mt-1 block">
                {costGuard.allowPaidModels ? 'Diizinkan Pengguna' : 'Terkunci (Rp 0)'}
              </span>
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-[#F7F7F5] space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-[#141413]">Izinkan Model Berbayar (Opsional)</p>
                <p className="text-[11px] text-[#5C5C57] mt-0.5">
                  Biarkan mati untuk menjaga operasi 100% gratis menggunakan Gemini Free Tier dan FFmpeg lokal.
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
                    : 'bg-[#F7F7F5] text-[#141413] border-[#D8D8D2]'
                }`}
              >
                {costGuard.allowPaidModels ? 'Aktif' : 'Terkunci'}
              </button>
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-[#F7F7F5] text-xs text-[#5C5C57] space-y-1.5">
            <p className="font-semibold text-[#141413] flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5" />
              <span>Keamanan Kunci & Privasi Pribadi</span>
            </p>
            <p>
              Semua kunci API dikelola aman di server dan tidak pernah dikirim ke browser. Tidak ada penerbitan otomatis ke media sosial.
            </p>
          </div>

          <div className="pt-1">
            {!confirmPurge ? (
              <button
                type="button"
                onClick={() => setConfirmPurge(true)}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-xl hover:bg-rose-100 transition-colors"
              >
                <Trash2 className="w-4 h-4" />
                <span>Hapus Semua Media & Riwayat Lokal</span>
              </button>
            ) : (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 space-y-2 text-xs">
                <p className="font-semibold text-rose-900">
                  Yakin hapus semua unggahan, audio, dan video hasil render di server ini?
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={updating}
                    onClick={handlePurge}
                    className="flex-1 min-h-[40px] bg-rose-700 text-white font-semibold rounded-lg"
                  >
                    Ya, Bersihkan
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmPurge(false)}
                    className="flex-1 min-h-[40px] bg-white border border-rose-200 text-rose-900 font-medium rounded-lg"
                  >
                    Batal
                  </button>
                </div>
              </div>
            )}
          </div>

          {notice && <p className="text-xs text-emerald-700 font-medium">{notice}</p>}
        </section>

        {/* Honest Capability & Smart Model Router Matrix */}
        <section className="lg:col-span-7 bg-white border border-[#E5E5E0] rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="pb-3 border-b border-[#E5E5E0]">
            <h2 className="text-lg font-semibold text-[#141413]">Pusat Kontrol & Status Integrasi</h2>
            <p className="text-xs text-[#5C5C57] mt-0.5">
              Transparansi penuh mengenai fitur yang berjalan nyata (WORKING), contoh uji coba (DEMO), tidak tersedia (UNAVAILABLE), dan perlu konfigurasi/izin (NEEDS CONFIGURATION).
            </p>
          </div>

          <div className="divide-y divide-[#ECECE7]">
            {capabilities.map((cap) => (
              <div key={cap.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-[#141413]">{cap.name}</span>
                    <StatusTag status={cap.status} />
                  </div>
                  <p className="text-xs text-[#5C5C57]">{cap.note}</p>
                </div>
                <span className="text-[11px] font-mono text-[#5C5C57] shrink-0">
                  {cap.provider}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
