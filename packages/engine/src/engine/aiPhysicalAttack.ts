import type { IPhysicalAttackEvent } from '@/simulation/ai/AIPlayerEvents';
import type {
  IAIPlayer,
  IPhysicalAttackOrder,
} from '@/simulation/ai/IAIPlayer';
import type { IAIUnitState, IWeapon } from '@/simulation/ai/types';
import type { IHexGrid } from '@/types/gameplay';
import type {
  IGameSession,
  IPhysicalAttackDeclaredPayload,
  IUnitGameState,
} from '@/types/gameplay/GameSessionInterfaces';
import type { PhysicalAttackType } from '@/utils/gameplay/physicalAttacks';

import { GameEventType } from '@/types/gameplay';
import { declarePhysicalAttack } from '@/utils/gameplay/gameSessionPhysical';
import { carriedPhysicalWeapons } from '@/utils/gameplay/physicalAttacks/carriedWeapons';
import {
  isEarlyPhysical,
  movementAttack,
} from '@/utils/gameplay/physicalTiming';

import { toAIUnitState } from './GameEngine.helpers';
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
    ...(limb ? { limb } : {}),
    ...(twoHandedZweihander ? { twoHandedZweihander } : {}),
  });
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
  return input.botPlayer.playPhysicalAttackPhase(
    toAIUnitState(
      unit,
      input.weaponsByUnit.get(unit.id) ?? [],
      input.gunneryByUnit.get(unit.id) ?? 4,
    ),
    input.enemies,
    {
      attackTypes: input.attackTypes ?? (early ? [early] : undefined),
      weapons: carriedPhysicalWeapons(unit.criticalSlotManifest).map(
        ({ attackType }) => attackType,
      ),
      attackerTonnage: input.tonnageByUnit?.get(unit.id),
      pilotingSkill: input.pilotingByUnit.get(unit.id),
      toHitFor: (targetId, order) => {
        const declared = declare(input, targetId, order)
          .events.slice(session.events.length)
          .find(({ type }) => type === GameEventType.PhysicalAttackDeclared);
        return declared
          ? (declared.payload as IPhysicalAttackDeclaredPayload).toHitNumber
          : null;
      },
    },
  );
}

/** Declare the computer's physical attack; the same session when it has none. */
export function declareAIPhysicalAttack(
  input: IAIPhysicalAttackTurn,
): IGameSession {
  const choice = chooseAIPhysicalAttack(input);
  return choice
    ? declare(input, choice.payload.targetId, choice.payload)
    : input.session;
}
