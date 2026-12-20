import { App as AppPlugin } from '@capacitor/app';
import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';
import { canDrawOverlays, fold, hasOtherDisplay, overlaySupported, parkPanel, requestOverlayPermission, swapAppDisplay, swapPanelDisplay, unfold, usePanelOpen } from './overlay';
import { Sheet } from './Sheet';

const HOLD_MS = 500;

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

  if (!overlaySupported || panelOpen) return null;
  const press = () => {
    held.current = false;
    timer.current = window.setTimeout(async () => {
      held.current = true;
      if (await hasOtherDisplay()) void swapAppDisplay();
    }, HOLD_MS);
  };
  const release = () => clearTimeout(timer.current);
  const tap = async () => {
    if (held.current) return;
    if ((await fold()) === 'PERMISSION_MISSING') setAsking(true);
  };
  return (
    <>
      <button className="icon-btn" onPointerDown={press} onPointerUp={release} onPointerLeave={release} onPointerCancel={release} onContextMenu={(e) => e.preventDefault()} onClick={tap} aria-label="Fold to overlay"><Icon name="picture_in_picture_alt" /></button>
      {asking && (
        <Sheet popup title="Allow overlay?" onClose={() => setAsking(false)}>
          <p className="note">Needed to float over games.</p>
          <div className="menu-actions">
            <button className="tonal" onClick={() => setAsking(false)}>Cancel</button>
            <button className="tonal on" onClick={requestOverlayPermission}>Open settings</button>
          </div>
        </Sheet>
      )}
    </>
  );
}

/** Shown while the app is the overlay panel: back to the app, to the other screen, or down to the handle. */
export function PanelBar() {
  const panelOpen = usePanelOpen();
  const [other, setOther] = useState(false);
  useEffect(() => {
    document.body.classList.toggle('panel-mode', panelOpen);
    if (panelOpen) void hasOtherDisplay().then(setOther);
  }, [panelOpen]);
  if (!panelOpen) return null;
  return (
    <div className="panel-bar">
      <button className="tonal" onClick={unfold}><Icon name="open_in_full" />App</button>
      {other && <button className="tonal" onClick={swapPanelDisplay}><Icon name="swap_horiz" />Swap</button>}
      <button className="tonal" onClick={parkPanel}><Icon name="minimize" />Fold</button>
    </div>
  );
}
