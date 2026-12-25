/**
 * When the computer marks a target with TAG, and what a mark is worth to a
 * homing round. The rules are in `designatorMarkers.ts` and
 * `artillery/homing.ts`; this is only its choice.
 */
import type {
  IAttackDeclaredPayload,
  IGameEvent,
  IGameState,
  IHexGrid,
  IUnitGameState,
} from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';
import { usableAmmo } from '@/utils/gameplay/ammoTracking/usableBins';
import { hasHomingRounds } from '@/utils/gameplay/artillery/rounds';
import { incomingShells } from '@/utils/gameplay/artilleryFlight';
import {
  isMarkedFor,
  isTagDesignatorWeapon,
  tagTargetBlockedReason,
} from '@/utils/gameplay/designatorMarkers';
import { getTwoD6HitProbability } from '@/utils/gameplay/toHit/forecast';
import { getUnitOperability } from '@/utils/gameplay/unitOperability';

import type { IAIUnitState, IWeapon } from './types';

import { canHit } from './AITargetToHitEstimate';
import { filterPlannableWeapons } from './AttackAIWeaponSelection';

/** Whether a homing round of this side is ready, or comes down this turn. */
function sideFollowsMarks(
  { units, turn }: IGameState,
  events: readonly IGameEvent[],
  side: IUnitGameState['side'],
): boolean {
  return (
    Object.values(units).some(
      (unit) =>
        unit.side === side &&
        getUnitOperability(unit).canAct &&
        hasHomingRounds(usableAmmo(unit)),
    ) ||
    incomingShells(events).some(
      ({ attackerId, shot, landsTurn }) =>
        shot.homing && landsTurn <= turn && units[attackerId]?.side === side,
    )
  );
}

/**
 * The targets worth a mark from this unit: none unless a homing round of its
 * side can use one. A prone unit marks none, so that its arms stay free.
 */
export function targetsToMark(
  attacker: IAIUnitState,
  targets: readonly IAIUnitState[],
  state: IGameState,
  events: readonly IGameEvent[],
): ReadonlySet<string> | undefined {
  const [tag] = attacker.tagWeapons ?? [];
  const unit = state.units[attacker.unitId];
  if (!tag || !unit || unit.prone) return undefined;
  if (!sideFollowsMarks(state, events, unit.side)) return undefined;
  return new Set(
    targets
      .map(({ unitId }) => unitId)
      .filter((id) => !tagTargetBlockedReason(state.units[id], tag)),
  );
}

/** The TAG the unit fires at this target beside its guns, if it can hit. */
export function tagShotAt(
  attacker: IAIUnitState,
  target: IAIUnitState,
  grid: IHexGrid | undefined,
): IWeapon | undefined {
  if (!attacker.targetsToMark?.has(target.unitId)) return undefined;
  return filterPlannableWeapons(
    { ...attacker, weapons: attacker.tagWeapons ?? [] },
    target,
    { grid },
  ).find((weapon) => canHit(attacker, target, weapon, grid));
}

/**
 * How likely each unit is to carry this side's mark once the phase's TAG has
 * fired: certain when it has one, else the best declared shot's odds.
 */
export function markChances(
  {
    events,
    currentState,
  }: { events: readonly IGameEvent[] } & {
    currentState: IGameState;
  },
  side: IUnitGameState['side'],
  weaponsByUnit: ReadonlyMap<string, readonly IWeapon[]> | undefined,
): ReadonlyMap<string, number> {
  const { units, turn } = currentState;
  const chances = new Map<string, number>();
  for (const unit of Object.values(units))
    if (isMarkedFor(unit, side)) chances.set(unit.id, 1);
  for (const event of events) {
    if (event.turn !== turn || event.type !== GameEventType.AttackDeclared)
      continue;
    const { attackerId, targetId, weapons, weaponAttacks, toHitNumber } =
      event.payload as IAttackDeclaredPayload;
    if (units[attackerId]?.side !== side) continue;
    const roster = weaponsByUnit?.get(attackerId) ?? [];
    for (const weaponId of weapons) {
      const mount = roster.find(({ id }) => id === weaponId);
      if (!mount || !isTagDesignatorWeapon(mount)) continue;
      const shot = weaponAttacks?.find((each) => each.weaponId === weaponId);
      const chance = getTwoD6HitProbability(
        shot?.toHitNumber ?? toHitNumber,
        false,
      );
      chances.set(targetId, Math.max(chance, chances.get(targetId) ?? 0));
    }
  }
  return chances;
}

/**
 * The same units in the same order, but those with homing rounds last: they
 * choose once their friends' TAG is declared.
 */
export function homingGunsLast<Item>(
  items: readonly Item[],
  unitOf: (item: Item) => IUnitGameState | undefined,
): readonly Item[] {
  const waits = (item: Item) => hasHomingRounds(usableAmmo(unitOf(item)));
  return [...items.filter((item) => !waits(item)), ...items.filter(waits)];
}
