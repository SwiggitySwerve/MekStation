import type {
  IAttackEvent,
  IPhysicalAttackEvent,
} from '@/simulation/ai/AIPlayerEvents';
import type {
  IAIPlayer,
  IPhysicalAttackOrder,
} from '@/simulation/ai/IAIPlayer';
import type { IAIUnitState, IWeapon } from '@/simulation/ai/types';
import type { IHexGrid, IMovementCapability } from '@/types/gameplay';
import type {
  IGameSession,
  IPhysicalAttackDeclaredPayload,
  IUnitGameState,
} from '@/types/gameplay/GameSessionInterfaces';
import type { PhysicalAttackType } from '@/utils/gameplay/physicalAttacks';

import { GameEventType } from '@/types/gameplay';
import { swarmHostId } from '@/utils/gameplay/battlearmor/swarm';
import { shelterFromMelee } from '@/utils/gameplay/buildingShelter';
import { isHeldInGrapple } from '@/utils/gameplay/chainWhipHold';
import { isActivationComplete } from '@/utils/gameplay/gameSessionActivation';
import { declarePhysicalAttack } from '@/utils/gameplay/gameSessionPhysical';
import { isSmallUnit } from '@/utils/gameplay/infantry/identity';
import { physicalAttackDeclarationsForTurn } from '@/utils/gameplay/physicalAttacks';
import { carriedPhysicalWeapons } from '@/utils/gameplay/physicalAttacks/carriedWeapons';
import {
  isAdjacentEnemy,
  isEarlyPhysical,
  movementAttack,
} from '@/utils/gameplay/physicalTiming';
import { mayGiveUnitOrder, giveUnitOrder } from '@/utils/gameplay/unitOrders';

import { holdsFireToLeave } from './aiHoldFire';
import {
  chooseAntiMekOrder,
  type IAntiMekOrder,
  smallUnitMeleeTypes,
  letGoOrder,
} from './aiLegAttack';
import { toAIUnitState } from './GameEngine.helpers';
import { canUnitAct } from './GameEngine.phaseGuards';
import { buildEnginePhysicalContext } from './InteractiveSession.physicalAttackContext';

interface IAIPhysicalAttackTurn {
  readonly session: IGameSession;
  readonly unit: IUnitGameState;
  readonly enemies: readonly IAIUnitState[];
  readonly botPlayer: IAIPlayer;
  readonly weaponsByUnit: ReadonlyMap<string, readonly IWeapon[]>;
  readonly gunneryByUnit: ReadonlyMap<string, number>;
  readonly pilotingByUnit: ReadonlyMap<string, number>;
  readonly tonnageByUnit?: ReadonlyMap<string, number>;
  readonly grid?: IHexGrid;
  /** Jump MP limits a DFA on a flying target. */
  readonly movementByUnit?: ReadonlyMap<string, IMovementCapability>;
  readonly attackTypes?: readonly PhysicalAttackType[];
}

/** Whether the unit keeps its blows to itself on its way out. */
function holdsBlows({ session, unit, ...board }: IAIPhysicalAttackTurn) {
  return holdsFireToLeave({ ...session, ...board }, unit.id);
}

/** What a trial order needs to know of the turn. */
type AntiMekTurn = Omit<IAIPhysicalAttackTurn, 'enemies' | 'botPlayer'>;

/** The session after the attack, declared the way a player declares it. */
function declare(
  input: AntiMekTurn,
  targetId: string,
  { attackType, limb, twoHandedZweihander }: IPhysicalAttackOrder,
): IGameSession {
  const { session, unit } = input;
  return declarePhysicalAttack(session, unit.id, targetId, attackType, {
    ...buildEnginePhysicalContext({
      unit,
      grid: input.grid,
      target: session.currentState.units[targetId],
      weapons: input.weaponsByUnit.get(unit.id) ?? [],
      attackerTonnage: input.tonnageByUnit?.get(unit.id),
      pilotingSkill: unit.piloting ?? input.pilotingByUnit.get(unit.id),
    }),
    attackerJumpMP: input.movementByUnit?.get(unit.id)?.jumpMP,
    ...(limb ? { limb } : {}),
    ...(twoHandedZweihander ? { twoHandedZweihander } : {}),
  });
}

/** The number the attack needs, the harder arm's for a punch with both. */
function toHitOf(
  input: AntiMekTurn,
  targetId: string,
  order: IPhysicalAttackOrder,
): number | null {
  const declared = declare(input, targetId, order)
    .events.slice(input.session.events.length)
    .filter(({ type }) => type === GameEventType.PhysicalAttackDeclared)
    .map(
      ({ payload }) => (payload as IPhysicalAttackDeclaredPayload).toHitNumber,
    );
  return declared.length > 0 ? Math.max(...declared) : null;
}

/**
 * The computer's physical attack, or null when the rules accept none. A
 * trial declaration asks the rules, so the two can never disagree.
 */
export function chooseAIPhysicalAttack(
  input: IAIPhysicalAttackTurn,
): IPhysicalAttackEvent | null {
  const { session, unit } = input;
  const early = isEarlyPhysical(session.currentState)
    ? movementAttack(unit)
    : null;
  const choose = (
    attackTypes: readonly PhysicalAttackType[] | undefined,
  ): IPhysicalAttackEvent | null =>
    input.botPlayer.playPhysicalAttackPhase(
      toAIUnitState(
        unit,
        input.weaponsByUnit.get(unit.id) ?? [],
        unit.gunnery ?? input.gunneryByUnit.get(unit.id) ?? 4,
      ),
      input.enemies,
      {
        attackTypes,
        weapons: [
          ...carriedPhysicalWeapons(unit.criticalSlotManifest).map(
            ({ attackType }) => attackType,
          ),
          // One a player picked up before the computer took the unit over.
          ...(unit.carriedClub ? (['club'] as const) : []),
        ],
        criticalSlots: unit.criticalSlotManifest,
        // Before shooting a charge or a jump attack costs this turn's volley.
        shootingStillAhead: early
          ? (input.weaponsByUnit.get(unit.id) ?? [])
          : undefined,
        attackerTonnage: input.tonnageByUnit?.get(unit.id),
        targetTonnages: input.tonnageByUnit,
        attackerQuirks: unit.unitQuirks,
        pilotingSkill: unit.piloting ?? input.pilotingByUnit.get(unit.id),
        toHitFor: (targetId, order) => toHitOf(input, targetId, order),
      },
    );
  const holds = holdsBlows(input);
  // A swarmed 'Mech brushes the squad off before anything else.
  const brushOff =
    holds || unit.swarmedByUnitId === undefined ? null : choose(['brush-off']);
  if (brushOff) return brushOff;
  // A held 'Mech breaks free, also one on its way out: it moves nowhere until
  // it does.
  const breakFree = isHeldInGrapple(unit) ? choose(['break-grapple']) : null;
  if (breakFree) return breakFree;
  return holds
    ? null
    : choose(
        smallUnitMeleeTypes(unit) ??
          input.attackTypes ??
          (early ? [early] : undefined),
      );
}

/**
 * The computer's leg or swarm attack in place of `volley`; null when its
 * infantry keeps to its weapons or the unit is no infantry. A squad that is
 * swarming only lets go or holds on (`letGoOrder`).
 */
export function chooseAIAntiMekOrder(
  input: AntiMekTurn,
  /** The other side's units as the computer knows them. */
  enemies: readonly IUnitGameState[],
  volley: IAttackEvent | null,
): IAntiMekOrder | null {
  const { unit } = input;
  if (!isSmallUnit(unit)) return null;
  if (swarmHostId(unit) !== undefined) return letGoOrder(unit);
  const order = chooseAntiMekOrder({
    unit,
    enemies,
    attack: volley,
    weapons: input.weaponsByUnit.get(unit.id) ?? [],
    gunnery: unit.gunnery ?? input.gunneryByUnit.get(unit.id) ?? 4,
    piloting: unit.piloting ?? input.pilotingByUnit.get(unit.id),
    tonnageByUnit: input.tonnageByUnit,
    grid: input.grid,
  });
  // A trial declaration asks the rules, as for every other melee order.
  return order && toHitOf(input, order.targetId, order) !== null ? order : null;
}

/** The session with that order given as a player gives it; null for none. */
export function declareAIAntiMekOrder(
  ...turn: Parameters<typeof chooseAIAntiMekOrder>
): IGameSession | null {
  const order = chooseAIAntiMekOrder(...turn);
  return order && declare(turn[0], order.targetId, order);
}

/** An attack that needs this much or more is worth less than a dodge. */
const POOR_ATTACK = 10;

/**
 * Whether the computer dodges instead of making `attack`: an enemy beside it
 * struck at it or still may, and its own attack is poor or missing. It keeps
 * its melee when a charge is all that may come, since a dodge gives it up.
 */
export function shouldAIDodge(
  input: IAIPhysicalAttackTurn,
  attack: IPhysicalAttackEvent | null,
): boolean {
  const { session, unit } = input;
  const { currentState: state, events } = session;
  if (
    holdsBlows(input) ||
    isEarlyPhysical(state) ||
    !mayGiveUnitOrder(session, unit.id, 'dodge')
  ) {
    return false;
  }
  const threatened = Object.values(state.units).some(
    (enemy) =>
      // Platoons and squads have no melee attack to dodge.
      !isSmallUnit(enemy) &&
      isAdjacentEnemy(unit, enemy) &&
      !(input.grid && shelterFromMelee(input.grid, enemy, unit) === 'closed') &&
      (isActivationComplete(enemy)
        ? physicalAttackDeclarationsForTurn(events, state.turn, enemy.id).some(
            ({ targetId }) => targetId === unit.id,
          )
        : canUnitAct(enemy)),
  );
  if (!threatened) return false;
  const toHit =
    attack && toHitOf(input, attack.payload.targetId, attack.payload);
  return toHit === null || toHit >= POOR_ATTACK;
}

/** Declare the computer's attack or dodge; the same session for neither. */
export function declareAIPhysicalAttack(
  input: IAIPhysicalAttackTurn,
): IGameSession {
  const choice = chooseAIPhysicalAttack(input);
  if (shouldAIDodge(input, choice)) {
    return giveUnitOrder(input.session, input.unit.id, 'dodge');
  }
  return choice
    ? declare(input, choice.payload.targetId, choice.payload)
    : input.session;
}
