/** A short explanation of the paused frame. Keep results behind the same
 * clock boundary as the board.
 */
import { GameSide } from '@/types/gameplay/GameSessionCoreTypes';

import type { IDemoSheetControls } from './DemoSheet';
import type { IDemoClock, IDemoStep } from './types';

import { DemoAttackFacts, DemoAttackPair } from './DemoAttackPair';
import { DemoSide } from './DemoCallsign';
import { DemoDamageTable } from './DemoDamageTable';
import styles from './DemoDamageTable.module.css';
import { DemoHeatTable } from './DemoHeatTable';
import {
  demoActionHeading,
  demoAttack,
  demoVolleyResult,
  isDemoUnitDestroyed,
} from './demoInspectorModel';
import { DemoSheet, DemoTool } from './DemoSheet';
import { demoSideName } from './scenario.script';
import { DemoImpact } from './types';
import { useDemoResult } from './useDemoPlayback';

/** Explain a rule once, on request. Keep weapons, rolls and damage in the
 * facts and table. An unresolved shot must not give away its outcome. */
function attackNote(step: IDemoStep, resolved: boolean): string | undefined {
  if (step.declaration || (step.melee?.attack && step.melee.attack !== 'dfa'))
    return step.description;
  const { shot } = step;
  if (!shot || !resolved) return undefined;
  if (shot.impact === DemoImpact.Engine)
    return 'CT destroyed. The blast is an illustration.';
  const { payload } = shot;
  const notes: string[] = [];
  if (payload.hit && payload.projectileCount)
    notes.push(
      `${payload.hitProjectiles}/${payload.projectileCount} missiles hit`,
    );
  if (
    step.review &&
    step.after.some(
      (unit) =>
        unit.token.unitId === payload.attackerId && isDemoUnitDestroyed(unit),
    )
  )
    notes.push('Declared return fire still counts after destruction.');
  return notes.join(' · ') || undefined;
}

function details(step: IDemoStep, resolved: boolean) {
  const { volley } = step;
  const attack = demoAttack(step);
  if (attack) {
    return {
      heading: <DemoAttackPair step={step} attack={attack} />,
      subtitle: (
        <DemoAttackFacts
          step={step}
          attack={attack}
          resolved={resolved}
          details
        />
      ),
      note: attackNote(step, resolved),
    };
  }
  if (volley && resolved)
    return {
      heading: 'Volley · ' + demoVolleyResult(volley),
      note: step.description,
    };
  const heading = demoActionHeading(step, resolved);
  if (step.heat && resolved) return { heading };
  return { heading, note: step.description };
}

/** Each side's initiative dice, allies first. */
export function initiativeDice(
  initiative: NonNullable<IDemoStep['initiative']>,
): React.ReactElement {
  return (
    <>
      <DemoSide side={GameSide.Player}>
        Allies {initiative.allied.join(' + ')}
      </DemoSide>
      <DemoSide side={GameSide.Opponent}>
        Enemy {initiative.opposing.join(' + ')}
      </DemoSide>
    </>
  );
}

export function DemoActionSheet({
  step,
  clock,
  ...controls
}: IDemoSheetControls & {
  step: IDemoStep;
  clock: IDemoClock;
}): React.ReactElement {
  const resolved = useDemoResult(clock, step);
  const { initiative } = step;
  const { heading, subtitle, note } = details(step, resolved);
  return (
    <DemoSheet
      tool={DemoTool.Details}
      heading={heading}
      subtitle={subtitle}
      {...controls}
    >
      <div
        data-demo-heat={(step.heat && resolved) || undefined}
        className={styles.content}
      >
        {initiative && (
          <div className="flex flex-wrap gap-x-3 text-sm tabular-nums">
            {initiativeDice(initiative)}
            <span>{demoSideName(initiative.firstMover)} move first</span>
          </div>
        )}
        {resolved && <DemoDamageTable step={step} />}
        {step.heat && resolved && <DemoHeatTable rows={step.heat} />}
        {note && (
          <p className="text-tactical-text-secondary text-xs leading-snug">
            {note}
          </p>
        )}
      </div>
    </DemoSheet>
  );
}
