import type { ProviderId, SavedAsset } from '@wutdo/core';
import { type Ref, useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';
import { useLocalUrls } from './position';
import { rommThumb } from './romm';
import { Sheet } from './Sheet';
import { SourceIcon } from './SourceIcon';

export function Thumb({ src, icon, fit, ref }: { src?: string; icon: string; fit?: 'contain'; ref?: Ref<HTMLSpanElement> }) {
  const [failed, setFailed] = useState(false);
  return <span ref={ref} className={`thumb${fit ? ` ${fit}` : ''}`}>{src && !failed ? <img src={src} alt="" loading="lazy" draggable={false} onError={() => setFailed(true)} /> : <Icon name={icon} />}</span>;
}

/** A `Thumb` kept on the device, fetched when its row first comes near the screen. */
export function CachedThumb({ cacheKey, url, icon, fit }: { cacheKey: string; url?: string; icon: string; fit?: 'contain' }) {
  const box = useRef<HTMLSpanElement>(null);
  const [assets, setAssets] = useState<Record<string, SavedAsset>>();
  useEffect(() => {
    if (!url) return;
    const seen = new IntersectionObserver(([entry]) => {
      if (!entry!.isIntersecting) return;
      seen.disconnect();
      void rommThumb(cacheKey, url, fit).then((image) => image && setAssets({ [url]: image }), () => {});
    }, { root: box.current!.closest('.page'), rootMargin: '200px' });
    seen.observe(box.current!);
    return () => seen.disconnect();
  }, [cacheKey, url]);
  const localUrl = useLocalUrls(assets);
  return <Thumb ref={box} src={url && localUrl(url)} icon={icon} fit={fit} />;
}

/** Choose the guide site to search a game on. */
export const SourceSheet = ({ title, sources, onPick, onClose }: { title: string; sources: Array<{ id: ProviderId; name: string }>; onPick: (pid: ProviderId) => void; onClose: () => void }) => (
  <Sheet title={`Find guides for ${title}`} onClose={onClose}>
    {sources.map((s) => (
      <button key={s.id} className="row" onClick={() => onPick(s.id)}>
        <SourceIcon id={s.id} />
        <span className="row-main"><span className="row-title">{s.name}</span></span><Icon name="search" />
      </button>
    ))}
  </Sheet>
);
