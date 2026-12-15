import { App as AppPlugin } from '@capacitor/app';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon';

const MAX_SCALE = 8;
const DOUBLE_TAP_SCALE = 2.5;
const TAP_MS = 300;
const TAP_SLOP = 10;

interface Pointer { x: number; y: number }

/**
 * Full-screen image over the reader: pinch or double-tap to zoom, one finger pans while zoomed, tap outside the image, the close
 * button or Android back closes. Gestures only write `transform` on the image (no layout, no React state), so they stay on the
 * compositor. The image box is sized once to fit the screen; scale and translation are relative to its centre.
 */
export function Lightbox({ src, alt, onClose }: { src: string; alt: string; onClose: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  const img = useRef<HTMLImageElement>(null);
  const view = useRef({ scale: 1, x: 0, y: 0 });
  const pointers = useRef(new Map<number, Pointer>());
  const pinch = useRef({ dist: 0, scale: 1 });
  const down = useRef({ at: 0, x: 0, y: 0, moved: false });
  const lastTap = useRef({ at: 0, x: 0, y: 0 });
  const latestClose = useRef(onClose);
  latestClose.current = onClose;

  const apply = (animate = false) => {
    const el = img.current;
    if (!el) return;
    const { scale, x, y } = view.current;
    el.style.transition = animate ? 'transform 180ms cubic-bezier(.2,0,0,1)' : 'none';
    el.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
  };
  /** Keep the zoomed image covering the screen: pan is limited to the overhang, and an image smaller than the screen stays centred. */
  const clamp = () => {
    const el = img.current!, v = view.current;
    v.scale = Math.min(MAX_SCALE, Math.max(1, v.scale));
    const reach = (size: number, screen: number) => Math.max(0, (size * v.scale - screen) / 2);
    const mx = reach(el.offsetWidth, innerWidth), my = reach(el.offsetHeight, innerHeight);
    v.x = Math.min(mx, Math.max(-mx, v.x));
    v.y = Math.min(my, Math.max(-my, v.y));
  };
  /** Zoom to `scale` keeping the image point under (cx, cy) in place. */
  const zoomAt = (scale: number, cx: number, cy: number) => {
    const v = view.current, k = Math.min(MAX_SCALE, Math.max(1, scale)) / v.scale;
    const px = cx - innerWidth / 2, py = cy - innerHeight / 2;
    v.x = px - (px - v.x) * k;
    v.y = py - (py - v.y) * k;
    v.scale *= k;
  };
  const fit = () => {
    const el = img.current!;
    const ratio = Math.min(innerWidth / el.naturalWidth, innerHeight / el.naturalHeight);
    el.style.width = `${el.naturalWidth * ratio}px`;
    el.style.height = `${el.naturalHeight * ratio}px`;
    el.style.imageRendering = el.naturalWidth <= 320 ? 'pixelated' : ''; // pixel-art screenshots stay crisp when scaled up
    el.style.visibility = 'visible';
    clamp();
    apply();
  };

  useLayoutEffect(() => {
    const el = img.current!;
    if (el.complete && el.naturalWidth) fit();
    addEventListener('resize', fit);
    return () => removeEventListener('resize', fit);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const back = AppPlugin.addListener('backButton', () => latestClose.current());
    return () => { back.then((h) => h.remove()); };
  }, []);

  const centre = () => {
    const [a, b] = [...pointers.current.values()];
    return { x: b ? (a!.x + b.x) / 2 : a!.x, y: b ? (a!.y + b.y) / 2 : a!.y };
  };
  const startPinch = () => {
    const [a, b] = [...pointers.current.values()];
    pinch.current = { dist: Math.hypot(a!.x - b!.x, a!.y - b!.y) || 1, scale: view.current.scale };
  };

  const onDown = (e: React.PointerEvent) => {
    if ((e.target as Element).closest('button')) return;
    root.current!.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 1) down.current = { at: e.timeStamp, x: e.clientX, y: e.clientY, moved: false };
    else { down.current.moved = true; startPinch(); }
  };
  const onMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    const before = centre();
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const now = centre(), v = view.current;
    if (Math.hypot(e.clientX - down.current.x, e.clientY - down.current.y) > TAP_SLOP) down.current.moved = true;
    if (pointers.current.size < 2 && v.scale === 1) return;
    v.x += now.x - before.x;
    v.y += now.y - before.y;
    if (pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      zoomAt(pinch.current.scale * (Math.hypot(a!.x - b!.x, a!.y - b!.y) / pinch.current.dist), now.x, now.y);
    }
    clamp();
    apply();
  };
  const onUp = (e: React.PointerEvent) => {
    if (!pointers.current.delete(e.pointerId) || pointers.current.size) return;
    if (e.type !== 'pointerup' || down.current.moved || e.timeStamp - down.current.at > TAP_MS) return;
    const r = img.current!.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return onClose();
    const prev = lastTap.current;
    const double = e.timeStamp - prev.at < TAP_MS && Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < 40;
    lastTap.current = double ? { at: 0, x: 0, y: 0 } : { at: e.timeStamp, x: e.clientX, y: e.clientY };
    if (!double) return;
    zoomAt(view.current.scale > 1.05 ? 1 : DOUBLE_TAP_SCALE, e.clientX, e.clientY);
    clamp();
    apply(true);
  };

  return createPortal(
    <div className="lightbox" ref={root} role="dialog" aria-label="Image" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
      <img ref={img} src={src} alt={alt} draggable={false} decoding="async" onLoad={fit} />
      <button className="icon-btn lightbox-close" onClick={onClose} aria-label="Close image"><Icon name="close" /></button>
    </div>,
    document.body,
  );
}
