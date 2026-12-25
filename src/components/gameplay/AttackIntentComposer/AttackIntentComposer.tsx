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
 */

import React, { useMemo, useState } from 'react';

import type { IAttackComposerContext } from '@/lib/battle-session/planning/attackComposerContext';

import { composerReadings } from '@/lib/battle-session/planning/attackForecast';
import { useGameplaySelector } from '@/stores/useGameplayStore';
import {
  Facing,
  GameEventType,
  type IAttackInvalidPayload,
} from '@/types/gameplay';
import { primaryTargetThisTurn } from '@/utils/gameplay/attackTargets';
import {
  attackerArcContextFromUnitState,
  attackerSupportsTorsoTwist,
  torsoTwistRange,
} from '@/utils/gameplay/weaponMountFiringArc';

import { ArtilleryOrderButton } from '../ArtilleryOrderButton';
import { BombOrder } from '../BombOrder';
import { useBattleSurface } from '../compactBattle/BattleSurface';
import { StrafeOrder } from '../StrafeOrder';
import { AimControl } from './AimControl';
import { AntiMekOrders } from './AntiMekOrders';
import {
  anyLegalAssignment,
  buildAimControl,
  buildLedgerModel,
  buildFocusedTargetReadout,
  buildResolverGroupLines,
  buildTurretControls,
  buildTwistOptions,
  buildWeaponPaletteRows,
  type IFocusedTargetReadout,
} from './AttackIntentComposer.model';
import { CompactShooting } from './CompactShooting';
import { FOCUS_RING, SECTION_LABEL, worstChipState } from './composer.theme';
import { HeatEffectLedger } from './HeatEffectLedger';
import { TwistControl } from './TwistControl';
import { VolleyResolver } from './VolleyResolver';
import { WeaponPalette } from './WeaponPalette';

/** A four-legged ProtoMech turns its main gun where others twist. */
const MAIN_GUN_DIAL = { label: 'Main Gun', testId: 'twist' } as const;
/** A QuadVee turns its torso all the way round, like a turret. */
const QUADVEE_DIAL = { label: 'Turret', testId: 'twist' } as const;

export interface AttackIntentComposerProps {
  readonly context: IAttackComposerContext;
  readonly compact?: boolean;
}

export function AttackIntentComposer({
  context,
  compact = false,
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
  const commitAntiMekOrder = useGameplaySelector(
    (state) => state.commitAntiMekOrder,
  );

  const { active, unit } = context;

  const surface = useBattleSurface();
  const aim = surface?.aim;
  const blocked =
    surface?.commandGate?.available === false
      ? surface.commandGate.reason
      : null;
  const { projection, preview } = useMemo(
    () =>
      aim?.intent === attackIntent && aim.context === context
        ? aim
        : composerReadings(attackIntent, context),
    [aim, attackIntent, context],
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
  const aimControl = useMemo(
    () => buildAimControl(attackIntent, context),
    [attackIntent, context],
  );
  const fireEnabled =
    blocked === null && anyLegalAssignment(attackIntent, context, projection);
  // After a shot at a hex the torso and the turrets stay as they are.
  const hasFired =
    context.session !== null &&
    context.attackerId !== null &&
    primaryTargetThisTurn(context.session, context.attackerId) !== undefined;
  const twistRange = unit ? torsoTwistRange(unit) : 1;
  const canTwist =
    !!unit &&
    attackerSupportsTorsoTwist(attackerArcContextFromUnitState(unit.id, unit));
  const fullDial =
    unit?.combatState?.kind === 'proto' ? MAIN_GUN_DIAL : QUADVEE_DIAL;
  const dial = twistRange === 3 ? fullDial : undefined;
  const twistOptions = useMemo(
    () =>
      hasFired
        ? []
        : buildTwistOptions(
            unit?.facing ?? Facing.North,
            attackIntent.composedTwist,
            twistRange,
          ),
    [hasFired, unit?.facing, attackIntent.composedTwist, twistRange],
  );
  // A vehicle turns turrets where a 'Mech twists its torso.
  const turrets =
    unit?.combatState?.kind === 'vehicle'
      ? hasFired
        ? []
        : buildTurretControls(unit, context.session, attackIntent)
      : undefined;

  // A refusal belongs to one attempt at one draft. The engine retains the
  // draft on refusal and replaces it on an edit or a completed activation.
  const [attempt, setAttempt] = useState<{
    readonly draft: typeof attackIntent;
    readonly offset: number;
    readonly actor: string | null;
    readonly sessionId: string | undefined;
  } | null>(null);
  const submit = (action: () => void) => {
    setAttempt({
      draft: attackIntent,
      offset: context.session?.events?.length ?? 0,
      actor: context.attackerId,
      sessionId: context.session?.id,
    });
    action();
  };
  const refusal =
    attempt &&
    attempt.draft === attackIntent &&
    attempt.actor === context.attackerId &&
    attempt.sessionId === context.session?.id
      ? context.session?.events
          ?.slice(attempt.offset)
          .find(
            (event) =>
              event.type === GameEventType.AttackInvalid &&
              (event.payload as IAttackInvalidPayload).attackerId ===
                attempt.actor,
          )
      : undefined;
  // Only print the reason code. Diagnostic details may include hidden
  // coordinates or identifiers the viewer cannot inspect.
  const reason = refusal
    ? (refusal.payload as IAttackInvalidPayload).reason
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .toLowerCase()
    : null;

  if (!active) return null;

  const fireHint =
    blocked ??
    (attackIntent.assignments.length === 0
      ? 'Assign at least one weapon to fire.'
      : fireEnabled
        ? null
        : `No legal assignment in the volley — adjust targets, fire mode or ${turrets?.length ? 'turret' : 'twist'}.`);

  const airOrders = (
    <>
      <StrafeOrder context={context} disabled={blocked !== null} />
      <BombOrder context={context} disabled={blocked !== null} />
    </>
  );
  if (compact && unit)
    return (
      <>
        {airOrders}
        <CompactShooting
          context={context}
          unit={unit}
          intent={attackIntent}
          aim={aimControl}
          rows={paletteRows}
          ledger={ledgerModel}
          groups={resolverGroups}
          options={twistOptions}
          turret={dial}
          onSetTwist={setComposedTwist}
          turrets={turrets}
          onSetTurret={setComposedTwist}
          onToggle={toggleWeaponAssignment}
          onMode={setAssignmentMode}
          fireEnabled={fireEnabled}
          fireHint={fireHint}
          refusal={reason}
          onFire={() => {
            if (fireEnabled) submit(commitComposedVolley);
          }}
          onHold={() => submit(holdFire)}
          onAntiMek={(targetId, attackType) =>
            submit(() => commitAntiMekOrder(targetId, attackType))
          }
        />
      </>
    );
  return (
    // One horizontal planning band on desktop: weapons (with target and
    // twist in its header) | heat & effect | volley resolution. Only the
    // weapon and target lists scroll; below `lg` the panels stack and the
    // dock's own scroll keeps every control reachable.
    // Columns also need a panel wide enough for them: the expanded desktop
    // battle hosts this band in a narrow side panel at desktop widths.
    <div className="@container w-full min-w-0">
      <div
        className="border-tactical-border bg-tactical-surface text-tactical-text grid w-full min-w-0 grid-cols-1 gap-3 rounded-md border p-2.5 lg:@min-[36rem]:grid-cols-[minmax(0,1fr)_minmax(15rem,18rem)_minmax(14rem,16.5rem)] lg:@min-[36rem]:gap-0 lg:@min-[36rem]:p-0"
        data-testid="attack-intent-composer"
        role="group"
        aria-label="Attack intent composer"
      >
        <section
          className="flex min-w-0 flex-col gap-1.5 lg:@min-[36rem]:px-3 lg:@min-[36rem]:py-2"
          data-testid="attack-weapons-section"
          aria-label="Weapons and target"
        >
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 xl:flex-nowrap">
            <span className={SECTION_LABEL}>Weapons</span>
            <FocusedTarget readout={focusedTarget} />
            {aimControl && (
              <AimControl
                aim={aimControl}
                className={`border-tactical-border bg-tactical-surface text-tactical-text min-h-11 rounded border px-1 text-xs lg:pointer-fine:min-h-7 ${FOCUS_RING}`}
              />
            )}
            <ArtilleryOrderButton
              context={context}
              targetId={attackIntent.focusedTargetId}
              className={`border-tactical-border bg-tactical-surface-raised text-tactical-text min-h-11 rounded border px-2 text-xs font-semibold disabled:opacity-60 lg:pointer-fine:min-h-7 ${FOCUS_RING}`}
            />
            {airOrders}
            <div className="ml-auto max-w-full min-w-0">
              {turrets ? (
                turrets.map((turret) => (
                  <TwistControl
                    key={turret.turret}
                    turret={turret}
                    options={turret.options}
                    onSetTwist={(facing) =>
                      setComposedTwist(facing, turret.turret)
                    }
                  />
                ))
              ) : canTwist && !hasFired ? (
                <TwistControl
                  turret={dial}
                  options={twistOptions}
                  onSetTwist={setComposedTwist}
                />
              ) : null}
            </div>
          </div>
          <WeaponPalette
            rows={paletteRows}
            isQuad={unit?.isQuad ?? false}
            onToggleWeapon={toggleWeaponAssignment}
            onSetMode={setAssignmentMode}
          />
          <div className="flex min-w-0 flex-wrap gap-1.5 empty:hidden">
            <AntiMekOrders
              optionsByTargetId={context.antiMekOptionsByTargetId}
              targetName={(id) =>
                context.session?.units.find((u) => u.id === id)?.name ?? id
              }
              disabled={blocked !== null}
              onOrder={(targetId, attackType) =>
                submit(() => commitAntiMekOrder(targetId, attackType))
              }
              buttonClassName={`border-tactical-border-strong bg-tactical-surface-raised text-tactical-text hover:bg-tactical-surface-hover min-h-11 max-w-full cursor-pointer truncate rounded border px-3 text-sm font-medium disabled:cursor-not-allowed lg:pointer-fine:min-h-10 ${FOCUS_RING}`}
            />
          </div>
        </section>
        <section className="border-tactical-border min-w-0 border-t pt-2.5 lg:@min-[36rem]:border-t-0 lg:@min-[36rem]:border-l lg:@min-[36rem]:px-3 lg:@min-[36rem]:py-2">
          <HeatEffectLedger model={ledgerModel} />
        </section>
        <section className="border-tactical-border bg-tactical-surface-raised flex min-w-0 flex-col border-t pt-2.5 lg:@min-[36rem]:rounded-r-md lg:@min-[36rem]:border-t-0 lg:@min-[36rem]:border-l lg:@min-[36rem]:px-3 lg:@min-[36rem]:py-2">
          <VolleyResolver
            groups={resolverGroups}
            fireEnabled={fireEnabled}
            fireHint={fireHint}
            targetName={focusedTarget?.targetName ?? null}
            projectedHeat={ledgerModel.projectedHeat}
            heatState={worstChipState(ledgerModel.chips)}
            refusal={reason}
            onFire={() => {
              if (fireEnabled) submit(commitComposedVolley);
            }}
            onHoldFire={() => submit(holdFire)}
          />
        </section>
      </div>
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
