import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Download, Image as ImageIcon, ImagePlus, RotateCcw, Save } from 'lucide-react';
import type {
  AspectRatioOption,
  DownloadAsset,
  PhotoGalleryItem,
  PhotoToolMode,
  ReferenceItem,
} from '../shared/types.ts';
import { apiFetch } from '../lib/apiFetch.ts';

export interface CanvasImageStudioHandle {
  save: (downloadImmediately?: boolean) => Promise<void>;
}

interface CanvasImageStudioProps {
  references: ReferenceItem[];
  initialImageUrl?: string;
  initialHeadline?: string;
  initialAspectRatio?: AspectRatioOption;
  onAspectRatioChange?: (ratio: AspectRatioOption) => void;
  saveToPhotoGallery?: boolean;
  photoMode?: PhotoToolMode;
  photoTitle?: string;
  photoPrompt?: string;
  parentPhotoId?: string;
  onAssetSaved: (asset: DownloadAsset) => void;
  onPhotoGallerySaved?: (item: PhotoGalleryItem, asset: DownloadAsset) => void;
  minimalLayout?: boolean;
  showControlsPanel?: boolean;
  onSourceImageSelected?: (url: string) => void;
}

export const CanvasImageStudio = forwardRef<CanvasImageStudioHandle, CanvasImageStudioProps>(
  function CanvasImageStudio(
    {
      references,
      initialImageUrl,
      initialHeadline = '',
      initialAspectRatio = '9:16',
      onAspectRatioChange,
      saveToPhotoGallery = false,
      photoMode = 'edit-image',
      photoTitle = 'Edit Foto Kanvas',
      photoPrompt = '',
      parentPhotoId,
      onAssetSaved,
      onPhotoGallerySaved,
      minimalLayout = false,
      showControlsPanel = true,
      onSourceImageSelected,
    },
    ref
  ) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const [sourceUrl, setSourceUrl] = useState<string>(initialImageUrl || '');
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
      setSourceUrl(initialImageUrl || '');
    }, [initialImageUrl]);

    useEffect(() => {
      setHeadline(initialHeadline);
    }, [initialHeadline]);

    useEffect(() => {
      setAspect(initialAspectRatio);
    }, [initialAspectRatio]);

    const effectiveSourceUrl = sourceUrl || (minimalLayout ? '' : references[0]?.imageUrl || '');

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
          grad.addColorStop(1, 'rgba(10,10,12,0.82)');
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, w, h);
        }

        if (headline.trim()) {
          ctx.save();
          ctx.fillStyle = '#FFFFFF';
          const fontSize = aspect === '9:16' ? 38 : 44;
          ctx.font = `700 ${fontSize}px "Bricolage Grotesque", sans-serif`;
          ctx.textAlign = 'center';
          ctx.shadowColor = 'rgba(0,0,0,0.6)';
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

        if (subline.trim() && (headline.trim() || !minimalLayout)) {
          ctx.save();
          ctx.fillStyle = 'rgba(255,255,255,0.78)';
          ctx.font = '500 18px "Plus Jakarta Sans", sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(subline.trim().slice(0, 48), w / 2, h - 32);
          ctx.restore();
        }
      };

      const drawFallbackBg = () => {
        const grad = ctx.createLinearGradient(0, 0, w, h);
        grad.addColorStop(0, '#1D2027');
        grad.addColorStop(1, '#2B2123');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);
        drawOverlay();
      };

      if (!effectiveSourceUrl) {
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
      img.src = effectiveSourceUrl;
    }, [effectiveSourceUrl, aspect, headline, subline, brightness, contrast, saturation, vignette, minimalLayout]);

    const handleLocalFile = (file: File | undefined) => {
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          setSourceUrl(reader.result);
          onSourceImageSelected?.(reader.result);
        }
      };
      reader.readAsDataURL(file);
    };

    const handleSave = async (downloadImmediately = false) => {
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
              prompt: photoPrompt || headline || 'Suntingan Kanvas Lokal',
              mode: photoMode,
              aspectRatio: aspect,
              sourceImageUrl:
                effectiveSourceUrl && !effectiveSourceUrl.startsWith('data:')
                  ? effectiveSourceUrl
                  : undefined,
              parentId: parentPhotoId,
            }),
          });
          const json = (await res.json()) as {
            photoItem?: PhotoGalleryItem;
            asset?: DownloadAsset;
            error?: string;
          };
          if (!res.ok || !json.asset || !json.photoItem) {
            throw new Error(json.error || 'Gagal menyimpan gambar.');
          }
          onAssetSaved(json.asset);
          onPhotoGallerySaved?.(json.photoItem, json.asset);
          if (!minimalLayout) {
            setMessage('Gambar tersimpan.');
          }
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
              sourceLabel: 'Editor Gambar Lokal',
            }),
          });
          const json = (await res.json()) as { url?: string; asset?: DownloadAsset; error?: string };
          if (!res.ok || !json.asset) {
            throw new Error(json.error || 'Gagal menyimpan gambar.');
          }
          onAssetSaved(json.asset);
          setMessage('Tersimpan ke Unduhan.');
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

    useImperativeHandle(ref, () => ({
      save: handleSave,
    }));

    const controlsBlock = (
      <div className="space-y-3 text-xs">
        <div className="grid grid-cols-4 gap-1.5">
          {(['9:16', '1:1', '4:3', '16:9'] as AspectRatioOption[]).map((ratio) => (
            <button
              key={ratio}
              type="button"
              onClick={() => {
                setAspect(ratio);
                onAspectRatioChange?.(ratio);
              }}
              className={`min-h-[40px] rounded-lg font-mono font-medium transition-colors ${
                aspect === ratio
                  ? 'bg-[#E55331] text-white'
                  : 'bg-[#1B1E26] text-[#9CA3AF] hover:text-white'
              }`}
            >
              {ratio}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <input
            aria-label="Judul di gambar"
            type="text"
            value={headline}
            onChange={(e) => setHeadline(e.target.value)}
            placeholder="Judul poster (opsional)..."
            className="w-full min-h-[40px] px-3 bg-[#1B1E26] text-[#F3F4F6] placeholder-[#6B7280] rounded-lg focus:outline-none"
          />
          <input
            aria-label="Keterangan bawah"
            type="text"
            value={subline}
            onChange={(e) => setSubline(e.target.value)}
            placeholder="Keterangan bawah..."
            className="w-full min-h-[40px] px-3 bg-[#1B1E26] text-[#F3F4F6] placeholder-[#6B7280] rounded-lg focus:outline-none"
          />
        </div>

        <div className="space-y-2 pt-1">
          <label className="block space-y-1">
            <span className="flex justify-between text-[#9CA3AF]">
              <span>Cahaya</span>
              <span className="font-mono tabular-nums text-[#F3F4F6]">{brightness}%</span>
            </span>
            <input
              type="range"
              min={60}
              max={150}
              value={brightness}
              onChange={(e) => setBrightness(Number(e.target.value))}
              className="w-full accent-[#E55331]"
            />
          </label>
          <label className="block space-y-1">
            <span className="flex justify-between text-[#9CA3AF]">
              <span>Kontras</span>
              <span className="font-mono tabular-nums text-[#F3F4F6]">{contrast}%</span>
            </span>
            <input
              type="range"
              min={60}
              max={160}
              value={contrast}
              onChange={(e) => setContrast(Number(e.target.value))}
              className="w-full accent-[#E55331]"
            />
          </label>
          <label className="block space-y-1">
            <span className="flex justify-between text-[#9CA3AF]">
              <span>Warna</span>
              <span className="font-mono tabular-nums text-[#F3F4F6]">{saturation}%</span>
            </span>
            <input
              type="range"
              min={0}
              max={180}
              value={saturation}
              onChange={(e) => setSaturation(Number(e.target.value))}
              className="w-full accent-[#E55331]"
            />
          </label>
        </div>

        <div className="flex items-center justify-between">
          <label className="inline-flex items-center gap-2 text-[#D1D5DB] cursor-pointer min-h-[40px]">
            <input
              type="checkbox"
              checked={vignette}
              onChange={(e) => setVignette(e.target.checked)}
              className="w-4 h-4 accent-[#E55331]"
            />
            <span>Gradasi gelap</span>
          </label>
          <button
            type="button"
            onClick={() => {
              setBrightness(100);
              setContrast(105);
              setSaturation(105);
              setVignette(true);
            }}
            className="inline-flex items-center gap-1 text-[#9CA3AF] hover:text-white min-h-[40px] px-2"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset</span>
          </button>
        </div>
      </div>
    );

    if (minimalLayout) {
      return (
        <div className="space-y-3">
          {/* Primary Preview / Upload Dropzone */}
          <div className="relative bg-[#1F232B] rounded-xl overflow-hidden min-h-[210px] sm:min-h-[250px] flex flex-col items-center justify-center p-3">
            {effectiveSourceUrl || headline.trim() ? (
              <>
                <canvas
                  ref={canvasRef}
                  data-testid="canvas-image-editor"
                  className="max-h-[270px] w-auto max-w-full rounded-lg"
                />
                <label className="mt-2.5 inline-flex items-center gap-1.5 px-3 min-h-[38px] bg-[#14161B]/90 hover:bg-[#14161B] text-xs font-medium text-[#F3F4F6] rounded-lg cursor-pointer transition-colors">
                  <ImagePlus className="w-3.5 h-3.5 text-[#E55331]" />
                  <span>Ganti Foto</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      handleLocalFile(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                </label>
              </>
            ) : (
              <>
                <canvas ref={canvasRef} data-testid="canvas-image-editor" className="hidden" />
                <label className="w-full h-full min-h-[190px] flex flex-col items-center justify-center gap-2.5 cursor-pointer text-center px-4">
                  <ImagePlus className="w-8 h-8 text-[#9CA3AF]" />
                  <span className="text-sm text-[#9CA3AF]">Pilih atau masukkan foto</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      handleLocalFile(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                </label>
              </>
            )}
          </div>

          {showControlsPanel && (
            <div className="pt-2 border-t border-[#252932] space-y-3">
              {controlsBlock}
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleSave(true)}
                  className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 bg-[#1B1E26] hover:bg-[#232732] text-[#F3F4F6] text-xs font-medium rounded-lg"
                >
                  <Download className="w-3.5 h-3.5 text-[#E55331]" />
                  <span>Unduh PNG</span>
                </button>
              </div>
            </div>
          )}

          {message && <p className="text-xs text-emerald-300">{message}</p>}
        </div>
      );
    }

    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-medium text-[#F3F4F6]">Editor Thumbnail Kanvas</p>
          <label className="inline-flex items-center gap-1.5 px-3 min-h-[40px] text-xs font-medium bg-[#1B1E26] text-[#F3F4F6] rounded-lg cursor-pointer hover:bg-[#232732]">
            <ImageIcon className="w-4 h-4 text-[#E55331]" />
            <span>Pilih Foto</span>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => handleLocalFile(e.target.files?.[0])}
            />
          </label>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-6 flex items-center justify-center bg-[#1F232B] rounded-xl p-4">
            <canvas
              ref={canvasRef}
              data-testid="canvas-image-editor"
              className="max-h-[360px] w-auto max-w-full rounded-lg"
            />
          </div>

          <div className="lg:col-span-6 space-y-3">
            {controlsBlock}
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSave(false)}
                className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 text-xs font-semibold bg-[#F3F4F6] text-[#0C0D10] rounded-xl hover:bg-white"
              >
                <Save className="w-4 h-4" />
                <span>{saveToPhotoGallery ? 'Simpan' : 'Simpan'}</span>
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSave(true)}
                className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 text-xs font-semibold bg-[#E55331] text-white rounded-xl hover:bg-[#CF4526]"
              >
                <Download className="w-4 h-4" />
                <span>Unduh PNG</span>
              </button>
            </div>
            {message && <p className="text-xs text-emerald-300">{message}</p>}
          </div>
        </div>
      </div>
    );
  }
);
