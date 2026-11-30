import { useState } from 'react';
import { ArrowRight, Send, Sparkles, X } from 'lucide-react';
import type { AssistantMessage, StudioTab } from '../shared/types.ts';
import { apiFetch } from '../lib/apiFetch.ts';

interface AssistantDrawerProps {
  open: boolean;
  onClose: () => void;
  activeTab: StudioTab;
  onApplySuggestion: (tab: StudioTab, prompt?: string) => void;
}

export function AssistantDrawer({
  open,
  onClose,
  activeTab,
  onApplySuggestion,
}: AssistantDrawerProps) {
  const [messages, setMessages] = useState<AssistantMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Halo! Saya Asisten Kreatif APOCAL STUDIO. Ceritakan foto, video, atau klip apa yang ingin Anda buat, nanti saya bantu arahkan langsung ke studio yang tepat.',
      createdAt: new Date().toISOString(),
    },
  ]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);

  if (!open) return null;

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = input.trim();
    if (!text || sending) return;

    const userMsg: AssistantMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      text,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setSending(true);

    try {
      const res = await apiFetch('/api/assistant/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: text, activeTab }),
      });
      const json = (await res.json()) as {
        reply?: string;
        suggestedTab?: StudioTab;
        suggestedPrompt?: string;
        error?: string;
      };
      const botMsg: AssistantMessage = {
        id: `a_${Date.now()}`,
        role: 'assistant',
        text: json.reply || json.error || 'Maaf, asisten sedang tidak dapat merespons.',
        suggestedTab: json.suggestedTab,
        suggestedPrompt: json.suggestedPrompt,
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, botMsg]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `err_${Date.now()}`,
          role: 'assistant',
          text: 'Koneksi ke asisten sedang terganggu. Coba lagi sebentar.',
          createdAt: new Date().toISOString(),
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end items-end md:items-stretch bg-black/70 backdrop-blur-xs">
      <div
        role="dialog"
        aria-label="Asisten AI APOCAL STUDIO"
        className="w-full md:max-w-md bg-[#14161B] border-t md:border-t-0 md:border-l border-[#252932] rounded-t-3xl md:rounded-none md:rounded-l-2xl shadow-2xl flex flex-col max-h-[86vh] md:max-h-full text-[#F3F4F6]"
      >
        <div className="w-10 h-1.5 bg-[#323846] rounded-full mx-auto mt-3 md:hidden" />
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#252932]">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#E55331]" />
            <h2 className="text-base font-semibold text-[#F3F4F6]">Asisten AI Pusat</h2>
          </div>
          <button
            type="button"
            aria-label="Tutup Asisten AI"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#9CA3AF] hover:text-white hover:bg-[#1B1E26]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`p-3.5 rounded-2xl text-xs leading-relaxed ${
                msg.role === 'user'
                  ? 'bg-[#E55331] text-white ml-8'
                  : 'bg-[#1B1E26] text-[#E5E7EB] mr-6 border border-[#2A2F3A]'
              }`}
            >
              <p>{msg.text}</p>
              {msg.suggestedTab && (
                <button
                  type="button"
                  onClick={() => {
                    onApplySuggestion(msg.suggestedTab!, msg.suggestedPrompt);
                    onClose();
                  }}
                  className="mt-2.5 inline-flex items-center gap-1.5 px-3 min-h-[38px] bg-[#14161B] border border-[#343B49] text-[#F3F4F6] font-semibold rounded-lg hover:bg-[#232732]"
                >
                  <span>Terapkan ke Studio</span>
                  <ArrowRight className="w-3.5 h-3.5 text-[#E55331]" />
                </button>
              )}
            </div>
          ))}
        </div>

        <form onSubmit={handleSend} className="p-3.5 border-t border-[#252932] flex gap-2 pb-safe bg-[#101216]">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Tanya ide konten atau langkah berikutnya..."
            className="flex-1 min-h-[44px] px-3.5 text-sm bg-[#1B1E26] text-[#F3F4F6] placeholder-[#6B7280] border border-[#2F3542] rounded-xl focus:outline-none focus:border-[#E55331]"
          />
          <button
            type="submit"
            disabled={sending}
            aria-label="Kirim pesan ke Asisten AI"
            className="min-h-[44px] min-w-[44px] px-4 inline-flex items-center justify-center bg-[#E55331] text-white rounded-xl hover:bg-[#CF4526] disabled:opacity-50"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
