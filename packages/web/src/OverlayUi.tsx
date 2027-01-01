import { App as AppPlugin } from '@capacitor/app';
import type { ContentService } from '@wutdo/core';
import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';
import { canDrawOverlays, fold, hasOtherDisplay, overlaySupported, parkPanel, requestOverlayPermission, setOverlayLook, swapAppDisplay, swapPanelDisplay, unfold, usePanelOpen } from './overlay';
import { Sheet } from './Sheet';
import { MenuButton } from './ui';

const HOLD_MS = 500;

/** Keeps the folded handle showing the cover of the guide that is open (`guide` is its key), and matching the theme in `settings`. */
export function useOverlayLook(service: ContentService, guide: string | undefined, settings: unknown) {
  useEffect(() => {
    let stale = false;
    void service.libraryGames().then((games) => {
      if (!stale) setOverlayLook(games.find((game) => game.guides.some((saved) => saved.key === guide))?.art?.image);
    });
    return () => { stale = true; };
  }, [service, guide, settings]);
}

/** Tap folds the app to a handle over whatever is running; hold moves the app to the other screen. Hidden off-device and while the panel shows (the panel bar folds). */
export function FoldButton() {
  const [asking, setAsking] = useState(false);
  const panelOpen = usePanelOpen();
  const timer = useRef(0);
  const held = useRef(false);

  // Back from the settings screen: a grant closes the prompt, and the notification permission (for the service's notice) is asked for next.
  useEffect(() => {
    if (!asking) return;
    const resumed = AppPlugin.addListener('resume', async () => {
      if (!(await canDrawOverlays())) return;
      setAsking(false);
      void requestOverlayPermission();
    });
    return () => { resumed.then((handle) => handle.remove()); };
  }, [asking]);

  if (!overlaySupported) return null;
  if (panelOpen) return <PanelMenu />;
  const press = () => {
    held.current = false;
    timer.current = window.setTimeout(() => { held.current = true; }, HOLD_MS);
  };
  // The swap waits for the release: moving displays mid-press leaves the button stuck in its pressed look.
  const release = async (e: React.PointerEvent<HTMLButtonElement>) => {
    clearTimeout(timer.current);
    if (!held.current || e.type !== 'pointerup') return;
    e.currentTarget.blur();
    if (await hasOtherDisplay()) void swapAppDisplay();
  };
  const tap = async () => {
    if (held.current) return;
    if ((await fold()) === 'PERMISSION_MISSING') setAsking(true);
  };
  return (
    <>
      <button className="icon-btn" onPointerDown={press} onPointerUp={release} onPointerLeave={release} onPointerCancel={release} onContextMenu={(e) => e.preventDefault()} onClick={tap} aria-label="Fold to overlay"><Icon name="picture_in_picture_alt" /></button>
      {asking && (
        <Sheet popup title="Allow overlay?" onClose={() => setAsking(false)}>
          {(close) => <>
            <p className="note">Needed to float over games.</p>
            <div className="menu-actions">
              <button className="tonal" onClick={() => close()}>Cancel</button>
              <button className="tonal on" onClick={requestOverlayPermission}>Open settings</button>
            </div>
          </>}
        </Sheet>
      )}
    </>
  );
}

/** Shown only while the app is the overlay panel (in the reader bar and on Home): a small menu to return to the app, swap screens, or fold to the handle. */
export function PanelMenu() {
  const panelOpen = usePanelOpen();
  const [other, setOther] = useState(false);
  useEffect(() => { if (panelOpen) void hasOtherDisplay().then(setOther); }, [panelOpen]);
  if (!panelOpen) return null;
  return (
    <MenuButton icon="more_vert" label="Overlay options" actions={[
      { icon: 'open_in_full', label: 'Full app', onPick: () => void unfold() },
      ...(other ? [{ icon: 'swap_horiz', label: 'Swap screen', onPick: () => void swapPanelDisplay() }] : []),
      { icon: 'minimize', label: 'Hide', onPick: () => void parkPanel() },
    ]} />
  );
}
