/**
 * Heavy rain and strong wind on a 'Mech's piloting rolls, the All Weather
 * ability and the Environmental Specialist's relief (MegaMek 48fcb2f64
 * Entity.java:8988-9062, PlanetaryConditions.java:353-410).
 */
import type {
  IEnvironmentalConditions,
  IGameUnit,
  IPSRResolvedPayload,
} from '@/types/gameplay';

import { resolveRunnerPSRs } from '@/simulation/runner/phases/psrEdgeRerolls';
import { createRunnerOpening } from '@/simulation/runner/SimulationRunnerOpening';
import {
  createInitialState,
  synthesizeGameUnits,
} from '@/simulation/runner/SimulationRunnerState';
import { GameEventType } from '@/types/gameplay';
import { createDamagePSR } from '@/utils/gameplay/pilotingSkillRolls';
import { projectStandUpPsr } from '@/utils/gameplay/standUpRules';

import { catalogBattle } from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';

const CLEAR: IEnvironmentalConditions = {
  light: 'daylight',
  precipitation: 'none',
  fog: 'none',
  blowingSand: false,
  wind: 'none',
  gravity: 1,
  atmosphere: 'standard',
  temperature: 'normal',
};
const RAIN = { ...CLEAR, precipitation: 'heavy_rain' as const };
const GALE = { ...CLEAR, wind: 'strong' as const };
const STORM = { ...RAIN, wind: 'strong' as const };

const allWeather = { abilities: ['allweather'] };
const specialist = (designatedEnvironment: string) => ({
  abilities: ['env_specialist'],
  designatedEnvironment,
});

function battle(
  conditions: IEnvironmentalConditions | undefined,
  targetPilot: Partial<IGameUnit> = {},
) {
  return catalogBattle(ATLAS, 3, undefined, [], { conditions, targetPilot });
}

/** The 20-damage roll after one AC/20 hit on the side armor. */
function damageTarget(
  conditions: IEnvironmentalConditions | undefined,
  targetPilot: Partial<IGameUnit> = {},
): number {
  const { attacker, fire, session, nextWeaponPhase } = battle(
    conditions,
    targetPilot,
  );
  const cannon = attacker.weapons.find((w) => /AC\/20/i.test(w.name));
  if (!cannon) throw new Error('No AC/20');
  fire([cannon.id], [6, 6, 3, 3]);
  // The roll is made in the End phase.
  nextWeaponPhase();
  const { events } = session.getSession();
  const check = events.find((event) => event.type === GameEventType.PSRResolved)
    ?.payload as IPSRResolvedPayload;
  return check.targetNumber as number;
}

describe('weather on a piloting roll', () => {
  const dry = () => damageTarget(undefined);

  it.each([
    ['clear conditions', CLEAR, {}, 0],
    ['heavy rain', RAIN, {}, 1],
    ['light rain', { ...CLEAR, precipitation: 'light_rain' as const }, {}, 0],
    [
      'snow, of no stated depth',
      { ...CLEAR, precipitation: 'snow' as const },
      {},
      0,
    ],
    ['a strong wind', GALE, {}, 1],
    ['a moderate wind', { ...CLEAR, wind: 'moderate' as const }, {}, 0],
    ['rain and wind', STORM, {}, 2],
    ['rain and wind with All Weather', STORM, allWeather, 0],
    ['rain for a rain specialist', RAIN, specialist('rain'), 0],
    ['wind for a wind specialist', GALE, specialist('wind'), 0],
    // The wind relief needs otherwise clear weather.
    ['rain and wind for a wind specialist', STORM, specialist('wind'), 2],
    ['rain for a fog specialist', RAIN, specialist('fog'), 1],
  ])('%s', (_name, conditions, pilot, penalty) => {
    expect(damageTarget(conditions, pilot)).toBe(dry() + penalty);
  });

  it('names the penalties in the preview of standing up', () => {
    const preview = (pilot: Partial<IGameUnit>) => {
      const { session, target } = battle(STORM, pilot);
      const unit = session.getSession().currentState.units[target.id];
      return projectStandUpPsr({
        grid: undefined,
        unitState: unit,
        unitPiloting: 5,
      }).modifierDetails;
    };
    expect(preview({})).toEqual(['Heavy rain +1', 'Strong wind +1']);
    expect(preview(specialist('rain'))).toEqual([
      'Heavy rain +1',
      'Environmental Specialist (Rain) -1',
      'Strong wind +1',
    ]);
  });

  it('applies in the simulator', () => {
    const roll = (environmentalConditions?: IEnvironmentalConditions) => {
      const config = {
        seed: 1,
        turnLimit: 1,
        unitCount: { player: 1, opponent: 1 },
        mapRadius: 8,
        ...(environmentalConditions ? { environmentalConditions } : {}),
      };
      const units = synthesizeGameUnits(config, undefined);
      const { state } = createRunnerOpening({
        config,
        units,
        initialState: createInitialState(config, undefined, units),
        seededHexTerrain: undefined,
        producerSeed: 1,
      });
      const unit = state.units['player-1'];
      return resolveRunnerPSRs({
        grid: undefined,
        unit,
        pendingPSRs: [createDamagePSR(unit.id)],
        componentDamage: unit.componentDamage!,
        pilotingSkill: 5,
        d6Roller: () => 3,
      }).results[0].modifiers.map(({ name }) => name);
    };
    expect(roll(RAIN).toSorted()).toEqual(
      [...roll(undefined), 'Heavy rain'].toSorted(),
    );
  });
});
