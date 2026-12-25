/**
 * A battery off the map that fires for one side. Any unit of the side calls its
 * shells in with an artillery order. Rules: RULES.md.
 */
import type {
  IHexAttackDeclaredPayload,
  IUnitGameState,
} from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import { GameEventType, GameSide } from '@/types/gameplay';

import { artilleryWeapon } from './artilleryWeapons';

/** The battle rule that gives each side its battery. */
export const SUPPORT_RULES: Readonly<Record<GameSide, string>> = {
  [GameSide.Player]: 'player_artillery_support',
  [GameSide.Opponent]: 'opponent_artillery_support',
  [GameSide.Third]: 'side-3_artillery_support',
  [GameSide.Fourth]: 'side-4_artillery_support',
  [GameSide.Fifth]: 'side-5_artillery_support',
  [GameSide.Sixth]: 'side-6_artillery_support',
  [GameSide.Seventh]: 'side-7_artillery_support',
  [GameSide.Eighth]: 'side-8_artillery_support',
};

/** The battery's gun as every order and event names it. */
export const SUPPORT_GUN = {
  weaponId: 'artillery-support',
  weaponName: 'Artillery Support',
} as const;

export const SUPPORT_SHELLS = 6;
export const SUPPORT_GUNNERY = 4;

/** Whether any side of a battle with these rules has a battery. */
export const bringsSupport = (rules: readonly string[] | undefined): boolean =>
  Object.values(SUPPORT_RULES).some((rule) => rules?.includes(rule));

export const isSupportShot = ({
  weaponId,
}: {
  readonly weaponId: string;
}): boolean => weaponId === SUPPORT_GUN.weaponId;

/**
 * Whether the unit can call a shell in now: its side has a battery with shells
 * left that has not fired this turn. A side has its own orders in its log.
 */
export function supportReady(
  { config, currentState, events }: ICombatLog,
  unitId: string,
): boolean {
  const { units, turn } = currentState;
  const side = units[unitId]?.side;
  const rule = side && SUPPORT_RULES[side];
  if (!rule || !config.optionalRules?.includes(rule)) return false;
  const fired = events.filter(
    ({ type, payload }) =>
      type === GameEventType.HexAttackDeclared &&
      units[(payload as IHexAttackDeclaredPayload).attackerId]?.side === side &&
      (payload as IHexAttackDeclaredPayload).weaponAttacks.some(isSupportShot),
  );
  return (
    fired.length < SUPPORT_SHELLS && !fired.some((event) => event.turn === turn)
  );
}

/** Whether the unit has artillery to order: its own guns or the battery. */
export function mayOrderArtillery(
  log: ICombatLog,
  unitId: string,
  weapons: readonly { readonly id: string; readonly name: string }[],
): boolean {
  return (
    weapons.some(({ id, name }) => artilleryWeapon(id, name)) ||
    supportReady(log, unitId)
  );
}

/** The units that call for the same battery as this one. */
export function supportCallers(
  units: Readonly<Record<string, IUnitGameState>>,
  unitId: string,
): ReadonlySet<string> {
  const side = units[unitId]?.side;
  return new Set(
    Object.values(units)
      .filter((unit) => unit.side === side)
      .map(({ id }) => id),
  );
}
