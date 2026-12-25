import { type ContentService, type GuideRef, type LibraryGame, RA_CONSOLES, type RaGame, type RaGameProgress, type RetroAchievementsClient, matchRaGame, type SavedGuide, guideKey, raConsoles, raNames } from '@wutdo/core';
import { useEffect, useState } from 'react';
import { onBack } from './back';
import { Icon } from './Icon';
import { Thumb } from './RommParts';
import { Empty, Notice, Select, TopBar, progressLabel, useDownloads, useGuard } from './ui';

const TYPES = { progression: 'Progression', win_condition: 'Win condition', missable: 'Missable' };
const SHOWN = 50;

/** RA dates are UTC without a zone. */
const day = (t: string) => new Date(`${t.replace(' ', 'T')}Z`).toLocaleDateString();

/**
 * A game's achievements and the user's progress on them. The RA game is matched by name on the console(s) of the game's platform;
 * when that is not certain the user picks it. The last progress loaded is saved with the game and shown while offline.
 */
export function Achievements({ game, service, client, onOpen, onChanged, onClose }: { game: LibraryGame; service: ContentService; client: RetroAchievementsClient; onOpen: (guide: SavedGuide) => void; onChanged: () => void; onClose: () => void }) {
  const [progress, setProgress] = useState(game.achievements);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const { err, guard, retry } = useGuard();
  const run = (fn: () => Promise<void>) => { setBusy(true); return guard(fn).finally(() => setBusy(false)); };
  useEffect(() => onBack(onClose), []);

  const load = async (gameId: number) => {
    const loaded = await client.gameProgress(gameId);
    setProgress(loaded);
    setPicking(false);
    await service.setAchievements(game.key, loaded);
    onChanged();
  };
  useEffect(() => {
    void run(async () => {
      // a game found through the RetroAchievements source already carries its RA id
      const known = game.achievements?.gameId ?? game.sources.find((s) => s.provider === 'retroachievements')?.gameId;
      if (known) return load(Number(known));
      const lists = await Promise.all(raConsoles(game.platform).map((c) => client.gamesForConsole(c.id)));
      const match = matchRaGame(lists.flat(), game.title);
      if (match) await load(match.id);
      else setPicking(true);
    });
  }, []);

  const points = (earned: boolean) => progress!.achievements.reduce((n, a) => n + (!earned || a.earned ? a.points : 0), 0);

  return (
    <div className="page">
      <TopBar title={game.title} onBack={onClose}>
        {progress && !picking && <button className="icon-btn" onClick={() => setPicking(true)} aria-label="Change game" title="Change game"><Icon name="swap_horiz" /></button>}
      </TopBar>
      <main className="screen romm-list">
        <Notice err={err} onRetry={retry} />
        {picking ? (
          <GamePicker client={client} game={game} onPick={(id) => void run(() => load(id))} />
        ) : progress ? (
          <>
            <SetGuide key={progress.gameId} raId={progress.gameId} game={game} service={service} onOpen={onOpen} />
            <Progress progress={progress} earnedPoints={points(true)} totalPoints={points(false)} />
          </>
        ) : null}
        {busy && !progress && !picking && <div className="skeleton" aria-busy="true">{[0, 1, 2, 3].map((i) => <div key={i} />)}</div>}
      </main>
    </div>
  );
}

/** The official guide for the set, when the RA wiki has one: downloads it into this game, then opens it. */
function SetGuide({ raId, game, service, onOpen }: { raId: number; game: LibraryGame; service: ContentService; onOpen: (guide: SavedGuide) => void }) {
  const [guides, setGuides] = useState<GuideRef[]>([]);
  const downloads = useDownloads(service);
  // the achievements stand on their own, so a wiki that cannot be read just leaves the guide rows out
  useEffect(() => { service.listGuides({ provider: 'retroachievements', id: String(raId), title: game.title, url: '' }).then(setGuides, () => {}); }, []);
  return guides.map((guide) => {
    const key = guideKey(guide);
    const saved = game.guides.find((g) => g.key === key);
    const current = downloads.current && guideKey(downloads.current.ref) === key ? progressLabel(downloads.current) : undefined;
    const failure = downloads.failed.find((f) => guideKey(f.ref) === key);
    const status = current ?? (downloads.queued.some((r) => guideKey(r) === key) ? 'queued' : failure ? `failed: ${failure.error} (tap to retry)` : saved ? 'Saved' : 'Tap to download');
    return (
      <button key={key} className="row pick" onClick={() => (saved ? onOpen(saved) : void service.enqueue({ ...guide, libraryKey: game.key }))}>
        <Icon name="menu_book" />
        <span className="row-main"><span className="row-title">{guide.title}</span><span className="row-meta">{status}</span></span>
      </button>
    );
  });
}

function Progress({ progress, earnedPoints, totalPoints }: { progress: RaGameProgress; earnedPoints: number; totalPoints: number }) {
  const { achievements, numAwarded, numAchievements, consoleName, title } = progress;
  return (
    <>
      <div className="ra-summary">
        <Thumb src={progress.imageIcon} icon="trophy" />
        <span className="row-main">
          <span className="row-title">{title}</span>
          <span className="row-meta">{consoleName} · {numAwarded} of {numAchievements} unlocked · {earnedPoints} of {totalPoints} points</span>
        </span>
      </div>
      <div className="meter" role="progressbar" aria-valuenow={numAwarded} aria-valuemax={numAchievements}><div style={{ width: `${numAchievements ? (numAwarded / numAchievements) * 100 : 0}%` }} /></div>
      {achievements.length === 0 && <Empty icon="trophy" title="No achievements">RetroAchievements has no set for this game yet.</Empty>}
      {achievements.map((a) => (
        <div key={a.id} className={`row ra-row${a.earned ? ' current' : ''}`}>
          <Thumb src={a.badgeUrl} icon="trophy" />
          <span className="row-main">
            <span className="row-title">{a.title}</span>
            <span className="row-desc">{a.description}</span>
            <span className="row-meta">{[`${a.points} points`, a.type && TYPES[a.type], a.earnedAt && `unlocked ${day(a.earnedAt)}`].filter(Boolean).join(' · ')}</span>
          </span>
          {a.earned && <Icon name="check_circle" />}
        </div>
      ))}
    </>
  );
}

function GamePicker({ client, game, onPick }: { client: RetroAchievementsClient; game: LibraryGame; onPick: (id: number) => void }) {
  const [consoleId, setConsoleId] = useState(String(raConsoles(game.platform)[0]?.id ?? RA_CONSOLES[0]!.id));
  const [query, setQuery] = useState(game.title);
  const [games, setGames] = useState<RaGame[] | null>(null);
  const { err, guard, retry } = useGuard();
  useEffect(() => {
    setGames(null);
    void guard(async () => setGames(await client.gamesForConsole(Number(consoleId))));
  }, [consoleId]);
  const want = raNames(query)[0]!;
  const found = games?.filter((g) => raNames(g.title).some((name) => name.includes(want))).slice(0, SHOWN);

  return (
    <>
      <p className="note">Which game is this on RetroAchievements?</p>
      <div className="search-bar">
        <Select label="Console" value={consoleId} onChange={setConsoleId} options={RA_CONSOLES.map((c) => ({ id: String(c.id), label: c.name }))} />
        <div className="field">
          <Icon name="search" />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Game title" aria-label="Game title" />
        </div>
      </div>
      <Notice err={err} onRetry={retry} />
      {!found && !err && <div className="skeleton" aria-busy="true">{[0, 1, 2].map((i) => <div key={i} />)}</div>}
      {found?.length === 0 && <Empty icon="search" title="No games match">Try a shorter title or another console.</Empty>}
      {found?.map((g) => <button key={g.id} className="row" onClick={() => onPick(g.id)}><span className="row-main"><span className="row-title">{g.title}</span></span></button>)}
    </>
  );
}
