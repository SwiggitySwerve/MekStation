/** A standalone viewer. No gameplay store, campaign or replay adapter.
 */
import dynamic from 'next/dynamic';
import Link from 'next/link';
import React, { useState } from 'react';

import type { IDemoWeaponSpec } from '@/components/gameplay/battleDemo/scenario.cast';

import { useBattleViewport } from '@/components/common/BattleViewport';
import {
  DEMO_TEAM_SIZES,
  type DemoTeamSize,
} from '@/components/gameplay/battleDemo/types';
import {
  BattleNotifications,
  battleWindowClass,
} from '@/components/gameplay/compactBattle/BattleWindow';
import { AppIcon } from '@/components/ui/AppIcon';
import { LoadingState } from '@/components/ui/LoadingState';

import styles from './GuidedBattleViewer.module.css';

// Project the terrain in one runtime. Trigonometry can produce slightly
// different SVG vertices on Node and in the browser. Start the clock only
// once the interactive viewer is available.
const BattleViewer = dynamic(() => import('./GuidedBattleViewer'), {
  ssr: false,
  loading: () => (
    <div className="grid min-h-0 flex-1 place-items-center">
      <LoadingState message="Preparing the battlefield…" />
    </div>
  ),
});

export function GuidedBattlePage({
  catalog,
}: {
  readonly catalog: readonly IDemoWeaponSpec[];
}): React.ReactElement {
  useBattleViewport();
  const [teamSize, setTeamSize] = useState<DemoTeamSize>(1);
  // Keep the team picker mounted and focused when a new lesson starts.
  const [status, setStatus] = useState<HTMLDivElement | null>(null);
  return (
    <div
      className={`${styles.page} text-tactical-text`}
      data-testid="guided-battle"
    >
      <header
        data-map-fit-inset
        className={`${battleWindowClass} border-tactical-border @container flex shrink-0 items-center justify-between gap-[4px] border-b px-1 sm:px-2`}
      >
        <div className="flex shrink-0 items-center gap-[8px] sm:gap-3">
          <Link
            href="/gameplay"
            aria-label="Back to gameplay"
            title="Back to gameplay"
            className="text-tactical-text-secondary hover:text-tactical-primary focus-visible:ring-tactical-primary rounded-control grid size-[44px] shrink-0 place-items-center focus-visible:ring-2"
          >
            <AppIcon name="chevron-left" />
          </Link>
          <div className="sr-only min-[600px]:not-sr-only sm:flex sm:items-baseline sm:gap-3">
            <p className="text-tactical-primary sr-only text-xs font-semibold lg:not-sr-only">
              Scripted battle
            </p>
            <h1 className="text-tactical-text-strong text-card leading-tight font-semibold tracking-tight">
              Switchback Pass
            </h1>
          </div>
        </div>
        <div ref={setStatus} className={styles.status} />
        <BattleNotifications viewer="header" />
        <select
          aria-label="Team size"
          title="Changing team size restarts the demo"
          value={teamSize}
          className="text-tactical-text-secondary rounded-control h-[44px] w-[76px] shrink-0 border-0! bg-transparent bg-size-[20px] bg-position-[right_4px_center] py-0! pr-[24px]! pl-[4px]! text-sm leading-tight font-semibold"
          onChange={(event) => {
            const size = DEMO_TEAM_SIZES.find(
              (value) => String(value) === event.currentTarget.value,
            );
            if (size) setTeamSize(size);
          }}
        >
          {DEMO_TEAM_SIZES.map((size) => (
            <option key={size} value={size}>
              {size} vs {size}
            </option>
          ))}
        </select>
      </header>
      <BattleViewer
        key={teamSize}
        teamSize={teamSize}
        catalog={catalog}
        status={status}
      />
    </div>
  );
}
