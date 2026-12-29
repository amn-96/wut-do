import type { ContentService, SearchStore } from '@wutdo/core';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { TileArt } from './Home';
import { Icon } from './Icon';
import { useLocalUrls } from './position';
import { Card, Empty, fmt } from './ui';

/** Every guide's search data, one card per store, each dropped on its own. Saved answers stay. */
export function SearchStores({ service }: { service: ContentService }) {
  const [stores, setStores] = useState<SearchStore[]>();
  const reload = useCallback(() => { void service.searchStores().then(setStores); }, [service]);
  useEffect(reload, [reload]);
  const arts = useMemo(() => Object.fromEntries((stores ?? []).flatMap(({ game }) => (game.art?.image ? [[game.key, game.art.image]] : []))), [stores]);
  const artUrls = useLocalUrls(arts);
  return (
    <Card title="Advanced Management">
      {stores?.length === 0 && <Empty icon="database" title="No search data">Search or embed in a guide makes it.</Empty>}
      <div className="grid">
        {stores?.map(({ game, guide, onDevice, bytes, remove }) => (
          <div key={`${onDevice} ${guide.key}`} className={`tile${artUrls(game.key) ? '' : ' blank'}`}>
            <div className="tile-main">
              <TileArt url={artUrls(game.key)} name={game.title} />
              <span className="meta">
                <b>{game.title}</b>
                <small>{guide.ref.title}</small>
                <small className="store-where"><Icon name={onDevice ? 'smartphone' : 'dns'} />{onDevice ? 'Device' : 'Server'} · {fmt(bytes)}</small>
              </span>
            </div>
            <button className="more" onClick={() => void remove().then(reload)} aria-label={`Delete search data of ${guide.ref.title}, ${onDevice ? 'on device' : 'server'}`}><Icon name="wutdo_ai_delete" /></button>
          </div>
        ))}
      </div>
    </Card>
  );
}
