import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { IGameCreatedPayload, IGameUnit } from '@/types/gameplay';

import {
  DAMAGED_UNITS,
  isModifierApplied,
  NIGHT_BATTLE,
} from '@/constants/scenario/modifiers';
import {
  batteredCondition,
  withBatteredForce,
} from '@/constants/scenario/modifiers/batteredForce';
import { adaptInfantryConstruction } from '@/engine/adapters/CompendiumAdapter.smallUnits';
import { GameSide } from '@/types/gameplay';
import { campaignConditionSchema } from '@/types/gameplay/CampaignCondition';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  isPublishedBattleHistory,
  readBattleOpening,
} from '@/utils/gameplay/battleOpening';
import { createGameSession } from '@/utils/gameplay/gameSessionCore';

function platoonInit(file: string) {
  const path = join(process.cwd(), 'public/data/units/infantry', file);
  return adaptInfantryConstruction(JSON.parse(readFileSync(path, 'utf8')))
    .infantryInit;
}

const SEED = 4242;
const ARMOR = {
  head: 9,
  center_torso: 31,
  center_torso_rear: 10,
  left_arm: 17,
};
const STRUCTURE = { head: 3, center_torso: 21, left_arm: 11 };
const TOTAL = 67;

const unit = (id: string, side: GameSide): IGameUnit => ({
  id,
  name: id,
  side,
  unitRef: id,
  pilotRef: `pilot-${id}`,
  gunnery: 4,
  piloting: 5,
  armorByLocation: ARMOR,
  structureByLocation: STRUCTURE,
});

const infantryInit = platoonInit('foot-platoon-rifle.json');
const battleArmorInit = {
  squadSize: 3,
  armorPointsPerTrooper: 10,
  stealthKind: 'none',
} as const;

const sum = (values: Readonly<Record<string, number>>) =>
  Object.values(values).reduce((total, value) => total + value, 0);

/** The opening of a standalone battle whose two player units are battered. */
function batteredEvents() {
  const units = [
    unit('p1', GameSide.Player),
    unit('p2', GameSide.Player),
    unit('o1', GameSide.Opponent),
  ].map((entry) =>
    entry.side === GameSide.Player
      ? { ...entry, campaignCondition: batteredCondition(entry, SEED) }
      : entry,
  );
  return createGameSession(
    {
      mapRadius: 6,
      turnLimit: 30,
      victoryConditions: ['destruction'],
      optionalRules: [],
      seed: SEED,
    },
    units,
  ).events;
}

describe('Battered Force', () => {
  it('is a modifier a battle applies', () => {
    expect(isModifierApplied(DAMAGED_UNITS, 0)).toBe(true);
  });

  it('takes 10-30% of the armor and nothing else, the same for one seed', () => {
    const start = unit('p1', GameSide.Player);
    const taken = new Set<number>();
    for (let seed = 0; seed < 200; seed++) {
      const condition = batteredCondition(start, seed)!;
      expect(campaignConditionSchema.parse(condition)).toEqual(condition);
      expect(condition).toEqual({
        pilotWounds: 0,
        heat: 0,
        armor: expect.any(Object),
        structure: STRUCTURE,
        ammo: {},
      });
      const lost = TOTAL - sum(condition.armor);
      expect(lost).toBeGreaterThanOrEqual(Math.ceil(TOTAL * 0.1));
      expect(lost).toBeLessThanOrEqual(Math.floor(TOTAL * 0.3));
      expect(
        Math.min(...Object.values(condition.armor)),
      ).toBeGreaterThanOrEqual(0);
      taken.add(lost);
      expect(batteredCondition(start, seed)).toEqual(condition);
    }
    expect(taken.size).toBeGreaterThan(5);
  });

  const platoon = (): IGameUnit => ({
    ...unit('i1', GameSide.Player),
    unitType: UnitType.INFANTRY,
    armorByLocation: { platoon: 0 },
    structureByLocation: { platoon: 28 },
  });
  const squad = (): IGameUnit => ({
    ...unit('b1', GameSide.Player),
    unitType: UnitType.BATTLE_ARMOR,
    armorByLocation: { trooper_1: 10, trooper_2: 10, trooper_3: 10 },
    structureByLocation: { trooper_1: 1, trooper_2: 1, trooper_3: 1 },
  });

  it('takes 10-30% of the troopers of a platoon, never all', () => {
    for (let seed = 0; seed < 50; seed++) {
      const condition = batteredCondition(platoon(), seed)!;
      expect(condition.armor).toEqual({ platoon: 0 });
      expect(condition.structure.platoon).toBeGreaterThanOrEqual(28 - 8);
      expect(condition.structure.platoon).toBeLessThanOrEqual(28 - 3);
    }
  });

  it('takes suit armor from battle armor and no trooper', () => {
    for (let seed = 0; seed < 50; seed++) {
      const condition = batteredCondition(squad(), seed)!;
      expect(condition.structure).toEqual(squad().structureByLocation);
      expect(30 - sum(condition.armor)).toBeGreaterThanOrEqual(3);
      expect(30 - sum(condition.armor)).toBeLessThanOrEqual(9);
    }
  });

  it('leaves a ProtoMech, which no launch fields, whole', () => {
    expect(
      batteredCondition(
        { ...unit('p1', GameSide.Player), unitType: UnitType.PROTOMECH },
        SEED,
      ),
    ).toBeUndefined();
  });

  it.each([
    ['damaged', true],
    // Battles recorded before platoons and squads could be damaged.
    ['whole', false],
  ])('publishes an opening with small units %s', (_name, damaged) => {
    const units = [unit('p1', GameSide.Player), platoon(), squad()].map(
      (entry) =>
        damaged || !entry.unitType
          ? { ...entry, campaignCondition: batteredCondition(entry, SEED) }
          : entry,
    );
    const opening = createGameSession(
      {
        mapRadius: 6,
        turnLimit: 30,
        victoryConditions: ['destruction'],
        optionalRules: [],
        seed: SEED,
      },
      [...units, unit('o1', GameSide.Opponent)].map((entry) => ({
        ...entry,
        ...(entry.unitType === UnitType.INFANTRY && { infantryInit }),
        ...(entry.unitType === UnitType.BATTLE_ARMOR && { battleArmorInit }),
      })),
    ).events;

    expect(isPublishedBattleHistory(opening[0].gameId, opening)).toBe(true);
  });

  it('hands back the very same units when the battle does not have it', () => {
    const units = [unit('p1', GameSide.Player)];
    expect(withBatteredForce([NIGHT_BATTLE], units, [], SEED)).toBe(units);
  });

  it('can be saved to the replay library', () => {
    const events = batteredEvents();
    expect(isPublishedBattleHistory(events[0].gameId, events)).toBe(true);
  });

  type Forged = {
    -readonly [K in keyof IGameUnit]: IGameUnit[K];
  }[];
  it.each<[string, (units: Forged) => void]>([
    [
      'other damage',
      (units) => {
        const armor = { ...units[0].campaignCondition!.armor, head: 0 };
        units[0].campaignCondition = { ...units[0].campaignCondition!, armor };
      },
    ],
    [
      'damage of another seed',
      (units) => {
        units[0].campaignCondition = batteredCondition(units[0], SEED + 1);
      },
    ],
    [
      'a damaged opponent',
      (units) => {
        units[2].campaignCondition = batteredCondition(units[2], SEED);
      },
    ],
    [
      'one player unit left whole',
      (units) => {
        delete units[1].campaignCondition;
      },
    ],
    [
      'a wounded pilot',
      (units) => {
        units[0].campaignCondition = {
          ...units[0].campaignCondition!,
          pilotWounds: 1,
        };
      },
    ],
    [
      'lost structure',
      (units) => {
        units[0].campaignCondition = {
          ...units[0].campaignCondition!,
          structure: { ...STRUCTURE, head: 1 },
        };
      },
    ],
    [
      'an engine hit',
      (units) => {
        units[0].campaignCondition = {
          ...units[0].campaignCondition!,
          criticalHits: [
            {
              location: 'center_torso',
              slotIndex: 0,
              componentType: 'engine',
              componentName: 'Engine',
              effect: 'Engine hit',
              destroyed: true,
            },
          ],
        };
      },
    ],
  ])('refuses %s', (_name, forge) => {
    const events = batteredEvents();
    const payload = JSON.parse(
      JSON.stringify(events[0].payload),
    ) as IGameCreatedPayload;
    forge(payload.units as Forged);
    // The opening itself reads, so it is the admission guard that refuses it.
    expect(() => readBattleOpening(payload)).not.toThrow();
    expect(
      isPublishedBattleHistory(events[0].gameId, [{ ...events[0], payload }]),
    ).toBe(false);
  });
});
