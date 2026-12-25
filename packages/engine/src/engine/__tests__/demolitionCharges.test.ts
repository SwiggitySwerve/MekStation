/** Infantry lays demolition charges in a building and explodes them (TO:AUE p. 152). */
import type { IHexAttackResolvedPayload, UnitOrder } from '@/types/gameplay';

import { filterSealedChoices } from '@/lib/battle-session/sealedChoices';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import {
  createDamageAppliedEvent,
  createPhaseChangedEvent,
} from '@/utils/gameplay/gameEvents';
import { createTerrainChangedEvent } from '@/utils/gameplay/gameEvents/status';
import { appendEvent } from '@/utils/gameplay/gameSession';
import { deriveState } from '@/utils/gameplay/gameState';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';
import { isPhaseActivationEligible } from '@/utils/gameplay/unitOperability';
import {
  availableUnitOrders,
  unitSystemStatus,
} from '@/utils/gameplay/unitOrders';

import { catalogBattle, type ICatalogBattle } from './catalogBattle';
import { expectReloads } from './expectReloads';

const SAPPERS = 'infantry/foot-platoon-fwlm-sappers-2315+';
const RIFLES = 'infantry/clan-foot-point-anti-mech-rifle';
const RANGE = 10;

/** Where the platoon stands at the start of `battleAt`. */
const { q, r } = catalogBattle(SAPPERS, RANGE).session.getSession().currentState
  .units.attacker.position;

const battleAt = (cf: number, source = SAPPERS): ICatalogBattle =>
  catalogBattle(source, RANGE, undefined, [], { buildings: [{ q, r, cf }] });

const state = ({ session }: ICatalogBattle) =>
  session.getSession().currentState;
const demolitionOrders = ({ session }: ICatalogBattle): readonly UnitOrder[] =>
  availableUnitOrders(session.getSession(), 'attacker').filter((order) =>
    order.includes('charges'),
  );
const cfOf = (battle: ICatalogBattle): string | undefined =>
  state(battle).terrainOverrides?.[`${q},${r}`]?.terrain;
const blasts = ({ session }: ICatalogBattle): IHexAttackResolvedPayload[] =>
  session
    .getSession()
    .events.filter(({ type }) => type === GameEventType.HexAttackResolved)
    .map(({ payload }) => payload as IHexAttackResolvedPayload);

/** Lay charges now and stand at the weapon phase `turns` turns later. */
function layFor(battle: ICatalogBattle, turns: number): ICatalogBattle {
  battle.session.giveUnitOrder('attacker', 'lay-charges');
  for (let turn = 0; turn < turns; turn++) battle.nextWeaponPhase();
  return battle;
}

describe('demolition charges', () => {
  it('are laid only by a platoon that carries them, in a building', () => {
    expect(demolitionOrders(battleAt(40))).toEqual(['lay-charges']);
    expect(demolitionOrders(battleAt(40, RIFLES))).toEqual([]);
    expect(demolitionOrders(catalogBattle(SAPPERS, RANGE))).toEqual([]);
  });

  it('keep the platoon from moving and attacking while it works', () => {
    const battle = battleAt(40);
    const [weapon] = battle.attacker.weapons;
    battle.session.giveUnitOrder('attacker', 'lay-charges');
    expect(demolitionOrders(battle)).toEqual([]);
    battle.nextWeaponPhase();
    const { events } = battle.session.getSession();
    battle.session.applyAttack('attacker', 'target', [weapon.id]);
    expect(
      battle.session
        .getSession()
        .events.slice(events.length)
        .map(({ type }) => type),
    ).toEqual([GameEventType.AttackInvalid]);
    do battle.session.advancePhase();
    while (state(battle).phase !== GamePhase.Movement);
    expect(() =>
      battle.session.applyMovement(
        'attacker',
        { q, r: r - 1 },
        Facing.North,
        MovementType.Walk,
      ),
    ).toThrow();
  });

  // LayExplosivesAttackAction.java:57, 93-100: 1.14 a trooper and turn.
  it('explode for the work of every turn, once their side says so', () => {
    const battle = layFor(battleAt(500), 2);
    const { attacker } = state(battle).units;
    const damage = 2 * Math.round(attacker.structure.platoon! * 1.14);
    expect(unitSystemStatus(attacker)).toContain(
      `Laying Charges: turn 2 of 6, ${damage} damage so far`,
    );
    expect(demolitionOrders(battle)).toEqual(['set-charges']);
    battle.session.giveUnitOrder('attacker', 'set-charges');
    battle.nextWeaponPhase();
    expect(state(battle).units.attacker.layingCharges).toBeUndefined();
    expect(state(battle).demolitionCharges).toEqual([
      { hex: { q, r }, side: GameSide.Player, damage },
    ]);
    expect(demolitionOrders(battle)).toEqual([
      'lay-charges',
      'detonate-charges',
    ]);
    expect(blasts(battle)).toEqual([]);

    battle.session.giveUnitOrder('attacker', 'detonate-charges');
    // The unit is still free to act, and the building stands until the end.
    expect(demolitionOrders(battle)).toEqual(['lay-charges']);
    expect(cfOf(battle)).toBeUndefined();
    battle.nextWeaponPhase();
    expect(blasts(battle)).toEqual([
      expect.objectContaining({ damage, targetKind: 'building' }),
    ]);
    expect(cfOf(battle)).toContain(String(500 - damage));
    expect(state(battle).demolitionCharges).toEqual([]);
  });

  // DetonateChargesDialog.java: the player ticks the ones that go.
  it('explode one at a time when the order names one', () => {
    const battle = battleAt(500);
    const each = Math.round(
      state(battle).units.attacker.structure.platoon! * 1.14,
    );
    for (const turns of [1, 2, 2]) {
      layFor(battle, turns);
      battle.session.giveUnitOrder('attacker', 'set-charges');
      battle.nextWeaponPhase();
    }
    const sizes = () =>
      state(battle).demolitionCharges?.map(({ damage }) => damage);
    expect(sizes()).toEqual([each, 2 * each, 2 * each]);

    const charge = { hex: { q, r }, damage: 2 * each };
    for (const wrong of [
      { ...charge, damage: 3 * each },
      { ...charge, hex: { q, r: r + 1 } },
    ]) {
      const { events } = battle.session.getSession();
      battle.session.giveUnitOrder('attacker', 'detonate-charges', {
        charge: wrong,
      });
      expect(battle.session.getSession().events).toHaveLength(events.length);
    }
    battle.session.giveUnitOrder('attacker', 'detonate-charges', { charge });
    battle.nextWeaponPhase();
    expect(blasts(battle).map(({ damage }) => damage)).toEqual([2 * each]);
    expect(sizes()).toEqual([each, 2 * each]);

    // Several may be named in one turn, and all go without a name.
    battle.session.giveUnitOrder('attacker', 'detonate-charges', { charge });
    battle.session.giveUnitOrder('attacker', 'detonate-charges');
    battle.nextWeaponPhase();
    expect(blasts(battle)).toHaveLength(3);
    expect(sizes()).toEqual([]);
    expectReloads(battle.session.getSession());
  });

  it('are set by themselves after six turns and bring the building down', () => {
    const battle = layFor(battleAt(40), 7);
    expect(state(battle).units.attacker.layingCharges).toBeUndefined();
    expect(state(battle).demolitionCharges).toHaveLength(1);
    battle.session.giveUnitOrder('attacker', 'detonate-charges');
    const { platoon } = state(battle).units.attacker.structure;
    battle.nextWeaponPhase();
    expect(cfOf(battle)).toBe('rubble');
    // It falls on the platoon that stayed in it.
    expect(state(battle).units.attacker.structure.platoon).toBeLessThan(
      platoon!,
    );
    expect(demolitionOrders(battle)).toEqual([]);
  });

  // TWGameManager.java:16850-16880, 29705-29708.
  it('are as large as the troopers left after the fire of that phase', () => {
    const settled = (left: number) => {
      const battle = layFor(battleAt(500), 2);
      battle.session.giveUnitOrder('attacker', 'set-charges');
      const log = battle.session.getSession();
      const { turn, phase, units } = log.currentState;
      const men = units.attacker.structure.platoon!;
      const shot = appendEvent(
        log,
        createDamageAppliedEvent({
          gameId: log.id,
          sequence: log.events.length,
          turn,
          phase,
          unitId: 'attacker',
          location: 'platoon',
          damage: men - left,
          armorRemaining: 0,
          structureRemaining: left,
          locationDestroyed: left === 0,
        }),
      );
      return appendEvent(
        shot,
        createPhaseChangedEvent(
          shot.id,
          shot.events.length,
          turn,
          phase,
          GamePhase.PhysicalAttack,
        ),
      ).currentState.demolitionCharges;
    };
    expect(settled(10)).toEqual([
      { hex: { q, r }, side: GameSide.Player, damage: 2 * 11 },
    ]);
    expect(settled(0)).toEqual([]);
  });

  it('are a secret of their side until they explode', () => {
    const battle = layFor(battleAt(500), 2);
    battle.session.giveUnitOrder('attacker', 'set-charges');
    battle.nextWeaponPhase();
    battle.session.giveUnitOrder('attacker', 'detonate-charges');
    battle.nextWeaponPhase();
    const log = battle.session.getSession();
    const ordersFor = (unitId: string) =>
      filterSealedChoices(log, new Set([unitId])).flatMap(({ type, payload }) =>
        type === GameEventType.UnitOrderGiven
          ? [(payload as { order: UnitOrder }).order]
          : [],
      );
    expect(ordersFor('attacker')).toEqual([
      'lay-charges',
      'set-charges',
      'detonate-charges',
    ]);
    expect(ordersFor('target')).toEqual([]);
    const known = filterSealedChoices(log, new Set(['target']));
    expect(known.map(({ type }) => type)).toContain(
      GameEventType.HexAttackResolved,
    );
  });

  it('do not keep the turn order from the side that is not told', () => {
    const battle = battleAt(40);
    battle.session.giveUnitOrder('attacker', 'lay-charges');
    do battle.session.advancePhase();
    while (state(battle).phase !== GamePhase.Movement);
    const log = battle.session.getSession();
    const seen = deriveState(
      log.id,
      filterSealedChoices(log, new Set(['target'])),
    ).units.attacker;
    expect(seen.layingCharges).toBeUndefined();
    expect(isPhaseActivationEligible(seen, GamePhase.Movement)).toBe(false);
    expect(isPhaseActivationEligible(seen, GamePhase.WeaponAttack)).toBe(true);
  });

  // TWGameManager.java:16451-16468.
  it('are given up when the building falls', () => {
    const log = layFor(battleAt(40), 2).session.getSession();
    const hit = (terrain: string) =>
      appendEvent(
        log,
        createTerrainChangedEvent(
          log.id,
          log.events.length,
          log.currentState.turn,
          log.currentState.phase,
          { hex: { q, r }, terrain, reason: 'weapons_fire' },
        ),
      ).currentState.units.attacker.layingCharges;
    expect(hit('clear')).toBeUndefined();
    expect(
      hit(
        terrainStringFromFeatures([
          {
            type: TerrainType.Building,
            level: 1,
            buildingId: `building-${q},${r}`,
            constructionFactor: 10,
          },
        ]),
      ),
    ).toMatchObject({ turns: 2 });
  });

  it('leave a battle that reads back from its saved log', () => {
    const battle = layFor(battleAt(40), 7);
    battle.session.giveUnitOrder('attacker', 'detonate-charges');
    battle.nextWeaponPhase();
    expectReloads(battle.session.getSession());
  });
});
