import {
  GamePhase,
  GameStatus,
  type IGameCreatedPayload,
  type IGameEndedPayload,
  type IGameStartedPayload,
  type IGameState,
  type IUnitGameState,
} from '@/types/gameplay';
import { itemAt } from '@/utils/indexed';

import { withBattleFuel } from '../aerospace/fuel';
import { battleRuleEnabled } from '../battleOpening';
import { buildConservativeC3NetworkStateFromUnits } from '../c3Network';
import { withBattleCoreUnitRules } from '../coreUnitRules';
import { readBattleDeployment } from '../deployPlacement';
import { seedCoreElectronics } from '../electronicWarfare/coreElectronics';
import { seedGhostTargetsRule } from '../electronicWarfare/ghostTargets';
import { seedEcmLineRule } from '../electronicWarfare/lineRule';
import { seedProbeWoodsRule } from '../electronicWarfare/probeWoodsRule';
import { seedBattleMission } from '../objectives/battleMission';
import { seedCrippleVictory } from '../objectives/crippleVictory';
import { seedCustomVictory } from '../objectives/customCondition';
import { seedRetreatVictory } from '../objectives/retreatCondition';
import { withBattleConditions } from '../pilotingSkillRolls/weatherModifiers';
import { withBattleQuirks } from '../quirkModifiers/battleQuirks';
import { withSearchlights } from '../searchlights';
import { seedTorsoLoss } from '../torsoLoss';
import { seedTurnLimitByDamage } from '../turnLimitOutcome';
import { applyCarriedDamage } from './carriedDamage';
import { createInitialUnitState } from './initialization';
import { seatPassengers } from './passengerState';
import { holdReinforcements } from './reinforcementState';

/**
 * Seeds every GameCreated unit at the placement deployPlacementsFor
 * returns for it (the deploy hex and facing), then copies the payload's
 * objectives, ground objects, minefields and C3 network onto the state.
 */
export function applyGameCreated(
  state: IGameState,
  input: IGameCreatedPayload,
): IGameState {
  const units: Record<string, IUnitGameState> = {};
  const { payload, placements, campaignDeployment } =
    readBattleDeployment(input);

  payload.units.forEach((unit, index) => {
    const { position, facing } = itemAt(placements, index);
    const condition = campaignDeployment ? unit.campaignCondition : undefined;
    units[unit.id] = applyCarriedDamage(
      withBattleFuel(
        createInitialUnitState(
          withBattleQuirks(unit, payload.config?.optionalRules),
          position,
          facing,
          payload.config?.neuralInterfaceMode,
          condition,
        ),
        unit,
        payload.config?.optionalRules,
      ),
      condition,
      payload.wholeTorsoLoss,
    );
  });

  const automaticC3Network = buildConservativeC3NetworkStateFromUnits(units);

  const weathered = withBattleConditions(
    withSearchlights(units, payload),
    payload.config?.environmentalConditions,
    payload.badAirGetsIn,
  );

  return {
    ...state,
    ...(payload.directResolution ? { directResolution: true as const } : {}),
    ...seedTorsoLoss(payload),
    ...(payload.flightSight ? { flightSight: true as const } : {}),
    ...(payload.meleeDamageOnce ? { meleeDamageOnce: true as const } : {}),
    ...(payload.minesMetOnTheWay ? { minesMetOnTheWay: true as const } : {}),
    ...(payload.movementHeatWaits ? { movementHeatWaits: true as const } : {}),
    ...(battleRuleEnabled(payload, 'sequencedTurns')
      ? { sequencedTurns: true as const }
      : {}),
    ...(payload.config?.houseRules
      ? { rangedRules: payload.config.houseRules.values }
      : {}),
    ...seedCrippleVictory(payload.config?.victoryConditions, units),
    ...seedRetreatVictory(payload.config?.victoryConditions),
    ...seedCustomVictory(payload.config?.victoryConditions),
    ...seedBattleMission(payload.mission, units),
    ...seedTurnLimitByDamage(payload.config?.optionalRules, units),
    ...seedEcmLineRule(payload.config?.optionalRules),
    ...seedCoreElectronics(payload.config?.optionalRules),
    ...seedProbeWoodsRule(payload.config?.optionalRules),
    ...seedGhostTargetsRule(payload.config?.optionalRules),
    status: GameStatus.Setup,
    ...seatPassengers(
      payload.units,
      holdReinforcements(
        payload.units,
        withBattleCoreUnitRules(weathered, payload.config?.optionalRules),
      ),
    ),
    // Seed the objective map from
    // the GameCreated payload so the derived state carries objectives
    // from sequence 0. Absent → markerless (destruction-only) scenario.
    ...(payload.objectives !== undefined
      ? { objectives: { ...payload.objectives } }
      : {}),
    ...(payload.groundObjects !== undefined
      ? { groundObjects: { ...payload.groundObjects } }
      : {}),
    ...(payload.minefields !== undefined
      ? { minefields: { ...payload.minefields } }
      : {}),
    ...(payload.c3Network !== undefined || automaticC3Network !== undefined
      ? { c3Network: payload.c3Network ?? automaticC3Network }
      : {}),
  };
}

export function applyGameStarted(
  state: IGameState,
  payload: IGameStartedPayload,
): IGameState {
  return {
    ...state,
    status: GameStatus.Active,
    turn: 1,
    phase: GamePhase.Initiative,
    firstMover: state.sequencedTurns ? undefined : payload.firstSide,
    turnEvents: [],
  };
}

export function applyGameEnded(
  state: IGameState,
  payload: IGameEndedPayload,
): IGameState {
  return {
    ...state,
    status: GameStatus.Completed,
    result: {
      winner: payload.winner,
      reason: payload.reason,
    },
  };
}
