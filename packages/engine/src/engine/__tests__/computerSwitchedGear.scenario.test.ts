/**
 * The computer switches the gear its unit carries, in its own activation and by
 * the orders a player gives: PPC capacitors, a Blue Shield, stealth armor,
 * an ECM suite and a shield.
 */
import { GameEventType, GameSide } from '@/types/gameplay';
import { shieldOrderId } from '@/types/gameplay/GameSessionStatusEvents';

import {
  catalogBattle,
  type ICatalogBattle,
  type ICatalogBattleSetting,
} from './catalogBattle';

const COLOSSUS = 'battlemechs/4-clan-invasion/standard/Colossus CLS-5S';
const QUASIMODO = 'battlemechs/6-dark-age/standard/Quasimodo QSM-3D';
const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';

const ARCHER = 'battlemechs/4-clan-invasion/advanced/Archer ARC-7L';
/** Artemis launchers and a Guardian ECM suite. */
const DEVLIN = 'battlemechs/5-civil-war/standard/Atlas II AS7-D-H (Devlin)';
const BLACK_KNIGHT =
  'battlemechs/6-dark-age/experimental/Black Knight BLK-NT-2Y';
const NIGHTSTAR =
  'battlemechs/4-clan-invasion/standard/Nightstar NSR-9J (Holt)';

/** The computer's weapon turn for the target, which acts first. */
function computerTurn(battle: ICatalogBattle) {
  const from = battle.session.getSession().events.length;
  battle.session.runAITurn(GameSide.Opponent);
  return battle.session.getSession().events.slice(from);
}

const switches = (battle: ICatalogBattle) =>
  computerTurn(battle)
    .filter(({ type }) => type === GameEventType.EquipmentSwitched)
    .map(({ payload }) => payload as { on: boolean; weaponId?: string });

const unitOf = ({ session }: ICatalogBattle) =>
  session.getSession().currentState.units.target;

/** A wall of woods across the column the two units stand in. */
function screened(): ICatalogBattleSetting {
  const open = catalogBattle(ATLAS, 9, COLOSSUS);
  const { position } = unitOf(open);
  return {
    woods: [3, 4, 5].map((step) => ({
      q: position.q,
      r: position.r + step,
    })),
  };
}

describe('a computer-run Colossus CLS-5S', () => {
  it('charges its PPCs while the enemy is out of sight behind woods', () => {
    const battle = catalogBattle(ATLAS, 9, COLOSSUS, [], screened());
    const charged = switches(battle);
    expect(charged.length).toBeGreaterThan(0);
    expect(charged.every(({ on, weaponId }) => on && !!weaponId)).toBe(true);
    battle.nextWeaponPhase();
    expect(Object.values(unitOf(battle).ppcCapacitors ?? {})).toContain(
      'charged',
    );
  });

  it('fires instead when it has a shot', () => {
    const battle = catalogBattle(ATLAS, 9, COLOSSUS);
    const events = computerTurn(battle);
    expect(
      events.some(({ type }) => type === GameEventType.AttackDeclared),
    ).toBe(true);
    const fired = events
      .filter(({ type }) => type === GameEventType.AttackDeclared)
      .flatMap(({ payload }) => (payload as { weapons: string[] }).weapons);
    expect(
      events
        .filter(({ type }) => type === GameEventType.EquipmentSwitched)
        .map(({ payload }) => (payload as { weaponId: string }).weaponId)
        .filter((id) => fired.includes(id)),
    ).toEqual([]);
  });
});

describe('a computer-run Quasimodo QSM-3D', () => {
  it('switches its Blue Shield on against an enemy with PPCs', () => {
    expect(switches(catalogBattle(COLOSSUS, 9, QUASIMODO))).toContainEqual(
      expect.objectContaining({ on: true }),
    );
  });

  it('leaves it off against an enemy without one', () => {
    expect(switches(catalogBattle(ATLAS, 9, QUASIMODO))).toEqual([]);
  });

  it('switches it on once, and leaves it on', () => {
    const battle = catalogBattle(COLOSSUS, 9, QUASIMODO);
    computerTurn(battle);
    battle.nextWeaponPhase();
    expect(unitOf(battle).blueShieldOn).toBe(true);
    expect(switches(battle)).toEqual([]);
  });
});

describe('a computer-run Archer ARC-7L in stealth armor', () => {
  const orders = (battle: ICatalogBattle) =>
    computerTurn(battle)
      .filter(({ type }) => type === GameEventType.StealthArmorSwitched)
      .map(({ payload }) => (payload as { on: boolean }).on);

  it('keeps it on while an enemy fires from beyond short range', () => {
    expect(orders(catalogBattle(ATLAS, 9, ARCHER))).toEqual([]);
  });

  it('switches it off where it stops nothing, once', () => {
    const battle = catalogBattle(ATLAS, 3, ARCHER);
    expect(orders(battle)).toEqual([false]);
    battle.nextWeaponPhase();
    expect(unitOf(battle).stealthArmorOn).toBe(false);
    expect(orders(battle)).toEqual([]);
  });
});

describe('a computer-run Atlas II with Artemis and ECM', () => {
  const orders = (enemy: string, distance: number) =>
    computerTurn(catalogBattle(enemy, distance, DEVLIN))
      .filter(({ type }) => type === GameEventType.UnitOrderGiven)
      .map(({ payload }) => (payload as { order: string }).order);

  it('turns to ECCM when enemy ECM in its reach spoils its missiles', () => {
    expect(orders(NIGHTSTAR, 5)).toEqual(['eccm']);
  });

  it('stays on ECM against an enemy without ECM, or out of its reach', () => {
    expect(orders(ATLAS, 5)).toEqual([]);
    expect(orders(NIGHTSTAR, 9)).toEqual([]);
  });
});

describe('a computer-run Black Knight BLK-NT-2Y with a shield', () => {
  const raise = shieldOrderId('right_arm', 'active');
  const lower = shieldOrderId('right_arm', 'none');

  it('raises it when nothing it fires is behind it', () => {
    // Only the left arm's PPC reaches this far.
    const battle = catalogBattle(ATLAS, 17, BLACK_KNIGHT);
    const events = computerTurn(battle);
    expect(
      events
        .filter(({ type }) => type === GameEventType.EquipmentSwitched)
        .map(({ payload }) => (payload as { weaponId: string }).weaponId),
    ).toEqual([raise]);
    expect(
      events.some(({ type }) => type === GameEventType.AttackDeclared),
    ).toBe(true);
  });

  it('lowers a raised one to fire the weapons behind it', () => {
    const battle = catalogBattle(ATLAS, 3, BLACK_KNIGHT);
    battle.session.switchEquipment('target', true, raise);
    expect(switches(battle).map(({ weaponId }) => weaponId)).toEqual([lower]);
  });

  it('keeps it down while it fires from behind it', () => {
    expect(switches(catalogBattle(ATLAS, 3, BLACK_KNIGHT))).toEqual([]);
  });

  it('keeps it down with an enemy beside it, to punch with that arm', () => {
    expect(switches(catalogBattle(ATLAS, 1, BLACK_KNIGHT))).toEqual([]);
  });
});
