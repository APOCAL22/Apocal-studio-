import { useState } from 'react';
import { AlertCircle, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import { apiFetch, setSessionToken } from '../lib/apiFetch.ts';

interface AuthGateProps {
  requiresSetup: boolean;
  envPasscodeConfigured: boolean;
  onAuthenticated: () => void;
}

export function AuthGate({
  requiresSetup,
  envPasscodeConfigured,
  onAuthenticated,
}: AuthGateProps) {
  const [passcode, setPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (requiresSetup) {
      if (passcode.trim().length < 6) {
        setError('Kode sandi pemilik minimal 6 karakter.');
        return;
      }
      if (passcode !== confirmPasscode) {
        setError('Konfirmasi kode sandi tidak cocok.');
        return;
      }
    } else if (!passcode.trim()) {
      setError('Masukkan kode sandi pemilik.');
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = requiresSetup ? '/api/auth/setup' : '/api/auth/login';
      const res = await apiFetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: passcode.trim() }),
      });
      const json = (await res.json()) as {
        authenticated?: boolean;
        token?: string;
        error?: string;
      };
      if (!res.ok || !json.authenticated) {
        throw new Error(json.error || 'Gagal memverifikasi kode sandi.');
      }
      if (json.token) {
        setSessionToken(json.token);
      }
      setPasscode('');
      setConfirmPasscode('');
      onAuthenticated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Autentikasi gagal.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0C0D10] text-[#F3F4F6] flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-[#14161B] border border-[#252932] rounded-2xl p-6 sm:p-7 space-y-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-[#E55331]">
              APOCAL STUDIO
            </p>
            <h1 className="font-display text-xl font-bold text-[#F3F4F6] mt-1">
              {requiresSetup ? 'Aktifkan Kode Sandi Pemilik' : 'Masuk ke Ruang Kerja Pribadi'}
            </h1>
            <p className="text-xs text-[#9CA3AF] mt-1.5 leading-relaxed">
              {requiresSetup
                ? 'Lindungi proyek, media, dan Free Guard Anda dengan kode sandi pemilik satu kali. Disimpan sebagai hash aman di server.'
                : 'Masukkan kode sandi pemilik untuk membuka ruang kerja Foto, Video, Klip Video, dan file media Anda.'}
            </p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-[#1B1E26] border border-[#2C313D] flex items-center justify-center shrink-0">
            {requiresSetup ? (
              <ShieldCheck className="w-5 h-5 text-[#E55331]" />
            ) : (
              <Lock className="w-5 h-5 text-[#F3F4F6]" />
            )}
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="owner-passcode" className="block text-xs font-medium text-[#D1D5DB] mb-1.5">
              {requiresSetup ? 'Buat Kode Sandi Baru (min. 6 karakter)' : 'Kode Sandi Pemilik'}
            </label>
            <input
              id="owner-passcode"
              type="password"
              autoComplete={requiresSetup ? 'new-password' : 'current-password'}
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              placeholder={requiresSetup ? 'Minimal 6 karakter...' : 'Masukkan kode sandi...'}
              className="w-full min-h-[46px] px-3.5 text-sm bg-[#1B1E26] text-[#F3F4F6] placeholder-[#6B7280] border border-[#2F3542] rounded-xl focus:outline-none focus:border-[#E55331]"
            />
          </div>

          {requiresSetup && (
            <div>
              <label htmlFor="owner-passcode-confirm" className="block text-xs font-medium text-[#D1D5DB] mb-1.5">
                Ulangi Kode Sandi
              </label>
              <input
                id="owner-passcode-confirm"
                type="password"
                autoComplete="new-password"
                value={confirmPasscode}
                onChange={(e) => setConfirmPasscode(e.target.value)}
                placeholder="Ketik ulang kode sandi..."
                className="w-full min-h-[46px] px-3.5 text-sm bg-[#1B1E26] text-[#F3F4F6] placeholder-[#6B7280] border border-[#2F3542] rounded-xl focus:outline-none focus:border-[#E55331]"
              />
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-rose-500/12 border border-rose-500/30 text-xs text-rose-300 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-5 bg-[#E55331] hover:bg-[#CF4526] text-white text-sm font-semibold rounded-xl transition-colors disabled:opacity-60"
          >
            <KeyRound className="w-4 h-4" />
            <span>
              {submitting
                ? 'Memverifikasi...'
                : requiresSetup
                ? 'Simpan & Buka Studio'
                : 'Buka Studio'}
            </span>
          </button>
        </form>

        <p className="text-[11px] text-[#9CA3AF] leading-relaxed border-t border-[#252932] pt-3">
          {envPasscodeConfigured
            ? 'Autentikasi menggunakan APOCAL_ADMIN_PASSCODE pada konfigurasi server.'
            : 'Untuk produksi, Anda juga dapat mengatur APOCAL_ADMIN_PASSCODE di panel Secrets agar selalu aktif.'}
        </p>
      </div>
    </div>
  );
}
