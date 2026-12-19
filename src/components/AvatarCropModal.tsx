import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Loader2, Minus, Plus, RotateCw, X } from 'lucide-react';
import { useScrollLock } from '../hooks/useScrollLock';

interface AvatarCropModalProps {
  imageSrc: string;
  onCancel: () => void;
  onConfirm: (croppedFile: File) => Promise<void> | void;
}

const CROP_SIZE = 280;
const OUTPUT_SIZE = 512;
const MIN_ZOOM = 1;
const MAX_ZOOM = 3.5;

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export const AvatarCropModal: React.FC<AvatarCropModalProps> = ({
  imageSrc,
  onCancel,
  onConfirm,
}) => {
  useScrollLock(true);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStartRef = useRef<{ dist: number; zoom: number } | null>(null);

  const [imgReady, setImgReady] = useState(false);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [natSize, setNatSize] = useState<{ w: number; h: number }>({ w: 1, h: 1 });
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [interacted, setInteracted] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setImgReady(false);
    setLoadErr(null);
    setZoom(1);
    setRotation(0);
    setOffset({ x: 0, y: 0 });
  }, [imageSrc]);

  const effSize = useMemo(() => {
    const swapped = rotation % 180 !== 0;
    return swapped ? { w: natSize.h, h: natSize.w } : { w: natSize.w, h: natSize.h };
  }, [natSize, rotation]);

  const baseScale = useMemo(() => {
    if (!effSize.w || !effSize.h) return 1;
    return Math.max(CROP_SIZE / effSize.w, CROP_SIZE / effSize.h);
  }, [effSize]);

  const totalScale = baseScale * zoom;

  const maxOffsets = useMemo(() => {
    const dispW = effSize.w * totalScale;
    const dispH = effSize.h * totalScale;
    return {
      x: Math.max(0, (dispW - CROP_SIZE) / 2),
      y: Math.max(0, (dispH - CROP_SIZE) / 2),
    };
  }, [effSize, totalScale]);

  const clampOffset = useCallback(
    (x: number, y: number, bounds = maxOffsets) => ({
      x: clamp(x, -bounds.x, bounds.x),
      y: clamp(y, -bounds.y, bounds.y),
    }),
    [maxOffsets]
  );

  const applyZoom = useCallback(
    (nextZoomRaw: number) => {
      const nextZoom = clamp(nextZoomRaw, MIN_ZOOM, MAX_ZOOM);
      const nextTotalScale = baseScale * nextZoom;
      const nextBounds = {
        x: Math.max(0, (effSize.w * nextTotalScale - CROP_SIZE) / 2),
        y: Math.max(0, (effSize.h * nextTotalScale - CROP_SIZE) / 2),
      };
      setZoom(nextZoom);
      setOffset((prev) => ({
        x: clamp(prev.x, -nextBounds.x, nextBounds.x),
        y: clamp(prev.y, -nextBounds.y, nextBounds.y),
      }));
    },
    [baseScale, effSize]
  );

  const handleRotate = () => {
    const nextRot = (rotation + 90) % 360;
    const swapped = nextRot % 180 !== 0;
    const nextEffW = swapped ? natSize.h : natSize.w;
    const nextEffH = swapped ? natSize.w : natSize.h;
    const nextBase = Math.max(CROP_SIZE / (nextEffW || 1), CROP_SIZE / (nextEffH || 1));
    const nextTotal = nextBase * zoom;
    const nextBounds = {
      x: Math.max(0, (nextEffW * nextTotal - CROP_SIZE) / 2),
      y: Math.max(0, (nextEffH * nextTotal - CROP_SIZE) / 2),
    };
    setRotation(nextRot);
    setOffset((prev) => ({
      x: clamp(prev.x, -nextBounds.x, nextBounds.x),
      y: clamp(prev.y, -nextBounds.y, nextBounds.y),
    }));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!imgReady || saving) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore capture errors
    }
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    setInteracted(true);

    if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      pinchStartRef.current = { dist: Math.max(1, dist), zoom };
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const prevPt = pointersRef.current.get(e.pointerId);
    if (!prevPt) return;

    const dx = e.clientX - prevPt.x;
    const dy = e.clientY - prevPt.y;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size >= 2 && pinchStartRef.current) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const ratio = dist / pinchStartRef.current.dist;
      applyZoom(pinchStartRef.current.zoom * ratio);
      return;
    }

    if (pointersRef.current.size === 1) {
      setOffset((prev) => clampOffset(prev.x + dx, prev.y + dy));
    }
  };

  const handlePointerUpOrCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(e.pointerId);
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore release errors
    }
    if (pointersRef.current.size < 2) {
      pinchStartRef.current = null;
    }
    if (pointersRef.current.size === 0) {
      setInteracted(false);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!imgReady || saving) return;
    const delta = -e.deltaY * 0.0022;
    applyZoom(zoom + delta);
  };

  const handleConfirm = async () => {
    const imgEl = imgRef.current;
    if (!imgEl || !imgReady || saving) return;
    setSaving(true);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = OUTPUT_SIZE;
      canvas.height = OUTPUT_SIZE;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Could not prepare image cropper.');

      const outRatio = OUTPUT_SIZE / CROP_SIZE;
      const drawScale = totalScale * outRatio;
      const drawW = natSize.w * drawScale;
      const drawH = natSize.h * drawScale;

      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, OUTPUT_SIZE, OUTPUT_SIZE);
      ctx.save();
      ctx.translate(
        OUTPUT_SIZE / 2 + offset.x * outRatio,
        OUTPUT_SIZE / 2 + offset.y * outRatio
      );
      ctx.rotate((rotation * Math.PI) / 180);
      ctx.drawImage(imgEl, -drawW / 2, -drawH / 2, drawW, drawH);
      ctx.restore();

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.9)
      );
      if (!blob || blob.size === 0) {
        throw new Error('Could not export cropped photo.');
      }

      const file = new File([blob], `dp_${Date.now()}.jpg`, { type: 'image/jpeg' });
      await onConfirm(file);
    } catch (err) {
      setLoadErr(err instanceof Error ? err.message : 'Could not crop photo.');
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Adjust profile photo"
      onClick={(e) => {
        e.stopPropagation();
        if (!saving) onCancel();
      }}
      onPointerDown={(e) => e.stopPropagation()}
      className="fixed inset-0 z-[95] bg-black/45 dark:bg-black/70 backdrop-blur-md flex items-center justify-center p-4 touch-none overscroll-none animate-folio-enter"
    >
      <div
        data-folio-modal-content="true"
        onClick={(e) => e.stopPropagation()}
        className="folio-glass w-full max-w-sm rounded-3xl p-5 space-y-4 shadow-2xl"
      >
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-black dark:text-white">
              Adjust profile photo
            </h2>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
              Drag to reposition · Pinch or slide to zoom
            </p>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onCancel}
            aria-label="Close photo editor"
            className="folio-glass-pill w-8 h-8 rounded-full flex items-center justify-center text-neutral-600 dark:text-neutral-300 hover:text-black dark:hover:text-white disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Circular Crop Stage */}
        <div
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUpOrCancel}
          onPointerCancel={handlePointerUpOrCancel}
          onWheel={handleWheel}
          className="relative mx-auto rounded-2xl overflow-hidden bg-neutral-950 touch-none select-none cursor-grab active:cursor-grabbing flex items-center justify-center"
          style={{ width: CROP_SIZE, height: CROP_SIZE }}
        >
          <img
            ref={imgRef}
            src={imageSrc}
            alt="Crop preview"
            draggable={false}
            onLoad={(e) => {
              const el = e.currentTarget;
              setNatSize({
                w: Math.max(1, el.naturalWidth || 1),
                h: Math.max(1, el.naturalHeight || 1),
              });
              setImgReady(true);
            }}
            onError={() => {
              setLoadErr('Could not load this image. Please choose another photo.');
            }}
            style={{
              width: natSize.w,
              height: natSize.h,
              maxWidth: 'none',
              maxHeight: 'none',
              transform: `translate3d(${offset.x}px, ${offset.y}px, 0) rotate(${rotation}deg) scale(${totalScale})`,
              transformOrigin: 'center center',
            }}
            className={`pointer-events-none select-none transition-opacity duration-150 ${
              imgReady ? 'opacity-100' : 'opacity-0'
            }`}
          />

          {/* Circular Instagram-style crop mask */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-full ring-1 ring-white/80"
            style={{ boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.56)' }}
          />

          {/* Subtle alignment grid shown while panning/zooming */}
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute inset-0 rounded-full overflow-hidden transition-opacity duration-150 ${
              interacted ? 'opacity-70' : 'opacity-0'
            }`}
          >
            <div className="absolute inset-y-0 left-1/3 w-px bg-white/30" />
            <div className="absolute inset-y-0 left-2/3 w-px bg-white/30" />
            <div className="absolute inset-x-0 top-1/3 h-px bg-white/30" />
            <div className="absolute inset-x-0 top-2/3 h-px bg-white/30" />
          </div>

          {!imgReady && !loadErr && (
            <div className="absolute inset-0 flex items-center justify-center text-white/75">
              <Loader2 className="w-6 h-6 animate-spin" />
            </div>
          )}
        </div>

        {loadErr && (
          <p className="text-xs text-center text-red-600 dark:text-red-400">{loadErr}</p>
        )}

        {/* Zoom Slider & Rotate */}
        <div className="flex items-center gap-2.5 px-1">
          <button
            type="button"
            disabled={!imgReady || saving || zoom <= MIN_ZOOM}
            onClick={() => applyZoom(zoom - 0.2)}
            aria-label="Zoom out"
            className="folio-glass-pill w-7 h-7 rounded-full flex items-center justify-center text-black dark:text-white disabled:opacity-40 shrink-0"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>

          <input
            type="range"
            min={MIN_ZOOM}
            max={MAX_ZOOM}
            step={0.01}
            value={zoom}
            disabled={!imgReady || saving}
            onChange={(e) => applyZoom(parseFloat(e.target.value))}
            aria-label="Zoom level"
            className="flex-1 accent-black dark:accent-white cursor-pointer"
          />

          <button
            type="button"
            disabled={!imgReady || saving || zoom >= MAX_ZOOM}
            onClick={() => applyZoom(zoom + 0.2)}
            aria-label="Zoom in"
            className="folio-glass-pill w-7 h-7 rounded-full flex items-center justify-center text-black dark:text-white disabled:opacity-40 shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            disabled={!imgReady || saving}
            onClick={handleRotate}
            aria-label="Rotate 90 degrees"
            title="Rotate"
            className="folio-glass-pill w-7 h-7 rounded-full flex items-center justify-center text-black dark:text-white disabled:opacity-40 shrink-0"
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Cancel / Save Actions */}
        <div className="flex items-center gap-2 pt-1">
          <button
            type="button"
            disabled={saving}
            onClick={onCancel}
            className="flex-1 folio-glass-pill py-2.5 rounded-full text-xs font-medium text-black dark:text-white active:scale-[0.98] transition-transform disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!imgReady || saving || Boolean(loadErr)}
            onClick={() => void handleConfirm()}
            className="flex-1 py-2.5 rounded-full text-xs font-semibold bg-black text-white dark:bg-white dark:text-black inline-flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform disabled:opacity-50"
          >
            {saving ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Saving…</span>
              </>
            ) : (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>Save photo</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
