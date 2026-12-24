import type { IPhysicalAttackEvent } from '@/simulation/ai/AIPlayerEvents';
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
import { swarmDamage, swarmHostId } from '@/utils/gameplay/battlearmor/swarm';
import { isActivationComplete } from '@/utils/gameplay/gameSessionActivation';
import { declarePhysicalAttack } from '@/utils/gameplay/gameSessionPhysical';
import { isSmallUnit } from '@/utils/gameplay/infantry/identity';
import { physicalAttackDeclarationsForTurn } from '@/utils/gameplay/physicalAttacks';
import { carriedPhysicalWeapons } from '@/utils/gameplay/physicalAttacks/carriedWeapons';
import { gasAttackTypes } from '@/utils/gameplay/physicalAttacks/gasAttack';
import {
  isAdjacentEnemy,
  isEarlyPhysical,
  movementAttack,
} from '@/utils/gameplay/physicalTiming';
import { mayGiveUnitOrder, giveUnitOrder } from '@/utils/gameplay/unitOrders';

import { rankAntiMekAttacks, smallUnitMeleeTypes } from './aiLegAttack';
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

/** The session after the attack, declared the way a player declares it. */
function declare(
  input: IAIPhysicalAttackTurn,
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
      pilotingSkill: input.pilotingByUnit.get(unit.id),
    }),
    attackerJumpMP: input.movementByUnit?.get(unit.id)?.jumpMP,
    ...(limb ? { limb } : {}),
    ...(twoHandedZweihander ? { twoHandedZweihander } : {}),
  });
}

/** The number the attack needs, or null when the rules refuse it. */
function toHitOf(
  input: IAIPhysicalAttackTurn,
  targetId: string,
  order: IPhysicalAttackOrder,
): number | null {
  const declared = declare(input, targetId, order)
    .events.slice(input.session.events.length)
    .find(({ type }) => type === GameEventType.PhysicalAttackDeclared);
  return declared
    ? (declared.payload as IPhysicalAttackDeclaredPayload).toHitNumber
    : null;
}

/**
 * The computer's physical attack, or null when the rules accept none. A
 * trial declaration asks the rules, so the two can never disagree.
 */
export function chooseAIPhysicalAttack(
  input: IAIPhysicalAttackTurn,
): IPhysicalAttackEvent | null {
  const { session, unit } = input;
  // A swarming squad lets go when it is leaving the battle or does no damage
  // (Princess.java:1844-1850; 1884 and 2019-2034). Its firing plans never
  // hold the order itself (FireControl.java:2696-2702).
  const hostId = swarmHostId(unit);
  if (
    hostId !== undefined &&
    (unit.isWithdrawing || unit.isRetreating || swarmDamage(unit) === 0)
  ) {
    return {
      type: GameEventType.PhysicalAttackDeclared,
      payload: {
        attackerId: unit.id,
        targetId: hostId,
        attackType: 'stop-swarm',
      },
    };
  }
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
        input.gunneryByUnit.get(unit.id) ?? 4,
      ),
      input.enemies,
      {
        attackTypes,
        weapons: carriedPhysicalWeapons(unit.criticalSlotManifest).map(
          ({ attackType }) => attackType,
        ),
        criticalSlots: unit.criticalSlotManifest,
        // Before shooting a charge or a jump attack costs this turn's volley.
        shootingStillAhead: early
          ? (input.weaponsByUnit.get(unit.id) ?? [])
          : undefined,
        attackerTonnage: input.tonnageByUnit?.get(unit.id),
        targetTonnages: input.tonnageByUnit,
        attackerQuirks: unit.unitQuirks,
        pilotingSkill: input.pilotingByUnit.get(unit.id),
        toHitFor: (targetId, order) => toHitOf(input, targetId, order),
      },
    );
  // A swarmed 'Mech brushes the squad off before anything else.
  const brushOff =
    unit.swarmedByUnitId === undefined ? null : choose(['brush-off']);
  if (brushOff) return brushOff;
  // Infantry's melee attacks are on the unit in its hex.
  return choose(
    unit.combatState?.kind === 'squad' || unit.combatState?.kind === 'platoon'
      ? [
          ...gasAttackTypes(unit.abilities),
          ...rankAntiMekAttacks({
            unit,
            enemies: input.enemies.flatMap(
              ({ unitId }) => session.currentState.units[unitId] ?? [],
            ),
            piloting: input.pilotingByUnit.get(unit.id),
            tonnageByUnit: input.tonnageByUnit,
            grid: input.grid,
          }),
        ]
      : (smallUnitMeleeTypes(unit) ??
          input.attackTypes ??
          (early ? [early] : undefined)),
  );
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
  if (isEarlyPhysical(state) || !mayGiveUnitOrder(session, unit.id, 'dodge')) {
    return false;
  }
  const threatened = Object.values(state.units).some(
    (enemy) =>
      // Platoons and squads have no melee attack to dodge.
      !isSmallUnit(enemy) &&
      isAdjacentEnemy(unit, enemy) &&
      (isActivationComplete(enemy)
        ? physicalAttackDeclarationsForTurn(events, state.turn, enemy.id).some(
            ({ targetId }) => targetId === unit.id,
          )
        : canUnitAct(enemy) && !enemy.isWithdrawing),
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
