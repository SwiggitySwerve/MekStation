/**
 * Floating controls for an active room. The board owns the viewport and
 * measures the visible controls when framing the deployment.
 */
import React, { useEffect, useId, useRef, useState } from 'react';

import type { ITacticalLifecyclePosture } from '@/lib/multiplayer/tacticalLifecycleState';

import { isAnyDialogOpen } from '@/components/gameplay/help/tacticalShortcuts';
import { AppIcon } from '@/components/ui/AppIcon';

import styles from './NetworkedGameSurface.module.css';
import {
  quietBattleStatus,
  TacticalLifecycleStateBanner,
} from './TacticalLifecycleStateBanner';

interface INetworkedBattleHudProps {
  readonly phase: React.ReactNode;
  readonly paused: boolean;
  readonly guidance?: string;
  readonly history: React.ReactNode;
  readonly lifecycle: ITacticalLifecyclePosture;
  readonly onReconnect?: (() => void) | null;
  readonly error: React.ReactNode;
  readonly details: React.ReactNode;
  readonly header: React.ReactNode;
  readonly review: React.ReactNode;
  readonly forecast: React.ReactNode;
  readonly orders: (menuHost: HTMLElement | null) => React.ReactNode;
}

export function NetworkedBattleHud({
  phase,
  paused,
  guidance,
  history,
  lifecycle,
  onReconnect,
  error,
  details,
  header,
  review,
  forecast,
  orders,
}: INetworkedBattleHudProps): React.ReactElement {
  const [open, setOpen] = useState(false);
  if (paused && open) setOpen(false);
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLElement>(null);
  const menuId = useId();
  const wasPaused = useRef(paused);
  useEffect(() => {
    // A pause removes the history trigger and closes the menu. On resume
    // restore a stable control unless the player moved focus elsewhere.
    if (
      wasPaused.current &&
      !paused &&
      document.activeElement === document.body
    )
      opener.current?.focus({ preventScroll: true });
    wasPaused.current = paused;
  }, [paused]);
  const quiet = quietBattleStatus(lifecycle);
  useEffect(() => {
    if (!open) return;
    closeButton.current?.focus({ preventScroll: true });
    const outside = (event: Event) => {
      if (isAnyDialogOpen() || !(event.target instanceof Node)) return;
      if (
        !menu.current?.contains(event.target) &&
        !opener.current?.contains(event.target)
      )
        setOpen(false);
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('focusin', outside, true);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('focusin', outside, true);
    };
  }, [open]);
  const dismiss = () => {
    setOpen(false);
    opener.current?.focus({ preventScroll: true });
  };
  return (
    <>
      <div className={styles.corner} data-map-fit-inset>
        <button
          type="button"
          ref={opener}
          className={styles.menuButton}
          aria-label="Battle menu"
          title="Battle menu"
          data-testid="networked-menu"
          aria-expanded={open}
          aria-controls={menuId}
          onClick={() => setOpen((value) => !value)}
        >
          <AppIcon name="menu" className="size-5" />
        </button>
        <div className={styles.phase} title={guidance}>
          {phase}
        </div>
        {/* A native modal would otherwise remain above the pause notice. */}
        {!paused && history}
      </div>
      <div className={styles.notices}>
        <div className={quiet ? 'sr-only' : styles.notice}>
          <TacticalLifecycleStateBanner
            posture={lifecycle}
            onReconnect={onReconnect}
          />
        </div>
        {error && <div className={styles.notice}>{error}</div>}
      </div>
      <div
        className={styles.dock}
        data-testid="networked-action-dock"
        data-map-fit-inset="group"
      >
        <div className={styles.readout}>
          {review}
          {forecast}
        </div>
        <div className={styles.orders}>{orders(host)}</div>
      </div>
      <aside
        ref={menu}
        hidden={!open}
        id={menuId}
        data-testid="networked-surface-side"
        aria-label="Match Details"
        className={styles.menu}
        onKeyDown={(event) => {
          if (
            event.key !== 'Escape' ||
            event.defaultPrevented ||
            isAnyDialogOpen()
          )
            return;
          event.stopPropagation();
          dismiss();
        }}
      >
        <div className={styles.menuTitle}>
          <h2>Battle menu</h2>
          <button
            ref={closeButton}
            type="button"
            className={styles.menuButton}
            aria-label="Close battle menu"
            onClick={dismiss}
          >
            <AppIcon name="close" className="size-5" />
          </button>
        </div>
        {header}
        {guidance && (
          <p className="text-text-theme-secondary text-sm">{guidance}</p>
        )}
        {quiet && (
          <p className="text-text-theme-secondary text-xs">
            {lifecycle.message}
          </p>
        )}
        <div ref={setHost} className={styles.exits} />
        {details}
      </aside>
    </>
  );
}
