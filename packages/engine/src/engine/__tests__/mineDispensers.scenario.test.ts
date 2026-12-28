/** A unit lays mines from its dispensers (TO:AUE, MegaMek 48fcb2f64). */
import type { UnitOrder } from '@/types/gameplay';

import {
  minefieldFor,
  openingHidesMinefields,
} from '@/lib/battle-session/hiddenMinefields';
import { filterSealedChoices } from '@/lib/battle-session/sealedChoices';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
} from '@/types/gameplay';
import { createDamageAppliedEvent } from '@/utils/gameplay/gameEvents';
import { appendEvent } from '@/utils/gameplay/gameSession';
import { cannotFireReason } from '@/utils/gameplay/hexAttack';
import {
  afterMineLayingOrder,
  mineLoadsLeft,
} from '@/utils/gameplay/minefields/mineDispensers';
import {
  availableUnitOrders,
  unitSystemStatus,
} from '@/utils/gameplay/unitOrders';

import {
  catalogBattle,
  type ICatalogBattle,
  type ICatalogBattleSetting,
} from './catalogBattle';
import { expectReloads } from './expectReloads';

const SQUAD = 'battlearmor/Fa Shih Battle Armor [MG](Sqd4)';
const TANK = 'vehicles/Bardiche Heavy Strike Tank C';
const VENOM = 'battlemechs/6-dark-age/experimental/Venom SDR-9KE';
const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
/** The distance units deploy at, so that nobody walks before the test. */
const RANGE = 10;

/** Where the unit stands when the battle opens. */
const { q, r } = catalogBattle(SQUAD, RANGE).session.getSession().currentState
  .units.attacker.position;
const HERE = `${q},${r}`;
/** A ridge between the two units. */
const WALL = Array.from({ length: 9 }, (_, index) => ({
  q: q - 4 + index,
  r: r - 5,
  level: 8,
}));

const state = ({ session }: ICatalogBattle) =>
  session.getSession().currentState;
const unitOf = (battle: ICatalogBattle) => state(battle).units.attacker;
const layingOrders = ({ session }: ICatalogBattle): readonly UnitOrder[] =>
  availableUnitOrders(session.getSession(), 'attacker').filter((order) =>
    order.startsWith('lay-mines'),
  );

/** On to the next movement phase. */
function moving(battle: ICatalogBattle): ICatalogBattle {
  do battle.session.advancePhase();
  while (state(battle).phase !== GamePhase.Movement);
  return battle;
}

const battleOf = (
  source: string,
  setting: ICatalogBattleSetting = {},
): ICatalogBattle =>
  moving(catalogBattle(source, RANGE, undefined, [], setting));

const order = ({ session }: ICatalogBattle, given: UnitOrder): void =>
  session.giveUnitOrder('attacker', given);

const go = (
  { session }: ICatalogBattle,
  hexes: number,
  kind: MovementType,
): void =>
  session.applyMovement(
    'attacker',
    { q, r: r - hexes },
    Facing.North,
    hexes === 0 ? MovementType.Stationary : kind,
  );

describe('mine dispensers', () => {
  it.each([
    [SQUAD, 8],
    [TANK, 4],
    [VENOM, 8],
    [ATLAS, 0],
  ])('%s starts with %i loads', (source, loads) => {
    const battle = battleOf(source);
    expect(mineLoadsLeft(unitOf(battle))).toBe(loads);
    expect(layingOrders(battle)).toEqual(
      loads > 0 ? ['lay-mines', 'lay-mines-after-move'] : [],
    );
  });

  // MoveStep.java:3000-3020; ComputeToHitIsImpossible.java:334.
  it('lays mines, then moves on, and does not fire that turn', () => {
    const battle = battleOf(TANK);
    order(battle, 'lay-mines');
    expect(state(battle).minefields?.[HERE]).toMatchObject({
      type: 'conventional',
      density: 10,
    });
    expect(mineLoadsLeft(unitOf(battle))).toBe(3);
    expect(layingOrders(battle)).toEqual([]);
    expect(unitSystemStatus(unitOf(battle))).toEqual(
      expect.arrayContaining([
        'Mine Dispensers: 3 loads left',
        'Laid mines this turn',
      ]),
    );
    go(battle, 2, MovementType.Walk);
    expect(unitOf(battle).position).toEqual({ q, r: r - 2 });

    battle.nextWeaponPhase();
    expect(cannotFireReason(battle.session.getSession(), 'attacker')).toMatch(
      /laid mines/,
    );
    const { events } = battle.session.getSession();
    battle.session.applyAttack('attacker', 'target', [
      battle.attacker.weapons[0].id,
    ]);
    expect(
      battle.session
        .getSession()
        .events.slice(events.length)
        .map(({ type }) => type),
    ).toEqual([GameEventType.AttackInvalid]);
    expectReloads(battle.session.getSession());

    battle.nextWeaponPhase();
    expect(
      cannotFireReason(battle.session.getSession(), 'attacker'),
    ).toBeUndefined();
  });

  it.each([
    ['a tank that drove', TANK, 2, MovementType.Walk, true],
    ['a squad that jumped', SQUAD, 2, MovementType.Jump, true],
    ['a squad that walked', SQUAD, 1, MovementType.Walk, false],
    ['a squad that stood still', SQUAD, 0, MovementType.Stationary, true],
  ])(
    'lays mines where %s ends its move: %s',
    (_, source, hexes, kind, laid) => {
      const battle = battleOf(source);
      order(battle, 'lay-mines-after-move');
      expect(state(battle).minefields?.[HERE]).toBeUndefined();
      go(battle, hexes, kind);
      expect(Object.keys(state(battle).minefields ?? {})).toEqual(
        laid ? [`${q},${r - hexes}`] : [],
      );
      expect(unitOf(battle).minelaying === 'laid').toBe(laid);
      expectReloads(battle.session.getSession());
    },
  );

  it('lays mines when the unit gives up its move, and takes the order back', () => {
    const battle = battleOf(TANK);
    order(battle, 'lay-mines-after-move');
    order(battle, 'lay-mines-after-move');
    battle.session.passActivation('attacker');
    expect(state(battle).minefields ?? {}).toEqual({});
    moving(battle);
    order(battle, 'lay-mines-after-move');
    battle.session.passActivation('attacker');
    expect(state(battle).minefields?.[HERE]?.density).toBe(10);
  });

  // MovePathHandler.java:3079,3317: the steps of a path are taken in turn.
  it('lays mines before an order that ends the move, such as a shutdown', () => {
    const battle = battleOf(TANK);
    order(battle, 'lay-mines-after-move');
    order(battle, 'shut-down');
    expect(state(battle).minefields?.[HERE]?.density).toBe(10);
    expect(unitOf(battle)).toMatchObject({
      shutdown: true,
      minelaying: 'laid',
    });
    expectReloads(battle.session.getSession());
  });

  // Minefield.java:78: a hex holds 30.
  it('adds to the field in the hex until that is full', () => {
    const battle = battleOf(TANK);
    for (const density of [10, 20, 30]) {
      order(battle, 'lay-mines');
      expect(state(battle).minefields?.[HERE]?.density).toBe(density);
      moving(battle);
    }
    expect(layingOrders(battle)).toEqual(['lay-mines-after-move']);
  });

  it('does not tell by a missing order of a hidden field in the hex', () => {
    const minefields = {
      [HERE]: {
        type: 'inferno' as const,
        damagePerLeg: 0,
        density: 10,
        hidden: true,
      },
    };
    const battle = battleOf(TANK, { minefields });
    order(battle, 'lay-mines');
    expect(state(battle).minefields).toEqual(minefields);
    expect(mineLoadsLeft(unitOf(battle))).toBe(3);
  });

  it('loses the loads of a trooper who is killed', () => {
    const { session } = battleOf(SQUAD);
    const log = session.getSession();
    const hit = appendEvent(
      log,
      createDamageAppliedEvent({
        gameId: log.id,
        sequence: log.events.length,
        turn: log.currentState.turn,
        phase: log.currentState.phase,
        unitId: 'attacker',
        location: 'trooper_1',
        damage: 20,
        armorRemaining: 0,
        structureRemaining: 0,
        locationDestroyed: true,
      }),
    );
    expect(mineLoadsLeft(hit.currentState.units.attacker)).toBe(6);
  });

  it("spends each of a 'Mech's dispensers and loses those that are hit", () => {
    const unit = unitOf(battleOf(VENOM));
    const inLeg = unit.mineDispensers!.filter(({ location }) =>
      /left_leg/.test(location),
    ).length;
    const manifest = unit.criticalSlotManifest!;
    const hit: typeof unit = {
      ...unit,
      criticalSlotManifest: {
        ...manifest,
        left_leg: manifest.left_leg.map((slot) =>
          /mine/i.test(slot.componentName)
            ? { ...slot, destroyed: true }
            : slot,
        ),
      },
    };
    expect(inLeg).toBe(2);
    expect(mineLoadsLeft(hit)).toBe(4);
    let next = hit;
    for (let left = 3; left >= 0; left -= 1) {
      next = { ...hit, ...afterMineLayingOrder(next, 'lay-mines') };
      expect(mineLoadsLeft(next)).toBe(left);
    }
  });

  // TWGameManager.java:8659-8704.
  it.each([
    ['in the open', [], true],
    ['behind a ridge', WALL, false],
  ])(
    'are known to an enemy only if one sees them laid: %s',
    (_, hills, seen) => {
      const battle = battleOf(TANK, { hills });
      order(battle, 'lay-mines');
      const field = state(battle).minefields![HERE]!;
      const known = (audience: GameSide) =>
        minefieldFor(field, {
          audience,
          sides: [GameSide.Player, GameSide.Opponent],
        }) !== undefined;
      expect([known(GameSide.Player), known(GameSide.Opponent)]).toEqual([
        true,
        seen,
      ]);
      const { events } = battle.session.getSession();
      expect(openingHidesMinefields(events)).toBe(true);
      const orders = (owned: string) =>
        filterSealedChoices({ events }, new Set([owned])).filter(
          ({ type }) => type === GameEventType.UnitOrderGiven,
        ).length;
      expect([orders('attacker'), orders('target')]).toEqual([1, 0]);
      expectReloads(battle.session.getSession());
    },
  );
});
