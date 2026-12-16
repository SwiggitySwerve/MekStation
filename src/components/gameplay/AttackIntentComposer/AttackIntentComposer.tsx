/**
 * AttackIntentComposer (change `attack-phase-intent-composer`, phase 2,
 * tactical-attack-intent capability, tasks 2.1–2.4).
 *
 * The SOLE weapon-attack declaration surface on the tactical HUD while
 * active (Single Attack Authority, D9). Hosted inside the
 * `TacticalActionDock` (PRIMARY-ACTION zone) exactly like the movement
 * composer, it composes:
 *
 *  - a WeaponPalette (per-weapon toggle vs the focused working target,
 *    block-at-source with reasons, forecast columns, inline secondary
 *    penalty per D5/D6, Direct/Indirect mode selector),
 *  - a TwistControl (torso twist as intent, D7 — arc gating recomputes
 *    live through the twist-aware derive layer),
 *  - a HeatEffectLedger (live totals + ALWAYS-VISIBLE threshold chips,
 *    D10 — legal-but-hot volleys are never blocked),
 *  - a VolleyResolver (per-target summary, explicit Fire with
 *    disabled-with-hint, explicit Hold Fire).
 *
 * It reads the `attackIntent` store slice; composition has a zero-commit
 * guarantee — nothing declares until Fire calls `commitComposedVolley`
 * (composed twist → volley groups → single lock) or Hold Fire calls
 * `holdFire`. All rules values arrive through the pure view-model
 * builders in `AttackIntentComposer.model.ts`.
 *
 * @spec openspec/changes/attack-phase-intent-composer/specs/tactical-attack-intent/spec.md
 */

import React, { useCallback, useMemo } from 'react';

import { useGameplaySelector } from '@/stores/useGameplayStore';
import { Facing } from '@/types/gameplay';

import type { IAttackComposerContext } from './composer.types';

import {
  projectComposerAssignments,
  projectFocusedTargetPreview,
} from './AttackIntentComposer.forecast';
import {
  anyLegalAssignment,
  buildLedgerModel,
  buildFocusedTargetReadout,
  buildResolverGroupLines,
  buildTwistOptions,
  buildWeaponPaletteRows,
  type IFocusedTargetReadout,
} from './AttackIntentComposer.model';
import { SECTION_LABEL } from './composer.theme';
import { HeatEffectLedger } from './HeatEffectLedger';
import { TwistControl } from './TwistControl';
import { VolleyResolver } from './VolleyResolver';
import { WeaponPalette } from './WeaponPalette';

export interface AttackIntentComposerProps {
  readonly context: IAttackComposerContext;
}

export function AttackIntentComposer({
  context,
}: AttackIntentComposerProps): React.ReactElement | null {
  const attackIntent = useGameplaySelector((state) => state.attackIntent);
  const toggleWeaponAssignment = useGameplaySelector(
    (state) => state.toggleWeaponAssignment,
  );
  const setAssignmentMode = useGameplaySelector(
    (state) => state.setAssignmentMode,
  );
  const setComposedTwist = useGameplaySelector(
    (state) => state.setComposedTwist,
  );
  const commitComposedVolley = useGameplaySelector(
    (state) => state.commitComposedVolley,
  );
  const holdFire = useGameplaySelector((state) => state.holdFire);

  const { active, unit } = context;

  const projection = useMemo(
    () => projectComposerAssignments(attackIntent, context),
    [attackIntent, context],
  );
  const preview = useMemo(
    () => projectFocusedTargetPreview(attackIntent, context),
    [attackIntent, context],
  );
  const paletteRows = useMemo(
    () => buildWeaponPaletteRows(attackIntent, context, projection, preview),
    [attackIntent, context, projection, preview],
  );
  const ledgerModel = useMemo(
    () => buildLedgerModel(attackIntent, context, projection),
    [attackIntent, context, projection],
  );
  const resolverGroups = useMemo(
    () => buildResolverGroupLines(attackIntent, context),
    [attackIntent, context],
  );
  const focusedTarget = useMemo(
    () => buildFocusedTargetReadout(attackIntent, context),
    [attackIntent, context],
  );
  const fireEnabled = anyLegalAssignment(attackIntent, context, projection);
  const twistOptions = useMemo(
    () =>
      buildTwistOptions(
        unit?.facing ?? Facing.North,
        attackIntent.composedTwist,
      ),
    [unit?.facing, attackIntent.composedTwist],
  );

  const handleFire = useCallback(() => {
    if (fireEnabled) commitComposedVolley();
  }, [fireEnabled, commitComposedVolley]);

  if (!active) return null;

  const fireHint =
    attackIntent.assignments.length === 0
      ? 'Assign at least one weapon to fire.'
      : fireEnabled
        ? null
        : 'No legal assignment in the volley — adjust targets, fire mode or twist.';

  return (
    // One horizontal planning band on desktop: weapons (with target and
    // twist in its header) | heat & effect | volley resolution. Only the
    // weapon and target lists scroll; below `lg` the panels stack and the
    // dock's own scroll keeps every control reachable.
    <div
      className="border-tactical-border bg-tactical-surface text-tactical-text grid w-full min-w-0 grid-cols-1 gap-3 rounded-md border p-2.5 lg:grid-cols-[minmax(0,1fr)_minmax(15rem,18rem)_minmax(14rem,16.5rem)] lg:gap-0 lg:p-0"
      data-testid="attack-intent-composer"
      role="group"
      aria-label="Attack intent composer"
    >
      <section
        className="flex min-w-0 flex-col gap-1.5 lg:px-3 lg:py-2"
        data-testid="attack-weapons-section"
        aria-label="Weapons and target"
      >
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 xl:flex-nowrap">
          <span className={SECTION_LABEL}>Weapons</span>
          <FocusedTarget readout={focusedTarget} />
          <div className="ml-auto">
            <TwistControl
              options={twistOptions}
              onSetTwist={setComposedTwist}
            />
          </div>
        </div>
        <WeaponPalette
          rows={paletteRows}
          isQuad={unit?.isQuad ?? false}
          onToggleWeapon={toggleWeaponAssignment}
          onSetMode={setAssignmentMode}
        />
      </section>
      <section className="border-tactical-border min-w-0 border-t pt-2.5 lg:border-t-0 lg:border-l lg:px-3 lg:py-2">
        <HeatEffectLedger model={ledgerModel} />
      </section>
      <section className="border-tactical-border bg-tactical-surface-raised flex min-w-0 flex-col border-t pt-2.5 lg:rounded-r-md lg:border-t-0 lg:border-l lg:px-3 lg:py-2">
        <VolleyResolver
          groups={resolverGroups}
          fireEnabled={fireEnabled}
          fireHint={fireHint}
          onFire={handleFire}
          onHoldFire={holdFire}
        />
      </section>
    </div>
  );
}

/** Target readout: who new assignments go to, or how to pick one. */
function FocusedTarget({
  readout,
}: {
  readonly readout: IFocusedTargetReadout | null;
}): React.ReactElement {
  return (
    <span
      className="flex min-w-0 items-baseline gap-1.5 text-[13px]"
      data-testid="attack-focused-target"
      data-target-id={readout?.targetId}
      aria-live="polite"
    >
      <span className="text-tactical-text-muted flex-none">Target</span>
      {readout ? (
        <span
          className="text-tactical-text-strong min-w-0 truncate font-semibold"
          title={readout.targetName}
        >
          {readout.targetName}
        </span>
      ) : (
        <span className="text-tactical-text-secondary min-w-0 truncate italic">
          No target - select an enemy on the map
        </span>
      )}
    </span>
  );
}

export default AttackIntentComposer;
