/**
 * A unit whose working weapons deal under 5 damage and reach under 6 hexes is
 * crippled, unless it began that way (`crippledUnit.ts`). Weapons out of
 * ammunition do not work.
 */
import type { IGameEvent } from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';
import { isUnitCrippled } from '@/utils/gameplay/crippledUnit';
import { deriveState } from '@/utils/gameplay/gameState';
import { forcedWithdrawalReasonFor } from '@/utils/gameplay/morale';

import {
  catalogBattle,
  readCatalogUnit,
  type CatalogUnitFile,
  type ICatalogBattle,
} from './catalogBattle';

/** An AC/10 with ten rounds and a Small Laser. */
const URBANMECH = 'battlemechs/2-star-league/standard/UrbanMech UM-R60';
const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';

/** The UrbanMech with only the weapons of these names. */
function armedWith(pattern: RegExp): CatalogUnitFile {
  const unit = readCatalogUnit(URBANMECH);
  const equipment = unit.equipment as readonly { readonly id: string }[];
  return {
    ...unit,
    equipment: equipment.filter((item) => pattern.test(item.id)),
  } as CatalogUnitFile;
}

const attacker = (battle: ICatalogBattle) =>
  battle.session.getSession().currentState.units.attacker;

/** Fire the autocannon and miss, turn after turn. */
function fireAutocannon(battle: ICatalogBattle, rounds: number): void {
  const cannon = battle.attacker.weapons.find((w) => /ac-10/.test(w.id));
  if (!cannon) throw new Error('No autocannon');
  for (let round = 0; round < rounds; round++) {
    battle.fire([cannon.id], [1, 1]);
    battle.nextWeaponPhase();
  }
}

describe('a unit left with weak weapons', () => {
  it('is crippled once its autocannon runs out, live and from the log', () => {
    const battle = catalogBattle(URBANMECH, 3, ATLAS);
    fireAutocannon(battle, 9);
    expect(isUnitCrippled(attacker(battle))).toBe(false);
    fireAutocannon(battle, 1);

    expect(isUnitCrippled(attacker(battle))).toBe(true);
    // Forced Withdrawal reads the same rule.
    expect(forcedWithdrawalReasonFor(attacker(battle), undefined)).toBe(
      'crippled',
    );
    const { id, events } = battle.session.getSession();
    const folded = deriveState(id, JSON.parse(JSON.stringify(events)));
    expect(isUnitCrippled(folded.units.attacker)).toBe(true);
  });

  it('keeps the old answer in a battle recorded without the weapon facts', () => {
    const battle = catalogBattle(URBANMECH, 3);
    fireAutocannon(battle, 10);
    const { id, events } = battle.session.getSession();
    const recorded = JSON.parse(JSON.stringify(events)) as IGameEvent[];
    for (const event of recorded) {
      if (event.type !== GameEventType.GameCreated) continue;
      const { units } = event.payload as {
        units: { weaponFirepowerById?: unknown }[];
      };
      for (const unit of units) delete unit.weaponFirepowerById;
    }

    expect(isUnitCrippled(deriveState(id, recorded).units.attacker)).toBe(
      false,
    );
  });

  it('is not crippled when it was built that way', () => {
    const battle = catalogBattle(armedWith(/small-laser/), 3);

    expect(isUnitCrippled(attacker(battle))).toBe(false);
  });
});
