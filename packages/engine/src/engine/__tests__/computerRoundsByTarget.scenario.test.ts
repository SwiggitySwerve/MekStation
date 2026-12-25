/**
 * The computer picks slugs or cluster rounds and ordinary or inferno missiles
 * by what it shoots at (MegaMek 48fcb2f64a1b Princess
 * FireControl.java:3724-3793).
 */
import {
  GameEventType,
  GameSide,
  type IAmmoConsumedPayload,
  type IDamageAppliedPayload,
  type IGameSession,
  type IUnitGameState,
} from '@/types/gameplay';
import { stampFoldRevision } from '@/utils/gameplay/gameState/foldRevision';

import {
  catalogBattle,
  type CatalogUnitFile,
  readCatalogUnit,
} from './catalogBattle';
import { computerShot } from './computerShot';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
/** An LB 10-X with slugs and cluster rounds, and an SRM 6. */
const CHAMPION = 'battlemechs/2-star-league/advanced/Champion CHP-1N';
const KOSHI = 'battlemechs/5-civil-war/standard/Koshi Z';
const ELEMENTALS = 'battlearmor/Elemental Battle Armor [AP Gauss](Sqd5)';
const PLATOON = 'infantry/foot-ballistic-rifle-hastati-v';
const PROTOMECH = 'protomechs/Basilisk 2';
const TANK = 'vehicles/Mars Assault Vehicle (ATM)';

/** The unit with other ammunition in its slots, by slot and its number. */
function withAmmo(
  file: string,
  change: (slot: string, nth: number) => string,
): CatalogUnitFile {
  const unit = readCatalogUnit(file);
  const seen = new Map<string, number>();
  return {
    ...unit,
    criticalSlots: Object.fromEntries(
      Object.entries(unit.criticalSlots!).map(([location, slots]) => [
        location,
        slots.map((slot) => {
          if (!slot) return slot;
          const nth = seen.get(slot) ?? 0;
          seen.set(slot, nth + 1);
          return change(slot, nth);
        }),
      ]),
    ),
  };
}

type Battle = ReturnType<typeof catalogBattle>;

/** The enemy as an earlier turn left it. */
function leave(
  { session }: Battle,
  change: (unit: IUnitGameState) => Partial<IUnitGameState>,
): void {
  const held = session as unknown as { session: IGameSession };
  const { currentState, events } = held.session;
  const { attacker } = currentState.units;
  const state = {
    ...currentState,
    units: {
      ...currentState.units,
      attacker: { ...attacker!, ...change(attacker!) },
    },
  };
  stampFoldRevision(state, events);
  held.session = { ...held.session, currentState: state };
}

/** The ammunition the computer's weapons of a kind fire in one weapon phase. */
function computerSpends(battle: Battle, kind: RegExp): readonly string[] {
  const before = battle.session.getSession().events.length;
  battle.session.runAITurn(GameSide.Opponent);
  battle.load([6, 6, 6, 6]);
  battle.session.advancePhase();
  const { currentState, events } = battle.session.getSession();
  const { ammoState } = currentState.units.target!;
  return [
    ...new Set(
      events
        .slice(before)
        .filter(({ type }) => type === GameEventType.AmmoConsumed)
        .map(
          ({ payload }) =>
            ammoState![(payload as IAmmoConsumedPayload).binId]?.weaponType ??
            '',
        )
        .filter((type) => kind.test(type)),
    ),
  ];
}

const torn = ({ armor }: IUnitGameState) => ({
  armor: Object.fromEntries(
    Object.entries(armor).map(([at, points]) => [at, Math.floor(points / 5)]),
  ),
});

describe("the round of a computer's LB-X", () => {
  const slugOrCluster = (battle: Battle) =>
    computerSpends(battle, /^(?:clan-)?lb-/).map((type) =>
      /cluster/.test(type) ? 'cluster' : 'slug',
    );

  it.each([4, 12])("is a slug at a sound 'Mech %i hexes away", (distance) => {
    expect(slugOrCluster(catalogBattle(ATLAS, distance, CHAMPION))).toEqual([
      'slug',
    ]);
  });

  it("is cluster at a badly damaged 'Mech", () => {
    const battle = catalogBattle(ATLAS, 4, CHAMPION);
    leave(battle, torn);
    expect(slugOrCluster(battle)).toEqual(['cluster']);
  });

  it.each([
    ['a vehicle', TANK],
    ['a ProtoMech', 'protomechs/Basilisk 2'],
    ['battle armor', ELEMENTALS],
    ['infantry', PLATOON],
    ['an aircraft in flight', 'aerospace/Slayer SL-CX1'],
  ])('is cluster at %s', (_, enemy) => {
    expect(slugOrCluster(catalogBattle(enemy, 4, CHAMPION))).toEqual([
      'cluster',
    ]);
  });
});

describe("the missiles of a computer's SRM launcher", () => {
  const both = withAmmo(CHAMPION, (slot) =>
    /Cluster Ammo/.test(slot) ? 'SRM Inferno Ammo' : slot,
  );
  const fired = (battle: Battle) =>
    computerSpends(battle, /srm/).map((type) =>
      /inferno/.test(type) ? 'inferno' : 'ordinary',
    );

  it.each([
    ["ordinary at a cool 'Mech", 8, 'ordinary'],
    ["infernos at a 'Mech with 9 heat", 9, 'inferno'],
  ])('are %s', (_, heat, missiles) => {
    const battle = catalogBattle(ATLAS, 3, both);
    leave(battle, () => ({ heat }));
    expect(fired(battle)).toEqual([missiles]);
  });

  it.each([
    ['a vehicle', TANK],
    ['infantry', PLATOON],
    ['battle armor', ELEMENTALS],
    ['a ProtoMech', PROTOMECH],
  ])('are infernos at %s', (_, enemy) => {
    expect(fired(catalogBattle(enemy, 3, both))).toEqual(['inferno']);
  });

  it('are ordinary at battle armor that resists fire', () => {
    const squad = 'battlearmor/Salamander Battle Armor (Sqd4)';
    expect(fired(catalogBattle(squad, 3, both))).toEqual(['ordinary']);
  });

  it("are ordinary at a hot 'Mech whose armor sheds heat", () => {
    const battle = catalogBattle(ATLAS, 3, both);
    leave(battle, ({ armor }) => ({
      heat: 12,
      armorTypeByLocation: Object.fromEntries(
        Object.keys(armor).map((at) => [at, 'Heat-Dissipating']),
      ),
    }));
    expect(fired(battle)).toEqual(['ordinary']);
  });

  it('are ordinary again once the target has cooled', () => {
    const battle = catalogBattle(ATLAS, 3, both);
    leave(battle, () => ({ heat: 12 }));
    expect(fired(battle)).toEqual(['inferno']);
    battle.nextWeaponPhase();
    leave(battle, () => ({ heat: 0 }));
    expect(fired(battle)).toEqual(['ordinary']);
  });
});

describe("the missiles of a computer's improved ATM", () => {
  const both = withAmmo(KOSHI, (slot, nth) =>
    /Ammo iATM-3/.test(slot) && nth === 1 ? 'Clan Ammo iATM-3 IIW' : slot,
  );
  const fired = (battle: Battle) =>
    computerSpends(battle, /atm/i).map((type) =>
      /iiw/i.test(type) ? 'inferno' : 'standard',
    );

  it.each([
    [8, 'standard'],
    [9, 'inferno'],
  ])("at a 'Mech with %i heat are %s", (heat, missiles) => {
    const battle = catalogBattle(ATLAS, 5, both);
    leave(battle, () => ({ heat }));
    expect(fired(battle)).toEqual([missiles]);
  });
});

// WeaponType.java:2325-2372: a tenth of the damage, and one more for
// cluster; twice as many in the open.
it.each([
  ['Direct', 2],
  ['Cluster', 4],
] as const)(
  'has a %s round of the computer kill %i troopers in the open',
  (mode, troopers) => {
    const battle = catalogBattle(CHAMPION, 4, PLATOON);
    const cannon = battle.attacker.weapons.find(({ name }) =>
      /LB 10/.test(name),
    );
    const hits = computerShot(battle, cannon!.id, mode)
      .filter(({ type }) => type === GameEventType.DamageApplied)
      .map(({ payload }) => (payload as IDamageAppliedPayload).damage);
    expect(hits).toEqual([troopers]);
  },
);
