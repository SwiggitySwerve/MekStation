/** The battery off the map that a battle modifier brings. */
import { chooseArtilleryOrder } from '@/simulation/ai/artilleryOrders';
import {
  GameEventType,
  GamePhase,
  GameSide,
  type IArtilleryFiredPayload,
  type IDamageAppliedPayload,
  type IHexAttackResolvedPayload,
} from '@/types/gameplay';
import {
  SUPPORT_GUN,
  SUPPORT_RULES,
  SUPPORT_SHELLS,
} from '@/utils/gameplay/artillery/artillerySupport';
import { previewHexAttack } from '@/utils/gameplay/hexAttack';

import { GameEngine } from '../GameEngine';
import { createMinimalGrid } from '../GameEngine.helpers';
import {
  adapted,
  catalogBattle,
  type ICatalogBattle,
  pilot,
} from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const OURS = SUPPORT_RULES[GameSide.Player];
const THEIRS = SUPPORT_RULES[GameSide.Opponent];

const battleWith = (...rules: string[]) =>
  catalogBattle(ATLAS, 10, ATLAS, rules, { friend: ATLAS });

const state = ({ session }: ICatalogBattle) =>
  session.getSession().currentState;

/** The battery's shot at the target's hex, called in by this unit. */
const shot = (battle: ICatalogBattle, attackerId = 'attacker') =>
  previewHexAttack({
    session: battle.session.getSession(),
    grid: createMinimalGrid(20),
    attackerId,
    hex: state(battle).units[attackerId === 'target' ? 'attacker' : 'target']
      .position,
    targetKind: 'artillery',
    unitWeapons: battle.attacker.weapons,
  }).weapons.find(({ weaponId }) => weaponId === SUPPORT_GUN.weaponId)?.shot;

const call = (battle: ICatalogBattle, attackerId = 'attacker') =>
  battle.session.applyHexAttack({
    attackerId,
    hex: state(battle).units.target.position,
    targetKind: 'artillery',
    weaponIds: [SUPPORT_GUN.weaponId],
  });

/** Play to the end of the next movement phase; the shell rolls these dice. */
function land(battle: ICatalogBattle, dice: readonly number[]) {
  const { session } = battle;
  while (state(battle).phase !== GamePhase.Movement) session.advancePhase();
  battle.load(dice);
  const from = session.getSession().events.length;
  session.advancePhase();
  return session.getSession().events.slice(from);
}

describe('Artillery Support', () => {
  it('exists only for the side whose modifier is in play', () => {
    expect(shot(battleWith())).toBeUndefined();
    expect(shot(battleWith(THEIRS))).toBeUndefined();
    expect(shot(battleWith(THEIRS), 'target')).toBeDefined();
    const battle = battleWith(OURS);
    expect(shot(battle, 'target')).toBeUndefined();
    expect(shot(battle)).toMatchObject({
      toHitNumber: 11,
      damage: 15,
      heat: 0,
      landsTurn: state(battle).turn + 1,
    });
  });

  it('needs 3 less under the Core rule', () => {
    expect(shot(battleWith(OURS, 'core_artillery'))?.toHitNumber).toBe(8);
  });

  it('lands after the next movement and hits whoever is there', () => {
    const battle = battleWith(OURS);
    call(battle);
    battle.session.advancePhase();
    const events = land(battle, [6, 6]);
    expect(
      events.find(({ type }) => type === GameEventType.HexAttackResolved)
        ?.payload,
    ).toMatchObject({ hit: true, weaponName: 'Artillery Support', heat: 0 });
    expect(
      events
        .filter(({ type }) => type === GameEventType.DamageApplied)
        .map(({ payload }) => payload as IDamageAppliedPayload)
        .filter(({ unitId }) => unitId === 'target')
        .reduce((sum, { damage }) => sum + damage, 0),
    ).toBe(15);
  });

  it('fires one shell a turn for the whole side, six in a battle', () => {
    const battle = battleWith(OURS);
    call(battle);
    expect(shot(battle)).toBeUndefined();
    expect(shot(battle, 'friend')).toBeUndefined();
    for (let turn = 1; turn < SUPPORT_SHELLS; turn++) {
      battle.nextWeaponPhase();
      expect(shot(battle, 'friend')).toBeDefined();
      call(battle, turn % 2 ? 'friend' : 'attacker');
    }
    battle.nextWeaponPhase();
    expect(shot(battle)).toBeUndefined();
  });

  it('lands every shell of a battle that resolves itself', () => {
    const { events, currentState } = new GameEngine({
      seed: 7,
      turnLimit: 4,
      mapRadius: 12,
      optionalRules: [OURS],
    }).runToCompletion(
      [adapted(ATLAS, GameSide.Player, 'ours')],
      [adapted(ATLAS, GameSide.Opponent, 'theirs')],
      [pilot('ours', GameSide.Player), pilot('theirs', GameSide.Opponent)],
    );
    const due = events
      .filter(({ type }) => type === GameEventType.ArtilleryFired)
      .map(({ payload }) => (payload as IArtilleryFiredPayload).landsTurn)
      .filter((turn) => turn <= currentState.turn);
    const landed = events.filter(
      ({ type, payload }) =>
        type === GameEventType.HexAttackResolved &&
        (payload as IHexAttackResolvedPayload).firedTurn !== undefined,
    );
    expect(due.length).toBeGreaterThan(0);
    expect(landed.map(({ turn }) => turn)).toEqual(due);
    expect(new Set(landed.map(({ phase }) => phase))).toEqual(
      new Set([GamePhase.Movement]),
    );
  });

  it('is corrected for every caller once a friend saw a shell land', () => {
    const battle = battleWith(OURS);
    call(battle);
    battle.session.advancePhase();
    const [miss] = land(battle, [1, 1, 1])
      .filter(({ type }) => type === GameEventType.HexAttackResolved)
      .map(({ payload }) => payload as IHexAttackResolvedPayload);
    expect(miss).toMatchObject({ hit: false, spotter: {} });
    battle.nextWeaponPhase();
    expect(shot(battle, 'friend')?.modifiers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'Adjusted fire', value: -1 }),
      ]),
    );
  });

  it('can belong to a third side alone', () => {
    const sides = [GameSide.Player, GameSide.Opponent, GameSide.Third];
    const units = sides.map((side) => adapted(ATLAS, side, side));
    const session = new GameEngine({
      seed: 7,
      mapRadius: 10,
      optionalRules: ['side-3_artillery_support'],
    }).createInteractiveSession(
      units.slice(0, 1),
      units.slice(1),
      sides.map((side) => pilot(side, side)),
    );
    while (session.getSession().currentState.phase !== GamePhase.WeaponAttack)
      session.advancePhase();
    const hex = session.getSession().currentState.units.player.position;
    const callers = sides.filter((attackerId) =>
      previewHexAttack({
        session: session.getSession(),
        grid: createMinimalGrid(10),
        attackerId,
        hex,
        targetKind: 'artillery',
        unitWeapons: units[0]!.weapons,
      }).weapons.some(
        ({ weaponId, shot }) => weaponId === SUPPORT_GUN.weaponId && shot,
      ),
    );
    expect(callers).toEqual([GameSide.Third]);
  });

  it('is called in by a computer unit without artillery of its own', () => {
    const battle = battleWith(THEIRS);
    const order = chooseArtilleryOrder({
      log: battle.session.getSession(),
      grid: createMinimalGrid(20),
      unitId: 'target',
      weapons: battle.target.weapons,
      known: state(battle).units,
    });
    expect(order).toMatchObject({
      attackerId: 'target',
      weaponIds: [SUPPORT_GUN.weaponId],
    });
  });
});
