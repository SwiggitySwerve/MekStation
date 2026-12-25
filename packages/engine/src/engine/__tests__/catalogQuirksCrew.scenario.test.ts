/**
 * Quirks of a catalog unit's targeting, ejection seat and flight. MegaMek
 * 48fcb2f64: VariableRangeTargetingMode.java, Mek.java:4691, Aero.java:1585.
 */
import {
  GameEventType,
  GamePhase,
  PSRTrigger,
  type IAttackDeclaredPayload,
  type IPSRResolvedPayload,
  type UnitOrder,
} from '@/types/gameplay';
import {
  availableUnitOrders,
  unitSystemStatus,
} from '@/utils/gameplay/unitOrders';

import {
  catalogBattle,
  readCatalogUnit,
  type CatalogUnitFile,
} from './catalogBattle';
import {
  ATLAS,
  find,
  payloads,
  plain,
  reach,
  unit,
} from './catalogQuirks.test-helpers';

const THUNDER_HAWK = 'Thunder Hawk TDK-7X';

describe('Variable Range Targeting', () => {
  /** A battle in which the shooter is the one to act. */
  function shooting(shooter: CatalogUnitFile, distance: number) {
    const battle = catalogBattle(shooter, distance, ATLAS);
    const first = battle.session.getActiveUnitId();
    if (first === 'target') battle.session.passActivation(first);
    return battle;
  }

  /** The target number of a gauss rifle, a turn after the order if any. */
  function aim(shooter: CatalogUnitFile, distance: number, order?: UnitOrder) {
    const battle = shooting(shooter, distance);
    const state = () => battle.session.getSession().currentState;
    if (order) battle.session.giveUnitOrder('attacker', order);
    battle.nextWeaponPhase();
    const gun = battle.attacker.weapons.find((w) => /gauss/i.test(w.name))!;
    battle.fire([gun.id], []);
    return {
      toHit: payloads<IAttackDeclaredPayload>(
        battle,
        GameEventType.AttackDeclared,
      ).at(-1)!.toHitNumber,
      status: unitSystemStatus(state().units.attacker),
    };
  }

  it.each([
    ['long', 16, -1],
    ['medium', 10, 0],
    ['short', 6, 1],
  ])('starts set to long range: at %s range', (_range, distance, change) => {
    expect(aim(unit(THUNDER_HAWK), distance).toHit).toBe(
      aim(plain(THUNDER_HAWK), distance).toHit! + change,
    );
  });

  it('is set to short range by an order, from the next turn', () => {
    const short = aim(unit(THUNDER_HAWK), 6, 'target-short');
    expect(short.toHit).toBe(aim(unit(THUNDER_HAWK), 6).toHit! - 2);
    expect(short.status).toContain('Variable Range Targeting: Short');
  });

  it('offers the order only to a unit with the quirk', () => {
    const offered = (shooter: CatalogUnitFile) =>
      availableUnitOrders(
        shooting(shooter, 6).session.getSession(),
        'attacker',
      );
    expect(offered(unit(THUNDER_HAWK))).toEqual(['target-short']);
    expect(offered(plain(THUNDER_HAWK))).toEqual([]);
  });
});

it.each([
  ['stays with No Ejection System', unit('Spider SDR-5V'), false],
  ['leaves without it', plain('Spider SDR-5V'), true],
])('a pilot told to eject %s', (_name, spider, leaves) => {
  const { session } = catalogBattle(spider, 5, ATLAS);
  session.ejectUnit('attacker');
  expect(
    session.getSession().currentState.units.attacker.hasEjected === true,
  ).toBe(leaves);
});

it.each([
  ['atmo_flyer', -1],
  ['atmo_instability', 1],
  ['cramped_cockpit', 1],
])('%s changes the control roll of an aircraft', (quirk, change) => {
  const target = (quirks: readonly string[]) => {
    // Each altitude counts as two hexes for a shot from the ground.
    const battle = catalogBattle(find('Firestarter FS9-H'), 1, {
      ...readCatalogUnit(find('Ahab AHB-443', 'aerospace')),
      quirks: [...quirks],
    });
    const laser = battle.attacker.weapons.find((w) => /laser/i.test(w.name))!;
    battle.fire([laser.id], [6, 6, 3, 3, 4, 3]);
    reach(battle, GamePhase.Initiative);
    return payloads<IPSRResolvedPayload>(
      battle,
      GameEventType.PSRResolved,
    ).find(({ reasonCode }) => reasonCode === PSRTrigger.OutOfControl)!
      .targetNumber!;
  };
  expect(target([quirk]) - target([])).toBe(change);
});
