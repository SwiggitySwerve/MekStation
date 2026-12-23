import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { useGameplaySelector } from '@/stores/useGameplayStore';
import { GamePhase, type Facing } from '@/types/gameplay';
import { hasAvailableTurret } from '@/utils/gameplay/vehicleFiringArc';
import {
  attackerArcContextFromUnitState,
  attackerSupportsTorsoTwist,
} from '@/utils/gameplay/weaponMountFiringArc';

import type { IGameplayLayoutViewProps } from '../GameplayLayout.render';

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
  readonly weaponId?: string;
  readonly chooseWeapon: (id: string) => void;
  readonly previewWeapon: (id: string | null) => void;
  readonly selectTarget: (id: string) => void;
  readonly choices: ReadonlyMap<string, IWeaponTarget>;
  readonly targetNumbers: ReadonlyMap<string, number>;
  readonly torso?: Facing;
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
export function useBattleShots(view: IGameplayLayoutViewProps): IBattleShots {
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
  const targetNumbers = numberVisibleTargets(
    shooter?.targets ?? [],
    numbering.current?.key === key ? numbering.current.numbers : undefined,
  );
  useLayoutEffect(() => {
    numbering.current = { key, numbers: targetNumbers };
  }, [key, targetNumbers]);
  const [picked, pick] = useState<{ key: string; weaponId: string } | null>(
    null,
  );
  const [browsing, browse] = useState<typeof picked>(null);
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
  const preview = useMemo(
    () =>
      shooter ? battleWeaponPreview(shooter, intent, pickedId) : undefined,
    [shooter, intent, pickedId],
  );
  const unit = shooter?.context.unit;
  const shooting =
    shooter && preview && unit && !unit.isEvading
      ? {
          ...shooter,
          key,
          ...preview,
          targetNumbers,
          previewWeapon,
          chooseWeapon: (id: string) => pick({ key, weaponId: id }),
          selectTarget: view.controls.handleTokenClick,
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
  return { shooting, aim, volley };
}
