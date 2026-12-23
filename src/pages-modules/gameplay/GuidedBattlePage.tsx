/** A standalone viewer. No gameplay store, campaign or replay adapter.
 * @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md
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
import { AppIcon } from '@/components/ui/AppIcon';

import styles from './GuidedBattleViewer.module.css';

// Project the terrain in one runtime. Trigonometry can produce slightly
// different SVG vertices on Node and in the browser. Start the clock only
// once the interactive viewer is available.
const BattleViewer = dynamic(() => import('./GuidedBattleViewer'), {
  ssr: false,
  loading: () => (
    <div
      role="status"
      className="text-tactical-text-secondary bg-tactical-surface grid min-h-0 flex-1 place-items-center"
    >
      Preparing the battlefield…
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
  return (
    <div
      className={`${styles.page} text-tactical-text`}
      data-testid="guided-battle"
    >
      <header className="bg-tactical-surface border-tactical-border @container flex shrink-0 items-center justify-between gap-[4px] border-b px-[4px] sm:px-2">
        <div className="flex min-w-0 items-center gap-[8px] sm:gap-3">
          <Link
            href="/gameplay"
            aria-label="Back to gameplay"
            title="Back to gameplay"
            className="text-tactical-text-secondary hover:bg-tactical-surface-raised focus-visible:ring-tactical-primary grid size-[44px] shrink-0 place-items-center rounded-lg focus-visible:ring-2 lg:pointer-fine:size-8"
          >
            <AppIcon name="chevron-left" />
          </Link>
          <div className="sm:flex sm:items-baseline sm:gap-3">
            <p className="text-tactical-primary sr-only text-[0.6875rem] font-semibold tracking-[0.17em] uppercase lg:not-sr-only">
              Scripted battle
            </p>
            <h1 className="text-tactical-text-strong text-[length:min(1.125rem,5.3cqi)] leading-tight font-semibold tracking-tight">
              Switchback Pass
            </h1>
          </div>
        </div>
        <select
          aria-label="Team size"
          title="Changing team size restarts the demo"
          value={teamSize}
          className="bg-tactical-surface text-tactical-text-secondary h-[44px] w-[calc(3.75em+32px)] shrink-0 rounded-lg border-0! bg-size-[22px] bg-position-[right_4px_center] py-0! pr-[28px]! pl-[4px]! text-[length:min(.875rem,4.6cqi)]! leading-tight font-semibold lg:hidden"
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
        <div
          role="group"
          aria-label="Team size"
          className="bg-tactical-surface hidden min-w-0 lg:flex"
        >
          {DEMO_TEAM_SIZES.map((size) => (
            <button
              key={size}
              type="button"
              aria-pressed={teamSize === size}
              onClick={() => setTeamSize(size)}
              className="text-tactical-text-secondary hover:bg-tactical-surface-hover focus-visible:ring-tactical-primary aria-pressed:bg-tactical-primary/15 aria-pressed:text-tactical-primary inline-flex min-h-8 flex-1 items-center justify-center gap-1.5 rounded-md px-4 py-0! text-sm font-semibold whitespace-nowrap tabular-nums focus-visible:ring-2 focus-visible:outline-none pointer-coarse:min-h-11"
            >
              {size} <span className="font-normal">vs</span> {size}
            </button>
          ))}
        </div>
      </header>
      <BattleViewer key={teamSize} teamSize={teamSize} catalog={catalog} />
    </div>
  );
}
