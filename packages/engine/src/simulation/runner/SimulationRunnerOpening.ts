/**
 * The runner's GameCreated opening and the state it plays from.
 */
import type {
  IGameCreatedPayload,
  IGameState,
  IGameUnit,
  IHexTerrain,
} from '@/types/gameplay';

import { RECORDED_BATTLE_RELEASE } from '@/types/gameplay/ReplayFidelityVersion';
import {
  openingVersion,
  readBattleOpening,
} from '@/utils/gameplay/battleOpening';
import { withBattleCoreUnitRules } from '@/utils/gameplay/coreUnitRules';
import { seedCoreElectronics } from '@/utils/gameplay/electronicWarfare/coreElectronics';
import { seedGhostTargetsRule } from '@/utils/gameplay/electronicWarfare/ghostTargets';
import { seedEcmLineRule } from '@/utils/gameplay/electronicWarfare/lineRule';
import { seedProbeWoodsRule } from '@/utils/gameplay/electronicWarfare/probeWoodsRule';
import { seedCrippleVictory } from '@/utils/gameplay/objectives/crippleVictory';
import { seedRetreatVictory } from '@/utils/gameplay/objectives/retreatCondition';
import { withBattleConditions } from '@/utils/gameplay/pilotingSkillRolls/weatherModifiers';
import {
  searchlightOpening,
  withSearchlights,
} from '@/utils/gameplay/searchlights';
import { badAirOpening } from '@/utils/gameplay/thinAir';
import { seedTorsoLoss, TORSO_LOSS_OPENING } from '@/utils/gameplay/torsoLoss';
import { seedTurnLimitByDamage } from '@/utils/gameplay/turnLimitOutcome';

import type { ISimulationConfig } from '../core/types';

import { simulationBattleConfig } from '../simulationBattleConfig';

export interface IRunnerOpeningInput {
  readonly config: ISimulationConfig;
  readonly units: readonly IGameUnit[];
  readonly initialState: IGameState;
  readonly seededHexTerrain: readonly IHexTerrain[] | undefined;
  /** The seed of the runner's own SeededRandom. */
  readonly producerSeed: number;
}

/** Use the producer's actual stream and the scenario seed as a cross-check. */
export function createRunnerOpening({
  config,
  units,
  initialState,
  seededHexTerrain,
  producerSeed,
}: IRunnerOpeningInput): {
  readonly opening: IGameCreatedPayload;
  readonly state: IGameState;
} {
  const battleConfig = simulationBattleConfig(config, producerSeed);
  const opening = readBattleOpening({
    config: battleConfig,
    units,
    ...searchlightOpening(config),
    ...badAirOpening(config),
    ...TORSO_LOSS_OPENING,
    minesMetOnTheWay: true,
    replayFidelityVersion: openingVersion(RECORDED_BATTLE_RELEASE.writer, {
      config: battleConfig,
      hexTerrain: seededHexTerrain,
    }),
    // This log has no PhaseChanged or lock events; the fold must be told.
    directResolution: true,
    ...(seededHexTerrain ? { hexTerrain: seededHexTerrain } : {}),
    // Stamp the placed
    // objective markers so the event log fully replays
    // objective state. Omitted for markerless runs.
    ...(initialState.objectives !== undefined &&
    Object.keys(initialState.objectives).length > 0
      ? { objectives: initialState.objectives }
      : {}),
    ...(initialState.c3Network !== undefined &&
    initialState.c3Network.networks.length > 0
      ? { c3Network: initialState.c3Network }
      : {}),
  });
  // Play on the verified recorded values, as the GameCreated fold does.
  const state = {
    ...initialState,
    ...seedTorsoLoss(opening),
    minesMetOnTheWay: true as const,
    units: withBattleCoreUnitRules(
      withBattleConditions(
        withSearchlights(initialState.units, opening),
        opening.config.environmentalConditions,
        opening.badAirGetsIn,
      ),
      opening.config.optionalRules,
    ),
    rangedRules: opening.config.houseRules!.values,
    ...seedCrippleVictory(opening.config.victoryConditions, initialState.units),
    ...seedRetreatVictory(opening.config.victoryConditions),
    ...seedTurnLimitByDamage(opening.config.optionalRules, initialState.units),
    ...seedEcmLineRule(opening.config.optionalRules),
    ...seedCoreElectronics(opening.config.optionalRules),
    ...seedProbeWoodsRule(opening.config.optionalRules),
    ...seedGhostTargetsRule(opening.config.optionalRules),
  };
  return { opening, state };
}
