/** Cockpits with more than one crew member, on catalog BattleMechs. */
import { GameEventType, GameSide, type IGameEvent } from '@/types/gameplay';
import { calculateSideInitiativeModifier } from '@/utils/gameplay/initiativeModifiers';

import {
  catalogBattle,
  catalogUnitFiles,
  readCatalogUnit,
  type CatalogUnitFile,
  type ICatalogBattle,
} from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';

const unitFile = (name: string): string =>
  catalogUnitFiles('battlemechs').find((file) => file.endsWith(`/${name}`)) ??
  name;

/** The unit with 3 points of head armour, so a Medium Laser leaves 1 of 3. */
function thinHead(name: string): CatalogUnitFile {
  const unit = readCatalogUnit(unitFile(name));
  const armor = unit.armor as unknown as {
    allocation: Record<string, unknown>;
  };
  return {
    ...unit,
    armor: { ...armor, allocation: { ...armor.allocation, HEAD: 3 } },
  } as unknown as CatalogUnitFile;
}

/** One Atlas Medium Laser to the head, scoring one critical on a cockpit slot. */
function hitCockpit(name: string, seats: 1 | 2): ICatalogBattle {
  const battle = catalogBattle(ATLAS, 2, thinHead(name));
  // Attack 4+4, location 6+6, two rolls for the wound of each seat. Each
  // single die after that is the first of a rolled pair: critical roll 4+4, then
  // slot dice 1 and 3 (the first cockpit slot).
  battle.fire(
    ['atlas-as7-d-medium-laser-1'],
    [
      ...[4, 4, 6, 6],
      ...Array<number>(4 * seats).fill(3),
      ...[4, 1, 4, 1, 1, 1, 3, 1],
    ],
  );
  return battle;
}

const target = (battle: ICatalogBattle) =>
  battle.session.getSession().currentState.units.target;

const initiative = (battle: ICatalogBattle) =>
  calculateSideInitiativeModifier(
    battle.session.getSession().currentState,
    GameSide.Opponent,
  );

describe('A catalog BattleMech with a two-seat cockpit', () => {
  it('survives the first cockpit critical and loses the command console', () => {
    const name = 'BattleMaster BLR-1Gc';
    const before = initiative(catalogBattle(ATLAS, 2, thinHead(name)));
    const battle = hitCockpit(name, 2);

    // Its console's +2 over its Command Mech quirk's +1, then only the quirk.
    expect(before).toBe(2);
    // The slot that was hit kills its own seat (TWGameManager.java:20991-21027).
    expect(target(battle).crewSeats).toEqual(['dead', 'active']);
    expect(target(battle).destroyed).toBe(false);
    expect(initiative(battle)).toBe(1);
  });

  it('is destroyed by a cockpit critical when the cockpit has one seat', () => {
    expect(target(hitCockpit('BattleMaster BLR-1G', 1)).destroyed).toBe(true);
  });
});

describe('A catalog tripod', () => {
  it('rolls piloting with its dedicated pilot and three legs', () => {
    const battle = catalogBattle(
      ATLAS,
      2,
      unitFile("'Battle Tripod' R-H3L-2X"),
    );
    battle.fire(
      ['atlas-as7-d-ac-20-1', 'atlas-as7-d-medium-laser-1'],
      [4, 4, 3, 3, 4, 4, 3, 3],
    );
    // The 20-damage check is rolled at the end of the turn.
    battle.nextWeaponPhase();
    const rolls = battle.session
      .getSession()
      .events.filter(
        ({ type }: IGameEvent) => type === GameEventType.PSRResolved,
      );

    expect(rolls).toHaveLength(1);
    // Piloting 5, -1 dedicated pilot, -1 tripod bonus (TripodMek.java:274-288),
    // +1 for the damage (TWGameManager.java:17885).
    expect(rolls[0].payload).toMatchObject({ targetNumber: 4, modifiers: -1 });
  });
});
