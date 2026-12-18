import type { ProviderId, RommRom } from '@wutdo/core';
import { useState } from 'react';
import { Icon } from './Icon';
import { Sheet } from './Sheet';

export function Thumb({ src, icon, fit }: { src?: string; icon: string; fit?: 'contain' }) {
  const [failed, setFailed] = useState(false);
  return <span className={`thumb${fit ? ` ${fit}` : ''}`}>{src && !failed ? <img src={src} alt="" loading="lazy" draggable={false} onError={() => setFailed(true)} /> : <Icon name={icon} />}</span>;
}

/** A library game was picked: choose the guide site to search it on. */
export const SourceSheet = ({ rom, sources, onPick, onClose }: { rom: RommRom; sources: Array<{ id: ProviderId; name: string }>; onPick: (pid: ProviderId) => void; onClose: () => void }) => (
  <Sheet title={`Find guides for ${rom.name}`} onClose={onClose}>
    {sources.map((s) => (
      <button key={s.id} className="row" onClick={() => onPick(s.id)}>
        <span className="row-main"><span className="row-title">{s.name}</span></span><Icon name="search" />
      </button>
    ))}
  </Sheet>
);
