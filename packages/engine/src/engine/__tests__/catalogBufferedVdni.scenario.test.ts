/**
 * Buffered VDNI in a player's battle and in the simulator: a hit that scores a
 * critical slot hit wounds the pilot on 8+, one roll for each slot (MegaMek
 * 48fcb2f64 TWGameManager.java:20830-20855).
 */
import type { IGameEvent, IGameUnit, IPilotHitPayload } from '@/types/gameplay';

import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SeededRandom } from '@/simulation/core';
import { runWeaponAttackForUnit } from '@/simulation/runner/__tests__/unitWeaponFire';
import { createWeaponAttackManifestResolver } from '@/simulation/runner/phases/weaponAttackManifest';
import { GameEventType } from '@/types/gameplay';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';

import { toAIUnitState } from '../GameEngine.helpers';
import {
  catalogBattle,
  readCatalogUnit,
  type CatalogUnitFile,
} from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';

/** An Atlas with no armor on its centre torso, so a hit reaches structure. */
function bareChest(): CatalogUnitFile {
  const atlas = readCatalogUnit(ATLAS);
  const armor = atlas.armor as unknown as {
    allocation: Record<string, unknown>;
  };
  return {
    ...atlas,
    armor: {
      ...armor,
      allocation: { ...armor.allocation, CENTER_TORSO: { front: 0, rear: 0 } },
    },
  } as unknown as CatalogUnitFile;
}

/** A player's battle takes each die of its damage rolls from two draws. */
const drawn = (dice: readonly number[]) => dice.flatMap((die) => [die, die]);

/** Critical roll of 8 (one hit), the first slot, then `after`. */
const oneCritical = (after: readonly number[]) => [4, 4, 1, 1, ...after];
/** Feedback roll of 8, then the pilot stays awake. */
const WOUND = [4, 4, 6, 6];

const HIT = [6, 6];
/** Hit location 7: centre torso. */
const CHEST = [3, 4];
/** Hit location 2: a critical check on the centre torso, through armor. */
const THROUGH_ARMOR = [1, 1];

function laserShot(
  target: CatalogUnitFile | string,
  targetPilot: Partial<IGameUnit>,
) {
  const battle = catalogBattle(ATLAS, 3, target, [], { targetPilot });
  const laser = battle.attacker.weapons.find((w) =>
    /medium laser/i.test(w.name),
  );
  if (!laser) throw new Error('No medium laser');
  return { battle, laser };
}

const pilotHits = (events: readonly IGameEvent[]): IPilotHitPayload[] =>
  events
    .filter((event) => event.type === GameEventType.PilotHit)
    .map((event) => event.payload as IPilotHitPayload);

function played(
  target: CatalogUnitFile | string,
  abilities: readonly string[],
  dice: readonly number[],
) {
  const { battle, laser } = laserShot(target, { abilities: [...abilities] });
  const { events, diceDrawn } = battle.fire([laser.id], dice);
  return { events: [...events], diceDrawn };
}

/** The same shot fired by the simulator, one draw for each die. */
function simulated(
  target: CatalogUnitFile | string,
  abilities: readonly string[],
  dice: readonly number[],
) {
  const { battle, laser } = laserShot(target, { abilities: [...abilities] });
  const live = battle.session.getSession();
  const { units } = live.currentState;
  const events: IGameEvent[] = [];
  const shooter = new BotPlayer(new SeededRandom(1));
  shooter.playAttackPhase = () => ({
    type: GameEventType.AttackDeclared,
    payload: {
      attackerId: 'attacker',
      targetId: 'target',
      weapons: [laser.id],
    },
  });
  const queue = [...dice];
  let diceDrawn = 0;
  runWeaponAttackForUnit({
    unitId: 'attacker',
    events,
    gameId: live.id,
    grid: createRecoveredGridFromSession(live),
    currentState: live.currentState,
    botPlayer: shooter,
    allAIUnits: [toAIUnitState(units.attacker, battle.attacker.weapons, 4)],
    d6Roller: () => {
      diceDrawn += 1;
      return queue.shift() ?? 3;
    },
    weaponsByUnit: new Map([['attacker', battle.attacker.weapons]]),
    getOrSeedManifest: createWeaponAttackManifestResolver(new Map()),
  });
  return { events, diceDrawn };
}

describe.each([
  ['a player battle', played, drawn],
  ['the simulator', simulated, (dice: readonly number[]) => [...dice]],
])('buffered VDNI feedback in %s', (_name, fire, damageDice) => {
  const shot = (location: readonly number[], rest: readonly number[]) => [
    ...HIT,
    ...location,
    ...damageDice(rest),
  ];

  it.each([
    ['structure damage', bareChest(), CHEST],
    ['a hit through armor', ATLAS, THROUGH_ARMOR],
  ])('wounds for the critical of %s', (_case, target, location) => {
    const { events } = fire(
      target,
      ['bvdni'],
      shot(location, oneCritical(WOUND)),
    );
    expect(pilotHits(events)).toEqual([
      expect.objectContaining({
        unitId: 'target',
        source: 'neural_feedback',
        wounds: 1,
        totalWounds: 1,
      }),
    ]);
  });

  it('rolls for each of two slots hit', () => {
    // Critical roll of 10, two slots, then two feedback rolls.
    const { events } = fire(
      bareChest(),
      ['bvdni'],
      shot(CHEST, [5, 5, 1, 1, 1, 2, ...WOUND, ...WOUND]),
    );
    expect(pilotHits(events)).toHaveLength(2);
  });

  it('rolls nothing without a critical', () => {
    const dice = shot(CHEST, [3, 3, ...WOUND]);
    const buffered = fire(bareChest(), ['bvdni'], dice);
    expect(pilotHits(buffered.events)).toEqual([]);
    expect(buffered.diceDrawn).toBe(fire(bareChest(), [], dice).diceDrawn);
  });

  it.each([
    ['a pain shunt', ['bvdni', 'artificial_pain_shunt']],
    ['no implant', []],
  ])('draws no feedback die with %s', (_case, abilities) => {
    const dice = shot(CHEST, oneCritical(WOUND));
    const result = fire(bareChest(), abilities, dice);
    const plain = fire(bareChest(), [], dice);
    expect(pilotHits(result.events)).toEqual([]);
    expect(result.diceDrawn).toBe(plain.diceDrawn);
  });
});

/** A Dasher with no armor on its right torso: one medium laser takes it off. */
function bareSide(): CatalogUnitFile {
  const dasher = readCatalogUnit(
    'battlemechs/3-succession-wars/advanced/Dasher A',
  );
  const armor = dasher.armor as unknown as {
    allocation: Record<string, unknown>;
  };
  return {
    ...dasher,
    armor: {
      ...armor,
      allocation: { ...armor.allocation, RIGHT_TORSO: { front: 0, rear: 0 } },
    },
  } as unknown as CatalogUnitFile;
}

describe.each([
  ['a player battle', played, drawn],
  ['the simulator', simulated, (dice: readonly number[]) => [...dice]],
])(
  'buffered VDNI and a side torso that goes in %s',
  (_name, fire, damageDice) => {
    // Hit location 6 is the right torso, which holds two slots of the XL engine.
    it('does not roll for the engine slots lost with it', () => {
      const { events } = fire(
        bareSide(),
        ['bvdni'],
        [...HIT, 3, 3, ...damageDice(WOUND)],
      );
      expect(
        events.filter(({ type }) => type === GameEventType.LocationDestroyed),
      ).not.toEqual([]);
      expect(pilotHits(events)).toEqual([]);
    });
  },
);

describe('buffered VDNI and two critical checks from one hit', () => {
  // The simulator rolls the structure critical and its feedback before the
  // check through armor.
  it('rolls for each in the simulator', () => {
    const { events } = simulated(
      bareChest(),
      ['bvdni'],
      [
        ...HIT,
        ...THROUGH_ARMOR,
        ...oneCritical(WOUND),
        ...[4, 4, 1, 2],
        ...WOUND,
      ],
    );
    expect(pilotHits(events)).toHaveLength(2);
    expect(pilotHits(events).at(-1)).toMatchObject({ totalWounds: 2 });
  });
});
