/**
 * What the computer does with the orders a player has: rates of fire, cluster
 * rounds, RISC pulse mode, a jammed Rotary, a vibroblade and a dodge.
 */
import type {
  IAttackDeclaredPayload,
  IGameEvent,
  IPhysicalAttackDeclaredPayload,
} from '@/types/gameplay';

import {
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
} from '@/types/gameplay';

import {
  catalogBattle,
  type ICatalogBattle,
  type ICatalogBattleSetting,
} from './catalogBattle';

const MEKS = 'battlemechs';
const SENTINEL = `${MEKS}/2-star-league/advanced/Sentinel STN-3L`;
const ARGUS = `${MEKS}/4-clan-invasion/advanced/Argus AGS-4D`;
/** Two medium lasers beside its Rotary AC/5. */
const CENTURION = `${MEKS}/4-clan-invasion/advanced/Centurion CN9-D5`;
const CATAPHRACT = `${MEKS}/4-clan-invasion/advanced/Cataphract CTF-3D`;
const TEMPLAR = `${MEKS}/6-dark-age/standard/Templar TLR1-ORISC`;
/** 70 tons, large vibroblade in the right arm. */
const HACHIWARA = `${MEKS}/4-clan-invasion/standard/Hachiwara HCA-3T`;
const ATLAS = `${MEKS}/2-star-league/standard/Atlas AS7-D`;

/** The computer's turn for the attacker's side, after the target's. */
function computerTurn({ session }: ICatalogBattle): readonly IGameEvent[] {
  if (session.getSession().currentState.phase !== GamePhase.WeaponAttack)
    session.runAITurn(GameSide.Opponent);
  const from = session.getSession().events.length;
  session.runAITurn(GameSide.Player);
  return session.getSession().events.slice(from);
}

function goTo({ session }: ICatalogBattle, phase: GamePhase): void {
  do session.advancePhase();
  while (session.getSession().currentState.phase !== phase);
}

const ofType = <T>(events: readonly IGameEvent[], type: GameEventType) =>
  events.filter((event) => event.type === type).map((e) => e.payload as T);

const orders = (events: readonly IGameEvent[]) =>
  ofType<{ order: string }>(events, GameEventType.UnitOrderGiven).map(
    ({ order }) => order,
  );

const stateOf = ({ session }: ICatalogBattle) =>
  session.getSession().currentState.units.attacker;

function chosenModes(
  unit: string,
  distance: number,
  gun: RegExp,
  setting: ICatalogBattleSetting = {},
) {
  const battle = catalogBattle(unit, distance, undefined, [], setting);
  const ids = battle.attacker.weapons
    .filter(({ name }) => gun.test(name))
    .map(({ id }) => id);
  return ofType<IAttackDeclaredPayload>(
    computerTurn(battle),
    GameEventType.AttackDeclared,
  )
    .flatMap(({ weaponAttacks = [] }) => weaponAttacks)
    .filter(({ weaponId }) => ids.includes(weaponId))
    .map(({ mode }) => mode);
}

describe('the computer', () => {
  it('fires bursts, and slugs close by but cluster rounds far away', () => {
    expect(chosenModes(SENTINEL, 4, /ultra/i)).toEqual(['Burst2']);
    expect(chosenModes(ARGUS, 4, /rotary/i)).toEqual(['Burst6']);
    expect(chosenModes(CATAPHRACT, 4, /lb/i)).toEqual(['Direct']);
    expect(chosenModes(CATAPHRACT, 10, /lb/i)).toEqual(['Cluster']);
  });

  it('pulses a RISC laser for a hard shot only', () => {
    expect(chosenModes(TEMPLAR, 9, /laser/i)).toContain('Pulse');
    expect(chosenModes(TEMPLAR, 1, /laser/i)).not.toContain('Pulse');
  });

  it('clears a jammed Rotary and walks at most', () => {
    const battle = catalogBattle(CENTURION, 4);
    const rotary = battle.attacker.weapons.find(({ name }) =>
      /rotary/i.test(name),
    )!;
    battle.fire([rotary.id], [1, 1], { [rotary.id]: 'Burst6' });
    expect(stateOf(battle).jammedWeapons).toEqual([rotary.id]);
    goTo(battle, GamePhase.Movement);
    const turn = computerTurn(battle);
    expect(orders(turn)).toEqual(['clear-jam']);
    expect([MovementType.Walk, MovementType.Stationary]).toContain(
      stateOf(battle).movementThisTurn,
    );
    expect(stateOf(battle).clearingJams).toBe(true);
  });

  it('switches a vibroblade on beside an enemy, strikes, and switches it off', () => {
    const battle = catalogBattle(HACHIWARA, 1, ATLAS);
    const switched = (events: readonly IGameEvent[]) =>
      ofType<{ on: boolean }>(events, GameEventType.EquipmentSwitched).map(
        ({ on }) => on,
      );
    expect(switched(computerTurn(battle))).toEqual([true]);
    goTo(battle, GamePhase.PhysicalAttack);
    expect(
      ofType<IPhysicalAttackDeclaredPayload>(
        computerTurn(battle),
        GameEventType.PhysicalAttackDeclared,
      ).map(({ attackType }) => attackType),
    ).toEqual(['vibroblade']);

    expect(switched(computerTurn(catalogBattle(HACHIWARA, 5, ATLAS)))).toEqual(
      [],
    );
  });

  it.each([
    ['dodges when its own blow would hardly land', 12, ['dodge']],
    ['strikes when it would', 4, []],
  ])('%s', (_name, piloting, expected) => {
    const battle = catalogBattle(ATLAS, 1, ATLAS, [], {
      attackerPilot: { abilities: ['dodge_maneuver'], piloting },
    });
    goTo(battle, GamePhase.PhysicalAttack);
    const events = computerTurn(battle);
    expect(orders(events)).toEqual(expected);
    expect(ofType(events, GameEventType.PhysicalAttackDeclared)).toHaveLength(
      expected.length === 0 ? 1 : 0,
    );
  });
});
