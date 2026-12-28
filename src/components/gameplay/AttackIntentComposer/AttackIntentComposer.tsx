/**
 * The only place that declares a weapon attack (Single Attack Authority). It
 * reads the attack intent from the store, prices it with the rules modules and
 * hands both to the controls. Nothing is declared until Fire calls
 * `commitComposedVolley` or Hold Fire calls `holdFire`.
 */

import React, { useMemo, useState } from 'react';

import type { IAttackComposerContext } from '@/lib/battle-session/planning/attackComposerContext';

import { composerReadings } from '@/lib/battle-session/planning/attackForecast';
import { useGameplaySelector } from '@/stores/useGameplayStore';
import { GameEventType, type IAttackInvalidPayload } from '@/types/gameplay';
import { attackRefusalReason } from '@/utils/gameplay/attackRefusal';

import { BombOrder } from '../BombOrder';
import { useBattleSurface } from '../compactBattle/BattleSurface';
import { StrafeOrder } from '../StrafeOrder';
import { attackFacing } from './attackFacing';
import {
  anyLegalAssignment,
  buildAimControl,
  buildLedgerModel,
  buildResolverGroupLines,
  buildWeaponPaletteRows,
} from './AttackIntentComposer.model';
import { ShootingControls } from './ShootingControls';

export interface AttackIntentComposerProps {
  readonly context: IAttackComposerContext;
  /** Over the map. Without it the controls stand in the flow of their panel. */
  readonly compact?: boolean;
}

export function AttackIntentComposer({
  context,
  compact = false,
}: AttackIntentComposerProps): React.ReactElement | null {
  const attackIntent = useGameplaySelector((state) => state.attackIntent);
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
  const aimControl = useMemo(
    () => buildAimControl(attackIntent, context),
    [attackIntent, context],
  );
  const fireEnabled =
    blocked === null && anyLegalAssignment(attackIntent, context, projection);
  const { twistOptions, turrets, dial } =
    surface?.shooting?.facing ?? attackFacing(context, attackIntent);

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
    ? attackRefusalReason((refusal.payload as IAttackInvalidPayload).reason)
    : null;

  if (!active || !unit) return null;

  const fireHint =
    blocked ??
    (attackIntent.assignments.length === 0
      ? 'Assign at least one weapon to fire.'
      : fireEnabled
        ? null
        : `No legal assignment in the volley — adjust targets, fire mode or ${turrets?.length ? 'turret' : 'twist'}.`);

  return (
    <ShootingControls
      // A new unit or a new activation starts with an empty memory.
      key={surface?.shooting?.key ?? context.attackerId}
      floating={compact}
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
      onMode={setAssignmentMode}
      fireEnabled={fireEnabled}
      fireHint={fireHint}
      refusal={reason}
      onFire={() => submit(commitComposedVolley)}
      onHold={() => submit(holdFire)}
      onAntiMek={(targetId, attackType) =>
        submit(() => commitAntiMekOrder(targetId, attackType))
      }
      airOrders={
        <>
          <StrafeOrder context={context} disabled={blocked !== null} />
          <BombOrder context={context} disabled={blocked !== null} />
        </>
      }
    />
  );
}
