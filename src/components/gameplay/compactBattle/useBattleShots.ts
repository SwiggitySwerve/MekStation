import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { useGameplaySelector } from '@/stores/useGameplayStore';
import {
  GamePhase,
  type Facing,
  type IAttackIntentState,
} from '@/types/gameplay';
import { hasAvailableTurret } from '@/utils/gameplay/vehicleFiringArc';
import {
  attackerArcContextFromUnitState,
  attackerSupportsTorsoTwist,
} from '@/utils/gameplay/weaponMountFiringArc';

import type { IGameplayLayoutViewProps } from '../GameplayLayout.render';

import { attackFacing } from '../AttackIntentComposer/attackFacing';
import {
  menuReach,
  shelteredEnemies,
  type IMenuReach,
} from '../AttackIntentComposer/weaponMenu';
import { visibleVolley, type IShotResult } from '../turnSequence/TurnReadout';
import {
  battleAim,
  battleShooter,
  battleWeaponPreview,
  numberVisibleTargets,
  type IBattleAim,
  type IBattleShooter,
  type IWeaponTarget,
} from './battleAim';

export interface ICompactShooting extends IBattleShooter {
  readonly key: string;
  /** Refit once when the layout switches, then hold the camera while editing. */
  readonly fitKey: string;
  readonly reach: IMenuReach;
  readonly weaponId?: string;
  readonly chooseWeapon: (id: string) => void;
  readonly browsedTarget?: string;
  readonly browseTarget?: (id?: string) => void;
  readonly previewWeapon: (id: string | null) => void;
  /** Choose the enemy, or the building around one that it protects. */
  readonly selectTarget: (id: string) => void;
  readonly sheltered: ReadonlySet<string>;
  readonly choices: ReadonlyMap<string, IWeaponTarget>;
  readonly targetNumbers: ReadonlyMap<string, number>;
  readonly torso?: Facing;
  readonly facing?: ReturnType<typeof attackFacing>;
  readonly facingStep?: {
    readonly pending: boolean;
    /** The locked draft survives remounting the controls on a resize. */
    readonly beforeEdit?: IAttackIntentState;
    readonly lock: () => void;
    readonly edit: () => void;
  };
}

export interface IBattleShots {
  readonly shooting?: ICompactShooting;
  readonly aim?: IBattleAim;
  readonly volley?: IBattleVolley;
}

interface IBattleVolley {
  readonly shots: readonly IShotResult[];
  readonly current: IShotResult | undefined;
  readonly select: (sequence: number) => void;
}

/** Share the command's actual forecast with the map, and the log's selection
 * with the impact marker. Both use the current viewer's filtered data. */
export function useBattleShots(
  view: IGameplayLayoutViewProps,
  phone = false,
): IBattleShots {
  const {
    session,
    attackComposerContext: context,
    phaseQueueProjection: queue,
    visibleEvents,
  } = view;
  const intent = useGameplaySelector((s) => s.attackIntent);
  const [selected, select] = useState<number | null>(null);
  const state = session.currentState;
  const actor =
    view.isPlayerTurn &&
    (view.serverBattle || view.commandGate?.available !== false) &&
    state.phase === GamePhase.WeaponAttack &&
    queue.activeSide === view.playerSide &&
    queue.activeUnitId === view.selectedUnitId
      ? queue.activeUnitId
      : null;
  const shooter = useMemo(
    () => battleShooter(actor, context),
    [actor, context],
  );
  const aim = useMemo(
    () => battleAim(actor, intent, context, shooter),
    [actor, intent, context, shooter],
  );
  // A preview belongs to one activation. Browsing equipment never commits
  // a target or assigns a weapon to the next unit in the queue.
  const key = [session.id, state.turn, state.phase, actor].join('/');
  const numbering = useRef<{
    key: string;
    numbers: ReadonlyMap<string, number>;
  } | null>(null);
  const contacts = numberVisibleTargets(
    shooter?.targets ?? [],
    numbering.current?.key === key ? numbering.current.numbers : undefined,
  );
  useLayoutEffect(() => {
    numbering.current = { key, numbers: contacts };
  }, [key, contacts]);
  // Keep contact numbers stable while browsing, but only expose them for
  // shots actually divided between visible enemies. Undo and fog can end a split.
  const targetNumbers = new Map<string, number>();
  for (const { targetId } of intent.assignments) {
    const number = contacts.get(targetId);
    if (number !== undefined) targetNumbers.set(targetId, number);
  }
  if (targetNumbers.size < 2) targetNumbers.clear();
  const [picked, pick] = useState<{ key: string; weaponId: string } | null>(
    null,
  );
  const [browsing, browse] = useState<typeof picked>(null);
  const [candidate, setCandidate] = useState<{ key: string; id: string }>();
  const browseTarget = useCallback(
    (id?: string) => setCandidate(id ? { key, id } : undefined),
    [key],
  );
  const previewWeapon = useCallback(
    (id: string | null) => {
      browse(id ? { key, weaponId: id } : null);
    },
    [key],
  );
  const pickedId =
    browsing?.key === key
      ? browsing.weaponId
      : picked?.key === key
        ? picked.weaponId
        : undefined;
  // Cache the full set of shots by draft. A hover changes just one
  // preview and leaves the other mounts and enemies alone.
  const { initial, reach } = useMemo(() => {
    const initial = shooter ? battleWeaponPreview(shooter, intent) : undefined;
    return {
      initial,
      reach: menuReach(
        shooter,
        intent,
        initial?.weaponId
          ? new Map([[initial.weaponId, initial.choices]])
          : undefined,
      ),
    };
  }, [shooter, intent]);
  const sheltered = useMemo(
    () => shelteredEnemies(shooter, reach),
    [shooter, reach],
  );
  const preview = useMemo(
    () =>
      shooter && pickedId && pickedId !== initial?.weaponId
        ? battleWeaponPreview(shooter, intent, pickedId)
        : initial,
    [shooter, intent, pickedId, initial],
  );
  const unit = shooter?.context.unit;
  const facing = useMemo(
    () => shooter && attackFacing(shooter.context, intent),
    [shooter, intent],
  );
  // Only presentation is locked. A resize cannot clear the player's draft
  // and an earlier unit's confirmation never unlocks the next shooter.
  const [step, setStep] = useState<{
    key: string;
    beforeEdit?: IAttackIntentState;
  }>();
  // Orders from before the controls opened skip the step. Remember that,
  // since going back to the enemies lets go of the target.
  const aiming = !!intent.focusedTargetId || intent.assignments.length > 0;
  const skipped = !!facing?.adjustable && aiming && step?.key !== key;
  useLayoutEffect(() => {
    if (skipped) setStep({ key });
  }, [skipped, key]);
  const facingStep = facing?.adjustable
    ? {
        pending: step?.key === key ? !!step.beforeEdit : !aiming,
        beforeEdit: step?.key === key ? step.beforeEdit : undefined,
        lock: () => setStep({ key }),
        edit: () => setStep({ key, beforeEdit: intent }),
      }
    : undefined;
  const shooting =
    shooter && preview && unit && !unit.isEvading
      ? {
          ...shooter,
          key,
          fitKey: key + (phone ? '/phone' : '/wide'),
          ...preview,
          targetNumbers,
          reach,
          sheltered,
          facing,
          facingStep,
          previewWeapon,
          browseTarget,
          browsedTarget: candidate?.key === key ? candidate.id : undefined,
          chooseWeapon: (id: string) => pick({ key, weaponId: id }),
          selectTarget: (id: string) => {
            if (facingStep?.pending) return;
            const building =
              sheltered.has(id) && session.currentState.units[id]?.position;
            if (building) view.controls.handleHexClick(building);
            else view.controls.handleTokenClick(id);
          },
          // A turreted vehicle's sight follows its turret, as a torso's does.
          torso:
            attackerSupportsTorsoTwist(
              attackerArcContextFromUnitState(shooter.id, unit),
            ) || hasAvailableTurret(unit)
              ? (intent.composedTwist ?? unit.secondaryFacing ?? unit.facing)
              : undefined,
        }
      : undefined;
  const shots = useMemo(
    () => visibleVolley(state, visibleEvents),
    [state, visibleEvents],
  );
  const current = shots.find((row) => row.sequence === selected) ?? shots[0];
  const volley: IBattleVolley = { shots, current, select };
  return { shooting, aim: facingStep?.pending ? undefined : aim, volley };
}
