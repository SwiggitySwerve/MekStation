/**
 * What the battle cost each unit, and who destroyed it. The quick summary, the
 * victory screen, the campaign review and the saved report all show this, so
 * their numbers cannot differ.
 */
import { useId, useMemo } from 'react';

import { type AppIconName } from '@/components/ui/AppIcon';
import { LogSign } from '@/components/ui/Log';
import { KindSign } from '@/components/ui/LogKind';
import {
  GameEventType,
  type IDamageAppliedPayload,
  type IGameCreatedPayload,
  type IGameEvent,
  type IGameState,
  type ITrooperKilledPayload,
} from '@/types/gameplay';
import {
  type IKillCredit,
  projectHeatFromHits,
  projectKillCredits,
  projectUnitPerformances,
} from '@/utils/gameplay/combatStatistics';
import { infantryKind } from '@/utils/gameplay/infantry/identity';
import {
  openingTroopers,
  PLATOON_LOCATION,
} from '@/utils/gameplay/infantry/smallUnitLocations';
import { projectMaterialLosses } from '@/utils/gameplay/materialLoss';
import {
  type IUnitReport,
  reportUsesCurrentCounting,
} from '@/utils/gameplay/postBattleReport';

import { humanCause } from '../damageFeedback';
import { recordedUnitName } from '../recordedUnitName';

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

function LossText({
  kill,
  names,
}: {
  readonly kill: IKillCredit;
  readonly names: ReadonlyMap<string, string>;
}): React.ReactElement {
  if (kill.killerId !== undefined)
    return (
      <>
        <KindSign kind="destroyed" word="Destroyed by" />{' '}
        {names.get(kill.killerId) ?? kill.killerId}
      </>
    );
  return (
    <>
      <KindSign kind="destroyed" word="Destroyed." /> Killer unknown
      {kill.cause ? ` (${humanCause(kill.cause)})` : ''}.
    </>
  );
}

/** One number of a unit's losses: its icon, what it counts, and the colour. */
type Figure = readonly [AppIconName, string, number | undefined, string];

/**
 * Troopers each platoon and squad lost, by unit id: the strength a
 * platoon opened the battle with less what its last hit left, a squad's count of troopers killed.
 */
function trooperLosses(log: readonly IGameEvent[]): Map<string, number> {
  const lost = new Map<string, number>();
  const strength = new Map<string, number>();
  for (const event of log) {
    if (event.type === GameEventType.GameCreated) {
      for (const unit of (event.payload as IGameCreatedPayload).units) {
        if (!infantryKind(unit)) continue;
        lost.set(unit.id, 0);
        strength.set(unit.id, openingTroopers(unit) ?? 0);
      }
    } else if (event.type === GameEventType.DamageApplied) {
      const hit = event.payload as IDamageAppliedPayload;
      const start = strength.get(hit.unitId);
      if (hit.location === PLATOON_LOCATION && start !== undefined)
        lost.set(hit.unitId, start - hit.structureRemaining);
    } else if (event.type === GameEventType.TrooperKilled) {
      const { unitId } = event.payload as ITrooperKilledPayload;
      lost.set(unitId, (lost.get(unitId) ?? 0) + 1);
    }
  }
  return lost;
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
      troopers: trooperLosses(log),
      kills: new Map(
        projectKillCredits(log).map((kill) => [kill.victimId, kill]),
      ),
      countedDifferently: !reportUsesCurrentCounting({ log, units: stored }),
    };
  }, [log, units, openingState]);
  const names = new Map(
    units.map((u) => [u.unitId, recordedUnitName(u.designation)]),
  );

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
        {units.map(({ unitId }) => {
          const designation = names.get(unitId);
          const kill = view.kills.get(unitId);
          const loss = view.losses.get(unitId);
          const heat = view.heat.get(unitId);
          const troopers = view.troopers.get(unitId);
          const figures: readonly Figure[] = [
            [
              'impact',
              'Damage Taken',
              view.performances.get(unitId)?.damageReceived ?? 0,
              'text-red-400',
            ],
            ...(troopers === undefined
              ? ([
                  ['shield', 'Armor Lost', loss?.armorLost, 'text-cyan-400'],
                  [
                    'structure',
                    'Structure Lost',
                    loss?.structureLost,
                    'text-amber-400',
                  ],
                ] as const)
              : ([
                  ['pilot', 'Troopers Lost', troopers, 'text-red-400'],
                ] as const)),
            [
              'overkill',
              'Excess Damage',
              loss?.excessDamage,
              'text-violet-300',
            ],
            ...(heat
              ? ([
                  ['flame', 'Heat From Hits', heat, 'text-orange-400'],
                ] as const)
              : []),
          ];
          return (
            <li key={unitId} aria-label={designation} className="py-3">
              <p className="text-text-theme-primary text-sm font-medium">
                {designation}
              </p>
              {kill && (
                <p className="text-xs text-red-400">
                  <LossText kill={kill} names={names} />
                </p>
              )}
              <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
                {figures.map(([icon, label, value, tone]) => (
                  <div key={label}>
                    <dt className="text-text-theme-secondary text-xs">
                      <LogSign icon={icon} word={label} title={label} />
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
