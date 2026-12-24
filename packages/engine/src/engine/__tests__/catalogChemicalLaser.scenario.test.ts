/**
 * Chemical lasers are energy weapons fed from ammunition (MegaMek 48fcb2f64a1b
 * CLChemicalLaserWeapon.java:56-72, ChemicalLaserHandler.java:52,
 * AmmoType.java:5951-6030), between catalog units.
 */
import {
  GameEventType,
  GamePhase,
  GameSide,
  type IAttackResolvedPayload,
} from '@/types/gameplay';
import {
  hasAmmoForAI,
  hasAmmoForDamagePreview,
} from '@/utils/gameplay/ammoTracking/weapons';
import { createAmmoConsumedEvent } from '@/utils/gameplay/gameEvents';

import {
  adapted,
  catalogBattle,
  readCatalogUnit,
  type CatalogUnitFile,
} from './catalogBattle';
import { ATLAS, payloads } from './catalogQuirks.test-helpers';
import { recordEvent } from './recordEvent';

const KITE = 'vehicles/Red Kite Attack VTOL';
const BLACK_HAWK = 'battlemechs/6-dark-age/advanced/Black Hawk T';

/** One chemical laser of `source` fired at an Atlas with `dice`. */
function shoot(
  source: string | CatalogUnitFile,
  dice: readonly number[] = [4, 4],
  spent = false,
) {
  const battle = catalogBattle(source, 3, ATLAS);
  const gun = battle.attacker.weapons.find((w) => /chemical/i.test(w.name))!;
  const state = () => battle.session.getSession().currentState.units.attacker;
  const rounds = () =>
    Object.values(state().ammoState ?? {}).reduce(
      (sum, bin) => sum + bin.remainingRounds,
      0,
    );
  if (spent) {
    for (const bin of Object.values(state().ammoState ?? {}))
      recordEvent(battle.session, ({ id, currentState }, sequence) =>
        createAmmoConsumedEvent(
          id,
          sequence,
          currentState.turn,
          GamePhase.WeaponAttack,
          'attacker',
          bin.binId,
          bin.weaponType,
          bin.remainingRounds,
          0,
        ),
      );
  }
  const before = rounds();
  const { events } = battle.fire([gun.id], dice);
  return {
    before,
    drawn: events.filter(({ type }) => type === GameEventType.AmmoConsumed)
      .length,
    left: rounds(),
    fired: payloads<IAttackResolvedPayload>(
      battle,
      GameEventType.AttackResolved,
    ).some(({ weaponId }) => weaponId === gun.id),
    refused: payloads<{ reason: string }>(
      battle,
      GameEventType.AttackInvalid,
    ).map(({ reason }) => reason),
    jammed: state().jammedWeapons?.includes(gun.id) ?? false,
    gone:
      state().componentDamage?.weaponsDestroyed.includes(gun.id) ??
      state().destroyed,
  };
}

describe('a chemical laser once its bins are empty', () => {
  it('is held back by the computer and the previews', () => {
    const [gun] = adapted(KITE, GameSide.Player, 'kite').weapons;
    expect(hasAmmoForAI(gun!, 0)).toBe(false);
    expect(hasAmmoForDamagePreview(gun!, 0)).toBe(false);
    expect(hasAmmoForAI(gun!, 1)).toBe(true);
  });
});

describe.each([
  ['a Red Kite Attack VTOL', KITE, 90],
  ['a Black Hawk T', BLACK_HAWK, 120],
])('a chemical laser of %s', (_name, source, carried) => {
  it('spends a round for each shot', () => {
    expect(shoot(source)).toMatchObject({
      before: carried,
      left: carried - 1,
      drawn: 1,
      fired: true,
    });
  });

  it('stops once its bins are empty', () => {
    expect(shoot(source, [4, 4], true)).toMatchObject({
      drawn: 0,
      fired: false,
      refused: ['OutOfAmmo'],
    });
  });

  it('still fires for a unit recorded without a bin for it', () => {
    const unit = readCatalogUnit(source);
    const without = {
      ...unit,
      equipment: (unit.equipment as readonly { id: string }[]).filter(
        ({ id }) => !/ammo/i.test(id),
      ),
      criticalSlots: Object.fromEntries(
        Object.entries(unit.criticalSlots ?? {}).map(([location, slots]) => [
          location,
          slots.map((slot) => (/ammo/i.test(slot ?? '') ? null : slot)),
        ]),
      ),
    } as CatalogUnitFile;
    expect(shoot(without)).toMatchObject({
      before: 0,
      drawn: 0,
      fired: true,
      refused: [],
    });
  });
});

describe('a Red Kite’s Ammo Feed Problem', () => {
  it('jams a chemical laser on a feed roll of 10', () => {
    expect(shoot(KITE, [1, 1, 5, 5])).toMatchObject({
      jammed: true,
      fired: true,
    });
  });

  it('sets a round off in the gun on a 12', () => {
    expect(shoot(KITE, [1, 1, 6, 6])).toMatchObject({
      jammed: true,
      gone: true,
    });
  });
});
