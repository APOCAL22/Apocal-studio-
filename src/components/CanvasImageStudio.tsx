import { useEffect, useRef, useState } from 'react';
import { Download, Image as ImageIcon, RotateCcw, Save } from 'lucide-react';
import type {
  AspectRatioOption,
  DownloadAsset,
  PhotoGalleryItem,
  PhotoToolMode,
  ReferenceItem,
} from '../shared/types.ts';
import { apiFetch } from '../lib/apiFetch.ts';
import { StatusTag } from './StatusTag.tsx';

interface CanvasImageStudioProps {
  references: ReferenceItem[];
  initialImageUrl?: string;
  initialHeadline?: string;
  initialAspectRatio?: AspectRatioOption;
  saveToPhotoGallery?: boolean;
  photoMode?: PhotoToolMode;
  photoTitle?: string;
  photoPrompt?: string;
  parentPhotoId?: string;
  onAssetSaved: (asset: DownloadAsset) => void;
  onPhotoGallerySaved?: (item: PhotoGalleryItem, asset: DownloadAsset) => void;
}

export function CanvasImageStudio({
  references,
  initialImageUrl,
  initialHeadline = '',
  initialAspectRatio = '9:16',
  saveToPhotoGallery = false,
  photoMode = 'edit-image',
  photoTitle = 'Edit Foto Kanvas',
  photoPrompt = '',
  parentPhotoId,
  onAssetSaved,
  onPhotoGallerySaved,
}: CanvasImageStudioProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [sourceUrl, setSourceUrl] = useState<string>(
    initialImageUrl || references[0]?.imageUrl || ''
  );
  const [aspect, setAspect] = useState<AspectRatioOption>(initialAspectRatio);
  const [headline, setHeadline] = useState<string>(initialHeadline);
  const [subline, setSubline] = useState<string>('APOCAL STUDIO');
  const [brightness, setBrightness] = useState<number>(100);
  const [contrast, setContrast] = useState<number>(105);
  const [saturation, setSaturation] = useState<number>(105);
  const [vignette, setVignette] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [message, setMessage] = useState<string>('');

  useEffect(() => {
    if (initialImageUrl) setSourceUrl(initialImageUrl);
  }, [initialImageUrl]);

  useEffect(() => {
    if (initialHeadline) setHeadline(initialHeadline);
  }, [initialHeadline]);

  useEffect(() => {
    setAspect(initialAspectRatio);
  }, [initialAspectRatio]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dims: Record<AspectRatioOption, { w: number; h: number }> = {
      '9:16': { w: 540, h: 960 },
      '1:1': { w: 720, h: 720 },
      '4:3': { w: 800, h: 600 },
      '16:9': { w: 960, h: 540 },
    };
    const { w, h } = dims[aspect];
    canvas.width = w;
    canvas.height = h;

    const drawOverlay = () => {
      if (vignette) {
        const grad = ctx.createLinearGradient(0, h * 0.45, 0, h);
        grad.addColorStop(0, 'rgba(0,0,0,0)');
        grad.addColorStop(1, 'rgba(15,15,14,0.82)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);
      }

      if (headline.trim()) {
        ctx.save();
        ctx.fillStyle = '#FFFFFF';
        const fontSize = aspect === '9:16' ? 38 : 44;
        ctx.font = `700 ${fontSize}px "Bricolage Grotesque", sans-serif`;
        ctx.textAlign = 'center';
        ctx.shadowColor = 'rgba(0,0,0,0.55)';
        ctx.shadowBlur = 12;

        const words = headline.trim().split(/\s+/);
        const lines: string[] = [];
        let line = '';
        const maxWidth = w * 0.82;
        for (const word of words) {
          const test = line ? `${line} ${word}` : word;
          if (ctx.measureText(test).width > maxWidth && line) {
            lines.push(line);
            line = word;
          } else {
            line = test;
          }
        }
        if (line) lines.push(line);

        const baseY = h - (lines.length * (fontSize + 8) + 64);
        lines.slice(0, 4).forEach((ln, idx) => {
          ctx.fillText(ln, w / 2, baseY + idx * (fontSize + 8));
        });
        ctx.restore();
      }

      if (subline.trim()) {
        ctx.save();
        ctx.fillStyle = 'rgba(255,255,255,0.82)';
        ctx.font = '500 18px "Plus Jakarta Sans", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(subline.trim().slice(0, 48), w / 2, h - 32);
        ctx.restore();
      }
    };

    const drawFallbackBg = () => {
      const grad = ctx.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, '#272724');
      grad.addColorStop(1, '#D94826');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
      drawOverlay();
    };

    if (!sourceUrl) {
      drawFallbackBg();
      return;
    }

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      ctx.save();
      ctx.filter = `brightness(${brightness}%) contrast(${contrast}%) saturate(${saturation}%)`;
      const scale = Math.max(w / img.width, h / img.height);
      const dw = img.width * scale;
      const dh = img.height * scale;
      ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
      ctx.restore();
      drawOverlay();
    };
    img.onerror = drawFallbackBg;
    img.src = sourceUrl;
  }, [sourceUrl, aspect, headline, subline, brightness, contrast, saturation, vignette]);

  const handleLocalFile = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setSourceUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSave = async (downloadImmediately: boolean) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setSaving(true);
    setMessage('');
    try {
      const dataUrl = canvas.toDataURL('image/png');
      if (saveToPhotoGallery) {
        const res = await apiFetch('/api/photo/save-gallery', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            dataUrl,
            title: photoTitle || headline || 'Edit Foto Lokal',
            prompt: photoPrompt || headline || 'Suntingan HTML5 Canvas Lokal',
            mode: photoMode,
            aspectRatio: aspect,
            sourceImageUrl: sourceUrl && !sourceUrl.startsWith('data:') ? sourceUrl : undefined,
            parentId: parentPhotoId,
          }),
        });
        const json = (await res.json()) as {
          photoItem?: PhotoGalleryItem;
          asset?: DownloadAsset;
          error?: string;
        };
        if (!res.ok || !json.asset || !json.photoItem) {
          throw new Error(json.error || 'Gagal menyimpan gambar ke Galeri Foto.');
        }
        onAssetSaved(json.asset);
        onPhotoGallerySaved?.(json.photoItem, json.asset);
        setMessage('Tersimpan ke Galeri Foto (riwayat versi) & Pusat Unduhan.');
        if (downloadImmediately) {
          const a = document.createElement('a');
          a.href = `${json.asset.url}?download=1`;
          a.download = json.asset.name;
          a.click();
        }
      } else {
        const res = await apiFetch('/api/creative/save-canvas-asset', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            dataUrl,
            name: `thumbnail_${aspect.replace(':', 'x')}.png`,
            sourceLabel: 'Editor Gambar & Thumbnail Lokal',
          }),
        });
        const json = (await res.json()) as { url?: string; asset?: DownloadAsset; error?: string };
        if (!res.ok || !json.asset) {
          throw new Error(json.error || 'Gagal menyimpan gambar.');
        }
        onAssetSaved(json.asset);
        setMessage('Gambar tersimpan ke Pusat Unduhan.');
        if (downloadImmediately) {
          const a = document.createElement('a');
          a.href = `${json.asset.url}?download=1`;
          a.download = json.asset.name;
          a.click();
        }
      }
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Gagal menyimpan gambar.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E5E5E0]">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-base font-semibold text-[#141413]">Editor Gambar & Pembuat Thumbnail</h3>
            <StatusTag status="WORKING" />
          </div>
          <p className="text-xs text-[#5C5C57] mt-0.5">
            Sunting warna, rasio, dan teks judul langsung di browser tanpa biaya kuota.
          </p>
        </div>
        <label className="inline-flex items-center gap-2 px-3 min-h-[44px] text-xs font-medium bg-white border border-[#D8D8D2] rounded-xl cursor-pointer hover:bg-[#F2F2EE] transition-colors">
          <ImageIcon className="w-4 h-4" />
          <span>Unggah Foto</span>
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => handleLocalFile(e.target.files?.[0])}
          />
        </label>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-6 flex flex-col items-center bg-[#EFECE6] border border-[#E5E5E0] rounded-2xl p-4">
          <canvas
            ref={canvasRef}
            data-testid="canvas-image-editor"
            className="max-h-[420px] w-auto max-w-full rounded-xl shadow-sm bg-[#1C1C1A]"
          />
        </div>

        <div className="lg:col-span-6 space-y-4">
          <div>
            <span className="block text-xs font-medium text-[#5C5C57] mb-1.5">Sumber Referensi Cepat</span>
            <div className="flex flex-wrap gap-2">
              {references.slice(0, 5).map((ref) => (
                <button
                  key={ref.id}
                  type="button"
                  onClick={() => setSourceUrl(ref.imageUrl)}
                  className={`shrink-0 min-h-[44px] px-3 py-1.5 rounded-xl border text-xs font-medium transition-colors whitespace-nowrap ${
                    sourceUrl === ref.imageUrl
                      ? 'border-[#D94826] bg-[#D94826]/10 text-[#141413]'
                      : 'border-[#E5E5E0] bg-white text-[#5C5C57] hover:text-[#141413]'
                  }`}
                >
                  {ref.name}
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className="block text-xs font-medium text-[#5C5C57] mb-1.5">Rasio Kanvas</span>
            <div className="grid grid-cols-4 gap-2">
              {(['9:16', '1:1', '4:3', '16:9'] as AspectRatioOption[]).map((ratio) => (
                <button
                  key={ratio}
                  type="button"
                  onClick={() => setAspect(ratio)}
                  className={`min-h-[44px] rounded-xl text-xs font-mono font-medium border transition-colors ${
                    aspect === ratio
                      ? 'bg-[#141413] text-white border-[#141413]'
                      : 'bg-white text-[#5C5C57] border-[#E5E5E0] hover:text-[#141413]'
                  }`}
                >
                  {ratio}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="thumb-headline" className="block text-xs font-medium text-[#5C5C57] mb-1">
                Judul di Gambar
              </label>
              <input
                id="thumb-headline"
                type="text"
                value={headline}
                onChange={(e) => setHeadline(e.target.value)}
                placeholder="Contoh: Rahasia Kopi Pagi"
                className="w-full min-h-[44px] px-3 text-sm bg-white border border-[#D8D8D2] rounded-xl focus:outline-none focus:border-[#D94826]"
              />
            </div>
            <div>
              <label htmlFor="thumb-subline" className="block text-xs font-medium text-[#5C5C57] mb-1">
                Keterangan Bawah
              </label>
              <input
                id="thumb-subline"
                type="text"
                value={subline}
                onChange={(e) => setSubline(e.target.value)}
                placeholder="Nama kanal atau catatan"
                className="w-full min-h-[44px] px-3 text-sm bg-white border border-[#D8D8D2] rounded-xl focus:outline-none focus:border-[#D94826]"
              />
            </div>
          </div>

          <div className="space-y-2.5 text-xs bg-[#FAF9F6] border border-[#ECECE7] rounded-xl p-3">
            <label className="block space-y-1">
              <span className="flex justify-between text-[#5C5C57]">
                <span>Cahaya</span>
                <span className="font-mono tabular-nums">{brightness}%</span>
              </span>
              <input
                type="range"
                min={60}
                max={150}
                value={brightness}
                onChange={(e) => setBrightness(Number(e.target.value))}
                className="w-full accent-[#D94826]"
              />
            </label>
            <label className="block space-y-1">
              <span className="flex justify-between text-[#5C5C57]">
                <span>Kontras</span>
                <span className="font-mono tabular-nums">{contrast}%</span>
              </span>
              <input
                type="range"
                min={60}
                max={160}
                value={contrast}
                onChange={(e) => setContrast(Number(e.target.value))}
                className="w-full accent-[#D94826]"
              />
            </label>
            <label className="block space-y-1">
              <span className="flex justify-between text-[#5C5C57]">
                <span>Warna</span>
                <span className="font-mono tabular-nums">{saturation}%</span>
              </span>
              <input
                type="range"
                min={0}
                max={180}
                value={saturation}
                onChange={(e) => setSaturation(Number(e.target.value))}
                className="w-full accent-[#D94826]"
              />
            </label>
          </div>

          <div className="flex items-center justify-between pt-1">
            <label className="inline-flex items-center gap-2 text-xs text-[#141413] cursor-pointer min-h-[44px]">
              <input
                type="checkbox"
                checked={vignette}
                onChange={(e) => setVignette(e.target.checked)}
                className="w-4 h-4 accent-[#D94826]"
              />
              <span>Gradasi gelap agar teks jelas</span>
            </label>
            <button
              type="button"
              onClick={() => {
                setBrightness(100);
                setContrast(105);
                setSaturation(105);
                setVignette(true);
              }}
              className="inline-flex items-center gap-1.5 text-xs text-[#5C5C57] hover:text-[#141413] min-h-[44px] px-2"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Atur Ulang</span>
            </button>
          </div>

          <div className="flex flex-wrap gap-2.5 pt-1">
            <button
              type="button"
              disabled={saving}
              onClick={() => handleSave(false)}
              className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 px-4 text-sm font-medium bg-white border border-[#141413] text-[#141413] rounded-xl hover:bg-[#F2F2EE] transition-colors disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              <span>{saveToPhotoGallery ? 'Simpan ke Galeri' : 'Simpan'}</span>
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => handleSave(true)}
              className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 px-4 text-sm font-medium bg-[#D94826] text-white rounded-xl hover:bg-[#BF3B1C] transition-colors disabled:opacity-50"
            >
              <Download className="w-4 h-4" />
              <span>Unduh PNG</span>
            </button>
          </div>
          {message && <p className="text-xs text-emerald-700 font-medium">{message}</p>}
        </div>
      </div>
    </div>
  );
}
