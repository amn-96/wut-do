import type { ProviderId } from '@wutdo/core';
import { useState } from 'react';
import { Icon } from './Icon';
import { Sheet } from './Sheet';
import { SourceIcon } from './SourceIcon';

export function Thumb({ src, icon, fit }: { src?: string; icon: string; fit?: 'contain' }) {
  const [failed, setFailed] = useState(false);
  return <span className={`thumb${fit ? ` ${fit}` : ''}`}>{src && !failed ? <img src={src} alt="" loading="lazy" draggable={false} onError={() => setFailed(true)} /> : <Icon name={icon} />}</span>;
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
