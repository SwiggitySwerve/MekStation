/**
 * What the battle cost each unit, and who destroyed it. The quick summary, the
 * victory screen, the campaign review and the saved report all show this, so
 * their numbers cannot differ.
 */
import { useId, useMemo } from 'react';

import type { IGameEvent, IGameState } from '@/types/gameplay';

import {
  type IKillCredit,
  projectHeatFromHits,
  projectKillCredits,
  projectUnitPerformances,
} from '@/utils/gameplay/combatStatistics';
import { projectMaterialLosses } from '@/utils/gameplay/materialLoss';
import {
  type IUnitReport,
  reportUsesCurrentCounting,
} from '@/utils/gameplay/postBattleReport';

import { humanCause } from '../damageFeedback';

interface IBattleLossesProps {
  /** Units as the screen names them. Counts are checked only when stored. */
  readonly report: {
    readonly log: readonly IGameEvent[];
    readonly units: readonly (Pick<IUnitReport, 'unitId' | 'designation'> &
      Partial<IUnitReport>)[];
  };
  /** The checked opening of a player's copy, whose log has no seed. */
  readonly openingState?: IGameState;
  readonly heading?: 'h2' | 'h3';
  readonly className?: string;
}

const hasStoredCounts = (
  unit: IBattleLossesProps['report']['units'][number],
): unit is IUnitReport =>
  unit.damageDealt !== undefined &&
  unit.damageReceived !== undefined &&
  unit.kills !== undefined;

function lossText(
  kill: IKillCredit,
  names: ReadonlyMap<string, string>,
): string {
  if (kill.killerId !== undefined)
    return `Destroyed by ${names.get(kill.killerId) ?? kill.killerId}`;
  return kill.cause
    ? `Destroyed. Killer unknown (${humanCause(kill.cause)}).`
    : 'Destroyed. Killer unknown.';
}

export function BattleLosses({
  report,
  openingState,
  heading: Heading = 'h2',
  className = '',
}: IBattleLossesProps): React.ReactElement {
  const headingId = useId();
  const { log, units } = report;
  const view = useMemo(() => {
    const stored = units.filter(hasStoredCounts);
    return {
      performances: projectUnitPerformances(log),
      losses: projectMaterialLosses(log, openingState),
      heat: projectHeatFromHits(log),
      kills: new Map(
        projectKillCredits(log).map((kill) => [kill.victimId, kill]),
      ),
      countedDifferently: !reportUsesCurrentCounting({ log, units: stored }),
    };
  }, [log, units, openingState]);
  const names = new Map(units.map((u) => [u.unitId, u.designation]));

  return (
    <section
      aria-labelledby={headingId}
      className={`border-border-theme-subtle bg-surface-base rounded-lg border p-4 ${className}`}
      data-testid="battle-losses"
    >
      <Heading id={headingId} className="text-text-theme-primary font-semibold">
        Damage and Losses
      </Heading>
      <p className="text-text-theme-secondary mt-1 text-xs">
        Damage Taken counts each hit once. Excess Damage had nothing left to
        destroy or was stopped by special armor. A limb torn off with a side
        torso counts as lost without more damage taken.
      </p>
      {view.countedDifferently && (
        <p role="note" className="mt-2 text-xs text-amber-300">
          This battle was saved with an earlier way of counting. Its saved
          totals are unchanged and can differ from the figures here.
        </p>
      )}
      <ul className="divide-border-theme-subtle mt-2 divide-y">
        {units.map(({ unitId, designation }) => {
          const kill = view.kills.get(unitId);
          const loss = view.losses.get(unitId);
          const heat = view.heat.get(unitId);
          const figures = [
            [
              'Damage Taken',
              view.performances.get(unitId)?.damageReceived ?? 0,
              'text-red-400',
            ],
            ['Armor Lost', loss?.armorLost, 'text-cyan-400'],
            ['Structure Lost', loss?.structureLost, 'text-amber-400'],
            ['Excess Damage', loss?.excessDamage, 'text-violet-300'],
            ...(heat
              ? [['Heat From Hits', heat, 'text-orange-400'] as const]
              : []),
          ] as const;
          return (
            <li key={unitId} aria-label={designation} className="py-3">
              <p className="text-text-theme-primary text-sm font-medium">
                {designation}
              </p>
              {kill && (
                <p className="text-xs text-red-400">{lossText(kill, names)}</p>
              )}
              <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
                {figures.map(([label, value, tone]) => (
                  <div key={label}>
                    <dt className="text-text-theme-secondary text-xs">
                      {label}
                    </dt>
                    <dd
                      className={
                        value === undefined
                          ? 'text-text-theme-muted text-sm'
                          : `${tone} font-mono text-lg font-semibold`
                      }
                    >
                      {value ?? 'Not Recorded'}
                    </dd>
                  </div>
                ))}
              </dl>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
