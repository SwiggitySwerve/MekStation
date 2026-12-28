/**
 * AI and simulation are action producers. Only resolveCampaignAction may
 * advance the authoritative state. No persistence or outcome subscribers.
 */
import { abandonsUnit } from '@/engine/aiAbandon';
import { weaponFireModesOf } from '@/engine/aiAttackDeclaration';
import { chooseAIBombing } from '@/engine/aiBombing';
import { chooseAIFlight } from '@/engine/aiFlight';
import { giveGearOrder } from '@/engine/aiGearOrders';
import { holdsFireToLeave } from '@/engine/aiHoldFire';
import {
  chooseAIMovement,
  planAuthoritativeAIMovement,
} from '@/engine/aiMovementPlanning';
import {
  chooseAIPhysicalAttack,
  shouldAIDodge,
} from '@/engine/aiPhysicalAttack';
import { chooseAIShakeOffOrder } from '@/engine/aiShakeOffSwarm';
import { chooseAIUnload } from '@/engine/aiUnload';
import { withRetreats } from '@/engine/GameEngine.retreat';
import {
  buildEnemyAIUnits,
  chooseInteractiveAntiMekOrder,
  chooseInteractiveGearOrders,
  chooseInteractiveShelterFire,
  chooseInteractiveWeaponAttack,
} from '@/engine/InteractiveSession.ai';
import { buildInteractiveSessionUnitMaps } from '@/engine/InteractiveSession.setup';
import {
  campaignActivation,
  type CampaignAction,
} from '@/lib/campaign/battle/campaignAction';
import { deriveBattleSeed } from '@/lib/campaign/fastForward/deriveBattleSeed';
import { plannedShotOrders } from '@/simulation/ai/AISwitchedGear';
import { shouldClearRotaryJams } from '@/simulation/ai/AIUnitOrders';
import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { MAX_TURNS } from '@/simulation/runner/SimulationRunnerConstants';
import {
  GamePhase,
  GameStatus,
  MovementType,
  type IGameSession,
  type IHexCoordinate,
  type IRetreatTriggeredPayload,
} from '@/types/gameplay';
import { isInFlight } from '@/utils/gameplay/aerospace/flightStatus';
import { opposingSide } from '@/utils/gameplay/morale/moraleShift';
import { gridWithUnitOccupants } from '@/utils/gameplay/movement/occupancy';
import { resolveRuntimeMovementCapability } from '@/utils/gameplay/movement/runtimeCapability';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';
import { mayGiveUnitOrder } from '@/utils/gameplay/unitOrders';
import { mayOrderTurretJamCleared } from '@/utils/gameplay/vehicleTurretLifecycle';
import {
  clearableWeaponJams,
  mayOrderWeaponJamCleared,
} from '@/utils/gameplay/vehicleWeaponJam';
import { viewerKnownSessionUnits } from '@/utils/gameplay/viewerVisibility';
import { entryAt } from '@/utils/indexed';

import {
  CampaignActionRefused,
  type ICampaignBattle,
  resolveCampaignAction,
} from './campaignBattle';

/** What a unit that does not fire does instead (`lockHeldFire`). */
function clearedJam(
  session: IGameSession,
  unitId: string,
): CampaignAction | undefined {
  if (mayOrderTurretJamCleared(session, unitId))
    return { kind: 'ClearTurretJam', unitId };
  const weaponId = clearableWeaponJams(
    entryAt(session.currentState.units, unitId),
  ).find((id) => mayOrderWeaponJamCleared(session, unitId, id));
  return weaponId ? { kind: 'ClearWeaponJam', unitId, weaponId } : undefined;
}

export function chooseCampaignAction(battle: ICampaignBattle): CampaignAction {
  const { session, deployment } = battle;
  const unitId = campaignActivation(session);
  const winner = pendingInitiativeWinner(session);
  if (winner) return { kind: 'AdvancePhase', firstMover: opposingSide(winner) };
  if (!unitId) return { kind: 'AdvancePhase' };
  const { phase, units } = session.currentState;
  const unit = entryAt(units, unitId);
  const pass = { kind: 'Pass', unitId } as const;
  const side = unit.side;
  const { seed } = session.config;
  if (seed == null || !side) throw new Error('Missing seeded activation');
  // Choice draws have one substream per accepted boundary. A preview or a
  // refused proposal cannot advance either the next choice or combat dice.
  const random = new SeededRandom(
    deriveBattleSeed(seed, 'choice:' + battle.commands.length),
  );
  const botPlayer = new BotPlayer(random);
  const grid = createRecoveredGridFromSession(session);
  const maps = buildInteractiveSessionUnitMaps(
    deployment.playerAdapted,
    deployment.opponentAdapted,
    session.units,
  );
  const context = { ...maps, side, getSession: () => session, grid, botPlayer };
  const gunnery = unit.gunnery ?? maps.gunneryByUnit.get(unitId);
  if (gunnery === undefined) throw new Error('Missing campaign pilot');
  // A crippled unit is told to withdraw first; its turn goes on after that.
  const [order] = withRetreats(session, botPlayer, [unitId]).events.slice(
    session.events.length,
  );
  if (order) {
    const { edge } = order.payload as IRetreatTriggeredPayload;
    return { kind: 'Withdraw', unitId, edge };
  }
  if (abandonsUnit(session, unitId, { ...maps, grid }))
    return { kind: 'Eject', unitId };
  if (phase === GamePhase.Movement) {
    const orders = chooseAIFlight(session, unitId, grid);
    if (orders) return { kind: 'Fly', unitId, orders };
    // A pass flies the aircraft straight on.
    if (isInFlight(unit)) return pass;
    if (
      shouldClearRotaryJams(unit, maps.weaponsByUnit.get(unitId) ?? []) &&
      mayGiveUnitOrder(session, unitId, 'clear-jam')
    )
      return { kind: 'UnitOrder', unitId, order: 'clear-jam' };
    const raw = maps.movementByUnit.get(unitId);
    if (!raw) throw new Error('Missing campaign movement profile');
    const turn = {
      session,
      unitId,
      unit,
      ...maps,
      botPlayer,
      grid: gridWithUnitOccupants(
        grid,
        units,
        unit,
        maps.movementByUnit,
        session.currentState,
      ),
      capability: resolveRuntimeMovementCapability(unit, raw) ?? raw,
    };
    const proposal = chooseAIMovement(turn);
    const shakeOff = chooseAIShakeOffOrder(turn, proposal);
    if (shakeOff) {
      const { to, facing, path } = shakeOff;
      return {
        kind: 'Move',
        unitId,
        to,
        facing,
        movementType: MovementType.Run,
        ...(path ? { path: [...path] } : {}),
        shakeOffSwarm: true,
      };
    }
    const cargoAt = (to: IHexCoordinate) => {
      const cargo = chooseAIUnload(session, turn, to);
      return cargo && { cargo: { ...cargo, unitIds: [...cargo.unitIds] } };
    };
    if (!proposal) {
      // Who stays where it is may still let its infantry out.
      const { position: to, facing } = unit;
      const order = cargoAt(to);
      return order
        ? {
            kind: 'Move',
            unitId,
            to,
            facing,
            movementType: MovementType.Stationary,
            ...order,
          }
        : pass;
    }
    const { to, facing, movementType, backward, avoidsBuildings, avoidsIce } =
      proposal.payload;
    // The shortest way would lead through a wall or over ice.
    const { path } =
      avoidsBuildings || avoidsIce
        ? planAuthoritativeAIMovement({ ...turn, moveEvent: proposal })
        : {};
    return {
      kind: 'Move',
      unitId,
      to,
      facing,
      movementType,
      ...(backward ? { backward } : {}),
      ...(path ? { path: [...path] } : {}),
      ...cargoAt(to),
    };
  }
  // `chooseAIPhysicalAttack` holds the blows itself.
  if (
    phase !== GamePhase.PhysicalAttack &&
    holdsFireToLeave({ ...session, ...maps, grid }, unitId)
  )
    return clearedJam(session, unitId) ?? pass;
  if (phase === GamePhase.WeaponAttack) {
    const bombing = chooseAIBombing(
      session,
      unitId,
      viewerKnownSessionUnits(session, grid, unit.side),
    );
    if (bombing)
      return {
        kind: 'Bomb',
        ...bombing,
        drops: bombing.drops.map((drop) => ({ ...drop })),
      };
    // Battles saved before turns were taken one by one refuse a twist.
    // They also refuse a rate of fire and an aim, so those guns fire plainly.
    const composed = session.currentState.sequencedTurns === true;
    const proposal = chooseInteractiveWeaponAttack(context, unit, {
      canTwist: composed,
    });
    const antiMek = chooseInteractiveAntiMekOrder(context, unit, proposal);
    if (antiMek) return { kind: 'Physical', attackerId: unitId, ...antiMek };
    const shelling = chooseInteractiveShelterFire(context, unit, proposal, {
      canTwist: composed,
    });
    // One order to a step; the shots are chosen anew after each.
    const order = (
      shelling
        ? plannedShotOrders(shelling.turns)
        : chooseInteractiveGearOrders(context, unit, proposal)
    ).find((gear) => giveGearOrder(session, unitId, gear) !== session);
    if (order) return { ...order, unitId };
    if (shelling) {
      const { hex, weaponIds: guns, ...shot } = shelling.order;
      return {
        kind: 'HexAttack',
        ...shot,
        hex: { ...hex },
        weaponIds: [...guns],
      };
    }
    if (!proposal) return clearedJam(session, unitId) ?? pass;
    const {
      targetId,
      weapons: weaponIds,
      secondaryFacing,
      frontTurretFacing,
    } = proposal.payload;
    const modesByWeaponId = weaponFireModesOf(proposal.payload);
    const aimedLocation = proposal.payload.aimedLocations?.[targetId];
    // The computer calls a direction, never the bare cost of one.
    const calledShots = proposal.payload.calledShots as
      | Extract<CampaignAction, { kind: 'Attack' }>['calledShots']
      | undefined;
    return {
      kind: 'Attack',
      attackerId: unitId,
      targetId,
      weaponIds: [...weaponIds],
      ...(composed && Object.keys(modesByWeaponId).length > 0
        ? { modesByWeaponId }
        : {}),
      ...(composed && aimedLocation ? { aimedLocation } : {}),
      ...(composed && calledShots ? { calledShots } : {}),
      ...(secondaryFacing !== undefined ? { secondaryFacing } : {}),
      ...(frontTurretFacing !== undefined ? { frontTurretFacing } : {}),
    };
  }
  const turn = {
    ...context,
    session,
    unit,
    enemies: buildEnemyAIUnits(context, side),
  };
  const proposal = chooseAIPhysicalAttack(turn);
  if (shouldAIDodge(turn, proposal))
    return { kind: 'UnitOrder', unitId, order: 'dodge' };
  if (!proposal) return pass;
  const { targetId, attackType, limb, twoHandedZweihander } = proposal.payload;
  return {
    kind: 'Physical',
    attackerId: unitId,
    targetId,
    attackType,
    ...(limb ? { limb } : {}),
    ...(twoHandedZweihander ? { twoHandedZweihander } : {}),
  };
}

export function stepCampaignAutomation(
  battle: ICampaignBattle,
): ICampaignBattle {
  const action = chooseCampaignAction(battle);
  try {
    return resolveCampaignAction(battle, action);
  } catch (error) {
    const unitId = campaignActivation(battle.session);
    if (
      !(error instanceof CampaignActionRefused) ||
      !unitId ||
      action.kind === 'Pass'
    )
      throw error;
    // A planner may suggest an illegal shot or route. Passing is itself a
    // validated command and is what the accepted action history will say.
    return resolveCampaignAction(battle, { kind: 'Pass', unitId });
  }
}

export function playCampaignBattle(battle: ICampaignBattle): ICampaignBattle {
  // For an open-ended fight the simulation budget is a save point, never
  // a new victory condition. A stalemate remains active and resumable.
  const checkpoint =
    battle.session.config.turnLimit === 0
      ? battle.session.currentState.turn + MAX_TURNS
      : Infinity;
  while (
    battle.session.currentState.status === GameStatus.Active &&
    battle.session.currentState.turn < checkpoint
  ) {
    battle = stepCampaignAutomation(battle);
  }
  return battle;
}
