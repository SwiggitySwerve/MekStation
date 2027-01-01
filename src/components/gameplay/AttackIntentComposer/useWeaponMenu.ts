/**
 * The weapon menu's own memory: which weapons the player switched off, and
 * the drafts that Undo returns to. Everything else is the attack intent.
 */
import { useLayoutEffect, useRef, useState } from 'react';

import type { IAttackIntentState, WeaponFireMode } from '@/types/gameplay';

import {
  InteractivePhase,
  useBattleDraftStore,
  useGameplaySelector,
} from '@/stores/useGameplayStore';

import type { IBattleShooter, IWeaponTarget } from '../compactBattle/battleAim';
import type { IWeaponPaletteRow } from './composer.types';

import {
  enemiesInReach,
  lessMount,
  menuReach,
  moreMount,
  shelteredEnemies,
  weaponsForNewTarget,
  weaponTypes,
  type IMenuEnemy,
  type IMenuMount,
  type IMenuReach,
  type IWeaponType,
} from './weaponMenu';

interface IStep {
  readonly draft: IAttackIntentState;
  readonly switchedOff: ReadonlySet<string>;
}

export interface IWeaponMenu {
  readonly enemies: readonly IMenuEnemy[];
  /** Visible contacts without a legal shot or an existing order. */
  readonly excluded: readonly IMenuEnemy[];
  readonly types: readonly IWeaponType[];
  /** One more, or one fewer, of this type at the chosen enemy. Returns the
   * mount that changed. */
  readonly more: (type: IWeaponType) => string | undefined;
  readonly less: (type: IWeaponType) => string | undefined;
  /** Absent while there is nothing to take back. */
  readonly undo?: () => void;
  /** Forget everything: a new facing starts a new volley. */
  readonly restart: () => void;
}

export function useWeaponMenu({
  shooter,
  target,
  rows,
  sharedReach,
  shown,
  waiting,
  onFill,
}: {
  readonly shooter: IBattleShooter | undefined;
  /** The chosen enemy, while the player can see it. */
  readonly target: string | null;
  readonly rows: readonly IWeaponPaletteRow[];
  readonly sharedReach?: IMenuReach;
  /** The weapon that the map shows, and what it does to each enemy. */
  readonly shown?: {
    readonly weaponId?: string;
    readonly choices?: ReadonlyMap<string, IWeaponTarget>;
  };
  /** The facing is not locked yet. */
  readonly waiting: boolean;
  /** The first weapon that an enemy got as it was chosen. */
  readonly onFill: (weaponId: string) => void;
}): IWeaponMenu {
  const store = useBattleDraftStore();
  const intent = useGameplaySelector((s) => s.attackIntent);
  const undoLast = useGameplaySelector((s) => s.undoLastWeapon);
  const [steps, setSteps] = useState<readonly IStep[]>([]);
  const switchedOff = useRef<ReadonlySet<string>>(new Set());
  const known = useRef<string | null>(null);
  // The map has worked out the weapon it shows. Showing another one later
  // changes no number here.
  const reached = useRef<{
    shooter: typeof shooter;
    intent: IAttackIntentState;
    reach: IMenuReach;
  } | null>(null);
  if (
    reached.current?.shooter !== shooter ||
    reached.current?.intent !== intent
  )
    reached.current = {
      shooter,
      intent,
      reach:
        sharedReach ??
        menuReach(
          shooter,
          intent,
          shown?.weaponId && shown.choices
            ? new Map([[shown.weaponId, shown.choices]])
            : undefined,
        ),
    };
  const { reach } = reached.current!;

  function remember(draft: IAttackIntentState) {
    const step = { draft, switchedOff: switchedOff.current };
    setSteps((before) => [...before, step]);
  }

  function toggle(weaponId: string, mode?: WeaponFireMode) {
    const { toggleWeaponAssignment, setAssignmentMode } = store.getState();
    toggleWeaponAssignment(weaponId);
    if (mode) setAssignmentMode(weaponId, mode);
  }

  // A press on the enemy that the plan of the map still names would take the
  // target back. The plan must not outlive the choice made here.
  useLayoutEffect(() => {
    const { attackPlan, clearAttackPlan } = store.getState();
    if (!attackPlan.targetUnitId || attackPlan.targetUnitId === target) return;
    clearAttackPlan();
    store.setState({ interactivePhase: InteractivePhase.SelectTarget });
  }, [store, target]);

  // The map and the list both only choose the enemy. Its weapons follow from
  // the choice, so it cannot matter where the player made it.
  useLayoutEffect(() => {
    if (waiting || known.current === target) return;
    const before = known.current;
    known.current = target;
    if (!target || !shooter) return;
    const chosen = weaponsForNewTarget(
      shooter,
      intent,
      target,
      switchedOff.current,
    );
    if (!chosen.length) return;
    remember({ ...intent, focusedTargetId: before });
    chosen.forEach(({ weaponId, mode }) => toggle(weaponId, mode));
    onFill(chosen[0].weaponId);
  });

  function change(mount: IMenuMount | undefined, on: boolean) {
    if (!mount) return undefined;
    remember(intent);
    const { weaponId } = mount.row;
    const next = new Set(switchedOff.current);
    if (on) next.delete(weaponId);
    else next.add(weaponId);
    switchedOff.current = next;
    toggle(weaponId, on ? mount.mode : undefined);
    return weaponId;
  }

  const last = steps.at(-1);
  const visible = shooter?.targets.map(({ unitId }) => unitId) ?? [];
  const enemies = enemiesInReach(reach, visible, rows);
  const sheltered = shelteredEnemies(shooter, reach);
  const listed = new Set(enemies.map(({ id }) => id));
  return {
    enemies,
    excluded: visible
      .filter((id) => !listed.has(id))
      .map((id) => ({
        id,
        reach: 0,
        aimed: 0,
        inBuilding: sheltered.has(id),
      })),
    types: target ? weaponTypes(rows, reach, target) : [],
    more: (type) => change(moreMount(type), true),
    less: (type) => change(lessMount(type), false),
    // Orders from before this menu opened have no step: the last one goes.
    undo: last
      ? () => {
          setSteps(steps.slice(0, -1));
          switchedOff.current = last.switchedOff;
          known.current = last.draft.focusedTargetId;
          // The direction is not an order of the menu: it stays as it is now.
          const { composedTwist, composedFrontTurret } = intent;
          store.setState({
            attackIntent: { ...last.draft, composedTwist, composedFrontTurret },
          });
        }
      : intent.assignments.length
        ? undoLast
        : undefined,
    restart: () => {
      setSteps([]);
      switchedOff.current = new Set();
      known.current = null;
    },
  };
}
