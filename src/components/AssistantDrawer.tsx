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
      text: 'Halo! Saya Asisten Kreatif APOCAL STUDIO. Ceritakan saja foto, video, atau klip apa yang ingin Anda buat, nanti saya bantu arahkan ke studio yang tepat.',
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
    <div className="fixed inset-0 z-50 flex justify-end items-end md:items-stretch bg-black/40 backdrop-blur-xs">
      <div
        role="dialog"
        aria-label="Asisten AI APOCAL STUDIO"
        className="w-full md:max-w-md bg-white rounded-t-3xl md:rounded-none md:rounded-l-2xl shadow-2xl flex flex-col max-h-[85vh] md:max-h-full"
      >
        <div className="w-10 h-1.5 bg-[#D8D8D2] rounded-full mx-auto mt-3 md:hidden" />
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#E5E5E0]">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#D94826]" />
            <h2 className="text-base font-semibold text-[#141413]">Asisten AI Pusat</h2>
          </div>
          <button
            type="button"
            aria-label="Tutup Asisten AI"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#5C5C57] hover:text-[#141413]"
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
                  ? 'bg-[#141413] text-white ml-8'
                  : 'bg-[#F7F7F5] text-[#141413] mr-6 border border-[#E5E5E0]'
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
                  className="mt-2.5 inline-flex items-center gap-1.5 px-3 min-h-[36px] bg-white border border-[#D8D8D2] text-[#141413] font-semibold rounded-lg hover:bg-[#ECECE7]"
                >
                  <span>Terapkan ke Studio</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>

        <form onSubmit={handleSend} className="p-3.5 border-t border-[#E5E5E0] flex gap-2 pb-safe">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Tanya ide konten atau langkah berikutnya..."
            className="flex-1 min-h-[44px] px-3.5 text-sm bg-[#F7F7F5] border border-[#D8D8D2] rounded-xl focus:outline-none focus:border-[#D94826]"
          />
          <button
            type="submit"
            disabled={sending}
            aria-label="Kirim pesan ke Asisten AI"
            className="min-h-[44px] min-w-[44px] px-4 inline-flex items-center justify-center bg-[#D94826] text-white rounded-xl hover:bg-[#BF3B1C] disabled:opacity-50"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
