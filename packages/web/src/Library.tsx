import { type GuideRef, type LibraryEntry, type ContentService } from '@guide-shelf/core';
import { useCallback, useEffect, useState } from 'react';

const fmt = (n: number) => (n > 1_048_576 ? `${(n / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** Offline guide list: everything fetched so far, grouped by game, with per-guide and bulk delete. */
export function Library({ service, onOpen }: { service: ContentService; onOpen: (ref: GuideRef) => void }) {
  const [items, setItems] = useState<LibraryEntry[] | null>(null);
  const reload = useCallback(() => { service.library().then(setItems); }, [service]);
  useEffect(reload, [reload]);

  if (!items) return <p>Loading…</p>;
  if (items.length === 0) return <p>No saved guides yet. Open a guide and it is saved here for offline reading.</p>;

  const groups = new Map<string, LibraryEntry[]>();
  for (const e of items) {
    const k = `${e.ref.gameTitle ?? e.ref.gameId} · ${e.ref.provider}`;
    groups.set(k, [...(groups.get(k) ?? []), e]);
  }
  const total = items.reduce((n, e) => n + e.bytes, 0);

  return (
    <div>
      <p>{items.length} guides, {fmt(total)} <button onClick={async () => { if (confirm('Delete all saved guides?')) { await service.clearLibrary(); reload(); } }}>Delete all</button></p>
      {[...groups].map(([name, entries]) => (
        <section key={name}>
          <h4>{name}</h4>
          <ul>
            {entries.map((e) => (
              <li key={e.key}>
                <a href="#" onClick={(ev) => { ev.preventDefault(); onOpen(e.ref); }}>{e.ref.title}</a>{' '}
                <small>{[e.ref.platform, e.ref.author, fmt(e.bytes), new Date(e.savedAt).toLocaleDateString()].filter(Boolean).join(' · ')}</small>{' '}
                <button onClick={async () => { await service.removeSaved(e.key); reload(); }}>delete</button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
