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
    <div className="min-h-screen bg-[#F7F7F5] text-[#141413] flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white border border-[#E5E5E0] rounded-2xl p-6 space-y-5 shadow-sm">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#D94826]">
              APOCAL STUDIO
            </p>
            <h1 className="font-display text-xl font-bold text-[#141413] mt-1">
              {requiresSetup ? 'Aktifkan Kode Sandi Pemilik' : 'Masuk ke Ruang Kerja Pribadi'}
            </h1>
            <p className="text-xs text-[#5C5C57] mt-1 leading-relaxed">
              {requiresSetup
                ? 'Lindungi proyek, media, dan Cost Guard Anda dengan kode sandi pemilik satu kali. Disimpan sebagai hash aman di server.'
                : 'Masukkan kode sandi pemilik untuk membuka ruang kerja studio, file media, dan pemrosesan AI.'}
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-[#F7F7F5] border border-[#E5E5E0] flex items-center justify-center shrink-0">
            {requiresSetup ? (
              <ShieldCheck className="w-5 h-5 text-[#D94826]" />
            ) : (
              <Lock className="w-5 h-5 text-[#141413]" />
            )}
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label htmlFor="owner-passcode" className="block text-xs font-medium text-[#141413] mb-1">
              {requiresSetup ? 'Buat Kode Sandi Baru (min. 6 karakter)' : 'Kode Sandi Pemilik'}
            </label>
            <input
              id="owner-passcode"
              type="password"
              autoComplete={requiresSetup ? 'new-password' : 'current-password'}
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              placeholder={requiresSetup ? 'Minimal 6 karakter...' : 'Masukkan kode sandi...'}
              className="w-full min-h-[44px] px-3.5 text-sm bg-[#F7F7F5] border border-[#D8D8D2] rounded-xl focus:outline-none focus:border-[#D94826]"
            />
          </div>

          {requiresSetup && (
            <div>
              <label htmlFor="owner-passcode-confirm" className="block text-xs font-medium text-[#141413] mb-1">
                Ulangi Kode Sandi
              </label>
              <input
                id="owner-passcode-confirm"
                type="password"
                autoComplete="new-password"
                value={confirmPasscode}
                onChange={(e) => setConfirmPasscode(e.target.value)}
                placeholder="Ketik ulang kode sandi..."
                className="w-full min-h-[44px] px-3.5 text-sm bg-[#F7F7F5] border border-[#D8D8D2] rounded-xl focus:outline-none focus:border-[#D94826]"
              />
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-5 bg-[#D94826] hover:bg-[#BF3B1C] text-white text-sm font-semibold rounded-xl transition-colors disabled:opacity-60"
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

        <p className="text-[11px] text-[#5C5C57] leading-relaxed border-t border-[#ECECE7] pt-3">
          {envPasscodeConfigured
            ? 'Autentikasi menggunakan APOCAL_ADMIN_PASSCODE pada konfigurasi server.'
            : 'Untuk produksi, Anda juga dapat mengatur APOCAL_ADMIN_PASSCODE di panel Secrets agar selalu aktif.'}
        </p>
      </div>
    </div>
  );
}
