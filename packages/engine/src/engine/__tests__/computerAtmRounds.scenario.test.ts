/**
 * The computer loads an ATM for the distance by the feed order a player gives,
 * in a player's battle and in the simulator. The distances are those of a table
 * MegaMek has but its bot does not use; see `atmRoundsAt`.
 */
import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SeededRandom } from '@/simulation/core';
import {
  buildScenario,
  runPhase,
  SequenceRandom,
} from '@/simulation/runner/__tests__/weaponAttackIndirectFire.test-helpers';
import {
  GameEventType,
  GameSide,
  type IAmmoConsumedPayload,
  type IGameEvent,
} from '@/types/gameplay';
import { atmRound } from '@/utils/gameplay/ammoTracking/state';

import {
  catalogBattle,
  type CatalogUnitFile,
  readCatalogUnit,
} from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
/** One ATM 9 with a bin of each round: Standard, Extended-Range, then HE. */
const HELLHOUND = 'battlemechs/4-clan-invasion/advanced/Hellhound 2';
const KOSHI = 'battlemechs/5-civil-war/standard/Koshi Z';

/** The rounds the unit's launcher spent, in order. */
function spent(
  events: readonly IGameEvent[],
  ammoState: Readonly<Record<string, { readonly weaponType: string }>>,
): readonly string[] {
  return events
    .filter(({ type }) => type === GameEventType.AmmoConsumed)
    .map(({ payload }) => ammoState[(payload as IAmmoConsumedPayload).binId]!)
    .filter(({ weaponType }) => /atm/i.test(weaponType))
    .map((bin) => atmRound(bin) ?? 'standard');
}

/** What the computer's ATMs fire in one weapon phase. */
function computerFires(
  unit: string | CatalogUnitFile,
  distance: number,
): readonly string[] {
  const battle = catalogBattle(ATLAS, distance, unit);
  battle.session.runAITurn(GameSide.Opponent);
  // Good rolls: an improved ATM that misses spends nothing.
  battle.load([6, 6, 6, 6]);
  battle.session.advancePhase();
  const { currentState, events } = battle.session.getSession();
  return spent(events, currentState.units.target!.ammoState!);
}

/** The unit with other things in its slots. */
function withSlots(
  file: string,
  change: (slot: string, location: string) => string | null,
): CatalogUnitFile {
  const unit = readCatalogUnit(file);
  return {
    ...unit,
    criticalSlots: Object.fromEntries(
      Object.entries(unit.criticalSlots!).map(([location, slots]) => [
        location,
        slots.map((slot) => slot && change(slot, location)),
      ]),
    ),
  };
}

const without = (file: string, round: RegExp) =>
  withSlots(file, (slot) => (round.test(slot) ? null : slot));

describe('the round a computer-run ATM fires', () => {
  it.each([
    [3, 'he'],
    [5, 'standard'],
    [6, 'he'],
    [9, 'standard'],
    [12, 'er'],
    [20, 'er'],
  ])('at %i hexes is %s', (distance, round) => {
    expect(computerFires(HELLHOUND, distance)).toEqual([round]);
  });

  it('is chosen for an improved ATM too', () => {
    const rounds = computerFires(
      withSlots(KOSHI, (slot, at) =>
        at === 'RIGHT_ARM' ? slot.replace(/(Ammo iATM-3)/, '$1 HE') : slot,
      ),
      3,
    );
    expect(rounds).toEqual(['he', 'he']);
  });

  it.each([
    ['vehicles/Mars Assault Vehicle (ATM)', 12, 'er'],
    ['vehicles/Drillson Heavy Hover Tank C 2', 3, 'he'],
  ])(
    'is chosen for the vehicle %s at %i hexes: %s',
    (unit, distance, round) => {
      const rounds = computerFires(unit, distance);
      expect(rounds.length).toBeGreaterThan(0);
      expect(new Set(rounds)).toEqual(new Set([round]));
    },
  );

  type Item = { readonly id: string; readonly name: string };
  const itemsOf = (unit: CatalogUnitFile) => unit.equipment as readonly Item[];

  /** The unit with one bin of each round in place of its first three. */
  const withEachRound = (unit: CatalogUnitFile): CatalogUnitFile => {
    const rounds = ['', ' ER', ' HE'];
    return {
      ...unit,
      equipment: itemsOf(unit).map((item) =>
        /ammo-atm/.test(item.id)
          ? {
              ...item,
              id: `${item.id}${(rounds[0] ?? '').toLowerCase().replace(' ', '-')}`,
              name: `${item.name}${rounds.shift() ?? ''}`,
            }
          : item,
      ),
    } as CatalogUnitFile;
  };

  it.each([
    [3, 'he'],
    [5, 'standard'],
    [12, 'er'],
  ])('is chosen for an aircraft at %i hexes: %s', (distance, round) => {
    const fighter = withEachRound(
      readCatalogUnit('aerospace/Hydaspes (Algar)'),
    );
    const rounds = computerFires(fighter, distance);
    expect(rounds.length).toBeGreaterThan(0);
    expect(new Set(rounds)).toEqual(new Set([round]));
  });

  it.each([
    [3, 'he'],
    [5, 'standard'],
    [12, 'er'],
  ])('is chosen for a ProtoMech at %i hexes: %s', (distance, round) => {
    // No published ProtoMech carries an ATM.
    const proto = readCatalogUnit('protomechs/Basilisk 2');
    const atm = { id: 'clatm3', name: 'CLATM3' };
    const bin = {
      id: 'clan-ammo-atm-3',
      name: 'Clan Ammo ATM-3',
      location: 'BODY',
    };
    const rounds = computerFires(
      withEachRound({
        ...proto,
        mainGun: { weapons: [atm] },
        equipment: [
          { ...atm, location: 'MAIN_GUN' },
          ...itemsOf(proto).filter(({ id }) => id === 'protomechjumpjet'),
          bin,
          bin,
          bin,
        ],
      } as CatalogUnitFile),
      distance,
    );
    expect(rounds).toEqual([round]);
  });

  it('is the next best one when the best has run out', () => {
    expect(computerFires(without(HELLHOUND, /ATM-9 HE/), 6)).toEqual([
      'standard',
    ]);
    expect(computerFires(without(HELLHOUND, /ATM-9 ER/), 12)).toEqual([
      'standard',
    ]);
  });

  it('is ordered once and stays loaded', () => {
    const battle = catalogBattle(ATLAS, 3, HELLHOUND);
    const feeds = () =>
      battle.session
        .getSession()
        .events.filter(
          ({ type, payload }) =>
            type === GameEventType.EquipmentSwitched &&
            (payload as { weaponId?: string }).weaponId?.startsWith('feed:'),
        ).length;
    battle.session.runAITurn(GameSide.Opponent);
    expect(feeds()).toBe(1);
    battle.nextWeaponPhase();
    battle.session.runAITurn(GameSide.Opponent);
    expect(feeds()).toBe(1);
  });

  it('is the one the launcher holds under Static Ammo Feed', () => {
    const { attacker } = catalogBattle(HELLHOUND, 3);
    const launcher = attacker.weapons.find(({ name }) => /atm/i.test(name))!;
    const battle = catalogBattle(ATLAS, 12, HELLHOUND, [], {
      targetPilot: {
        weaponQuirks: {
          [launcher.id.replace(/^attacker/, 'target')]: ['static_feed'],
        },
      },
    });
    battle.session.runAITurn(GameSide.Opponent);
    battle.nextWeaponPhase();
    const { currentState, events } = battle.session.getSession();
    expect(currentState.units.target!.weaponQuirks).toBeDefined();
    expect(spent(events, currentState.units.target!.ammoState!)).toEqual([
      'standard',
    ]);
  });

  it.each([
    [3, 'he'],
    [5, 'standard'],
  ])('is chosen in the simulator at %i hexes: %s', (distance, round) => {
    const { attacker, session } = catalogBattle(HELLHOUND, distance);
    const launcher = attacker.weapons.find(({ name }) => /atm/i.test(name))!;
    const unit = session.getSession().currentState.units.attacker!;
    const { ammoState } = unit;
    const events = runPhase({
      ...buildScenario({
        includeSpotter: false,
        attackerWeapon: launcher,
        attackerOverrides: {
          ammoState: { ...ammoState },
          weaponFirepowerById: unit.weaponFirepowerById,
          weaponLocationById: unit.weaponLocationById,
          position: { q: 10 - distance, r: 0 },
        },
      }),
      botPlayer: new BotPlayer(new SeededRandom(1)),
      random: new SequenceRandom([]),
    });
    expect(spent(events, ammoState!)).toEqual([round]);
  });
});
