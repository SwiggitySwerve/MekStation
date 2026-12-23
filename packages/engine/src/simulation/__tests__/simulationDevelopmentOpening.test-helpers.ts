import type { IFullUnit } from '@/services/units/CanonicalUnitService';
import type {
  IGameCreatedPayload,
  IGameEvent,
  IGameState,
} from '@/types/gameplay';

import { GamePhase, GameSide } from '@/types/gameplay';

import type { ISimulationConfig } from '../core/types';

import atlas from '../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';
import { InvariantRunner } from '../invariants/InvariantRunner';
import { SimulationRunner } from '../runner/SimulationRunner';
import { type IHydratedUnitData } from '../runner/UnitHydration';

export const fullUnit = atlas as unknown as IFullUnit;
export const FLAGS = ['tacops_grappling'];

export function config(seed: number): ISimulationConfig {
  return {
    seed,
    turnLimit: 6,
    unitCount: { player: 2, opponent: 2 },
    mapRadius: 7,
    optionalRules: FLAGS,
  };
}

export function hydration(): ReadonlyMap<string, IHydratedUnitData> {
  const out = new Map<string, IHydratedUnitData>();
  for (const side of [GameSide.Player, GameSide.Opponent]) {
    for (let index = 1; index <= 2; index++) {
      const runnerUnitId = `${side}-${index}`;
      out.set(runnerUnitId, {
        runnerUnitId,
        side,
        position: { q: 0, r: 0 },
        fullUnit,
        gunnery: 4,
        piloting: 5,
      });
    }
  }
  return out;
}

export function run(seed: number, input: ISimulationConfig = config(seed)) {
  let endState: IGameState | undefined;
  const invariants = new InvariantRunner();
  invariants.register({
    name: 'observe-recorded-opening-state',
    description: 'Observe the runner state without changing the run',
    severity: 'warning',
    check: (state) => {
      if (state.phase === GamePhase.End) endState = state;
      return [];
    },
  });
  const result = new SimulationRunner(
    seed,
    invariants,
    undefined,
    undefined,
    undefined,
    hydration(),
  ).run(input);
  return { result, endState };
}
export const opening = (events: readonly IGameEvent[]) =>
  events[0].payload as IGameCreatedPayload;
