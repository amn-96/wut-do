import { Empty } from './ui';

/** Placeholder until RetroAchievements is wired in (docs/ROADMAP.md). */
export function Achievements() {
  return (
    <main className="screen">
      <h1>Achievements</h1>
      <Empty icon="emoji_events" title="Not wired up yet">RetroAchievements progress for the game you are reading will show here.</Empty>
      <div className="field disabled"><input disabled placeholder="RA game id" aria-label="RA game id" /><button className="tonal" disabled>Load</button></div>
    </main>
  );
}
