/**
 * What keeps a unit going at 70 or -50 degrees: a platoon's kit or sealed
 * hull (MegaMek 48fcb2f64 ConvInfantry.java:1209-1227) and a 'Mech's
 * heat-dissipating armor (HeatResolver.java:1365-1396, Mek.java:7220-7228).
 */

import { describe, expect, it } from '@jest/globals';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { IFullUnit } from '@/services/units/CanonicalUnitService';

import { airDoom } from '@/engine/adapters/CompendiumAdapter.air';
import {
  adaptInfantryConstruction,
  platoonTemperatures,
} from '@/engine/adapters/CompendiumAdapter.smallUnits';
import { gameUnitSchema } from '@/lib/events/replay/CombatLifecycleSharedSchemas';
import { computeHeatAccounting } from '@/simulation/runner/phases/postCombatHeatAccounting';
import {
  GameSide,
  type IEnvironmentalConditions,
  type IGameSession,
  type IGameUnit,
} from '@/types/gameplay';
import { airRefusal } from '@/types/unit/CombatUnitFamily';
import { infantryTemperatureProtection } from '@/utils/construction/infantry/nativeArmorKits';

import { DEFAULT_ENVIRONMENTAL_CONDITIONS } from '../environmentalModifiers';
import {
  advancePhase,
  createGameSession,
  resolveHeatPhase,
  rollInitiative,
  startGame,
} from '../gameSession';
import { createInfantryCombatStateFromUnit } from '../infantry/state';

function design(file: string): IFullUnit {
  const path = join(process.cwd(), 'public/data/units/infantry', file);
  return JSON.parse(readFileSync(path, 'utf8')) as IFullUnit;
}

const platoon = (file: string) =>
  adaptInfantryConstruction(design(file)).infantryInit;

describe('a platoon in extreme temperatures', () => {
  it.each([
    ['an ordinary foot platoon', 'foot-platoon-rifle.json', undefined],
    [
      'a tracked platoon in an ordinary kit',
      'clan-field-artillery-arrow-iv.json',
      undefined,
    ],
    ['a hostile environment suit', 'foot-platoon-laser-heavy-xct.json', 'both'],
  ])('%s', (_name, file, protection) => {
    expect(platoonTemperatures(design(file))).toBe(protection);
    const refused = (temperature: string) =>
      airRefusal(airDoom(design(file)), { temperature });
    expect(refused('normal')).toBeUndefined();
    if (protection) expect(refused('extreme_heat')).toBeUndefined();
    else {
      expect(refused('extreme_heat')).toMatch(/^cannot fight in extreme heat:/);
      expect(refused('extreme_cold')).toMatch(/^cannot fight in extreme cold:/);
    }
  });

  it.each([
    ['foot-platoon-rifle.json', undefined],
    ['foot-platoon-laser-heavy-xct.json', true],
  ])('%s is trained for hostile planets: %s', (file, xct) => {
    const init = platoon(file);

    expect(createInfantryCombatStateFromUnit(init).xct).toBe(xct);
    expect(gameUnitSchema.shape.infantryInit.unwrap().parse(init).isXct).toBe(
      xct,
    );
  });

  it.each([
    ['Heat Suit', false, false, 'heat'],
    ['Snowsuit', false, false, 'cold'],
    ['ISEnvironmentSuitMarine', false, false, 'both'],
    // A kit answers for itself, whatever the platoon rides in or is sealed as.
    ['Environment Suit, Light', true, true, undefined],
    [undefined, true, false, 'both'],
    ['None', false, true, 'both'],
  ])('kit %s, sealed %s, mechanized %s', (kit, sealed, mechanized, result) => {
    expect(infantryTemperatureProtection(kit, sealed, mechanized)).toBe(result);
  });

  it.each([
    ['extreme_heat', { cold: true }, true],
    ['extreme_cold', { cold: true }, false],
    ['extreme_heat', { heat: true }, false],
    ['extreme_cold', { heat: true }, true],
  ] as const)('in %s with a doom in %j', (temperature, doom, fights) => {
    const why = airRefusal(
      { temperatureDoom: { ...doom, why: 'no gear' } },
      { temperature },
    );
    expect(why === undefined).toBe(fights);
  });
});

const ARMOR = { head: 9, center_torso: 30, center_torso_rear: 10 };

function mek(overrides: Partial<IGameUnit>): IGameUnit {
  return {
    id: 'p1',
    name: 'p1',
    side: GameSide.Player,
    unitRef: 'p1',
    pilotRef: 'pilot-p1',
    gunnery: 4,
    piloting: 5,
    heatSinks: 2,
    armorByLocation: ARMOR,
    armorTypeByLocation: {
      head: 'Heat-Dissipating',
      center_torso: 'Heat-Dissipating',
      center_torso_rear: 'Heat-Dissipating',
    },
    ...overrides,
  };
}

/** A battle at the Heat Phase of a turn in `temperature`. */
function atHeatPhase(
  temperature: IEnvironmentalConditions['temperature'],
  overrides: Partial<IGameUnit>,
): IGameSession {
  let session = createGameSession(
    {
      mapRadius: 6,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
      environmentalConditions: {
        ...DEFAULT_ENVIRONMENTAL_CONDITIONS,
        temperature,
      },
    },
    [mek(overrides), mek({ id: 'o1', side: GameSide.Opponent })],
  );
  session = rollInitiative(
    startGame(session, GameSide.Player),
    GameSide.Player,
    () => 3,
  );
  // Movement, weapon attack, physical attack, heat.
  for (let step = 0; step < 4; step++) session = advancePhase(session);
  return session;
}

describe('heat-dissipating armor', () => {
  // On a fire hex (5 heat) with 2 heat sinks, after one Heat Phase.
  it.each<
    [
      string,
      IEnvironmentalConditions['temperature'],
      Partial<IGameUnit>,
      number,
    ]
  >([
    ['halves the fire and the hot air', 'extreme_heat', {}, 1],
    ['halves the fire', 'normal', {}, 0],
    ['leaves the cold as it is', 'extreme_cold', {}, 0],
    [
      'does nothing with one location bare',
      'extreme_heat',
      { armorByLocation: { ...ARMOR, head: 0 } },
      5,
    ],
    [
      'is what a standard armored unit lacks',
      'extreme_heat',
      { armorTypeByLocation: undefined },
      5,
    ],
  ])('%s', (_name, temperature, overrides, heat) => {
    const session = atHeatPhase(temperature, overrides);

    const resolved = resolveHeatPhase(session, undefined, {
      getEnvironmentHeatEffect: () => 5,
    });
    expect(resolved.currentState.units.p1.heat).toBe(heat);
  });

  it('halves the hot air in the simulator too', () => {
    const { p1 } = atHeatPhase('extreme_heat', {}).currentState.units;
    const account = (unit: typeof p1) =>
      computeHeatAccounting({
        unit,
        unitId: 'p1',
        environmentalConditions: {
          ...DEFAULT_ENVIRONMENTAL_CONDITIONS,
          temperature: 'extreme_heat',
        },
      }).environmentalModifier;

    expect(account(p1)).toBe(-1);
    expect(account({ ...p1, armorTypeByLocation: undefined })).toBe(-2);
  });
});
