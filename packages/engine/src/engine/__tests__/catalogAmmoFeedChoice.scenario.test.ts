/**
 * The order that picks the bin a weapon draws from. MegaMek 48fcb2f64 lets
 * the player pick it in the firing phase (AmmoType.java:17165-17206), with no
 * change of kind of round under Static Ammo Feed (:17199-17205).
 */
import type { IAmmoConsumedPayload } from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';
import { equipmentOrders } from '@/utils/gameplay/equipmentSwitch';
import { deriveState } from '@/utils/gameplay/gameState';

import { catalogBattle, type CatalogUnitFile } from './catalogBattle';
import { ATLAS, payloads, plain, unit } from './catalogQuirks.test-helpers';

/** One LRM 15 bin in each side torso. */
const CATAPULT = 'Catapult CPLT-C1';
/** LB 20-X bins of slugs and of clusters in both side torsos. */
const CYGNUS = 'Cygnus 4';

function battleOf(file: CatalogUnitFile) {
  const battle = catalogBattle(file, 6, ATLAS);
  const { session, attacker } = battle;
  session.passActivation(battle.target.id);
  const state = () => session.getSession().currentState.units[attacker.id];
  return { ...battle, state };
}

type Battle = ReturnType<typeof battleOf>;

const feeds = (battle: Battle, weaponId?: string) =>
  equipmentOrders(battle.session.getSession(), battle.attacker.id).filter(
    (order) =>
      order.weaponId?.startsWith(weaponId ? `feed:${weaponId}:` : 'feed:') ===
      true,
  );

function choose(battle: Battle, weaponId: string, label: RegExp): void {
  const order = feeds(battle, weaponId).find((o) => label.test(o.label));
  expect(order).toBeDefined();
  battle.session.switchEquipment(
    battle.attacker.id,
    order!.on,
    order!.weaponId,
  );
}

const weapon = (battle: Battle, id: string) =>
  battle.attacker.weapons.find((w) => w.id.endsWith(id))!.id;

/** The bins the last volley drew from, in firing order. */
function drawn(battle: Battle, weaponIds: string[], modes = {}) {
  const before = payloads<IAmmoConsumedPayload>(
    battle,
    GameEventType.AmmoConsumed,
  ).length;
  battle.fire(weaponIds, [1, 1], modes);
  return payloads<IAmmoConsumedPayload>(battle, GameEventType.AmmoConsumed)
    .slice(before)
    .map(({ binId }) => binId);
}

function nextTurn(battle: Battle): void {
  battle.nextWeaponPhase();
  battle.session.passActivation(battle.target.id);
}

describe('choosing the ammunition a weapon is fed from', () => {
  it('draws from the chosen bin until it is empty, then as before', () => {
    const battle = battleOf(plain(CATAPULT));
    const [first, second] = [
      weapon(battle, 'lrm-15-1'),
      weapon(battle, 'lrm-15-2'),
    ];
    expect(feeds(battle, first).map((o) => o.label)).toEqual([
      'Feed LRM 15 (Left Arm) from Right Torso, 8 rounds',
    ]);
    choose(battle, first, /Right Torso/);
    expect(drawn(battle, [first])).toEqual([
      expect.stringMatching(/^right_torso/),
    ]);
    // The other launcher has no choice of its own.
    nextTurn(battle);
    expect(drawn(battle, [second])).toEqual([
      expect.stringMatching(/^left_torso/),
    ]);
    for (let shot = 1; shot < 8; shot++) {
      nextTurn(battle);
      expect(drawn(battle, [first])).toEqual([
        expect.stringMatching(/^right_torso/),
      ]);
    }
    nextTurn(battle);
    expect(drawn(battle, [first])).toEqual([
      expect.stringMatching(/^left_torso/),
    ]);
  });

  it('narrows the bins of the round the mode fires', () => {
    const battle = battleOf(plain(CYGNUS));
    const gun = weapon(battle, 'lb-20-x-ac-1');
    choose(battle, gun, /from Right Torso Slug/);
    expect(drawn(battle, [gun], { [gun]: 'Cluster' })).toEqual([
      expect.stringMatching(/^left_torso.*cluster/),
    ]);
    nextTurn(battle);
    expect(drawn(battle, [gun])).toEqual([
      expect.stringMatching(/^right_torso-7/),
    ]);
  });

  it('tells the rounds of an ATM apart, also in one location', () => {
    const hellhound = plain('Hellhound 5');
    const rounds = [' HE', ' ER', ''].map((round) => `Clan Ammo ATM-6${round}`);
    const file = {
      ...hellhound,
      criticalSlots: {
        ...hellhound.criticalSlots,
        LEFT_TORSO: hellhound.criticalSlots!.LEFT_TORSO.map((slot) =>
          slot === null ? (rounds.shift() ?? null) : slot,
        ),
      },
    };
    const battle = battleOf(file);
    const launcher = weapon(battle, 'atm-6-1');
    expect(feeds(battle, launcher).map((o) => o.label)).toEqual([
      expect.stringContaining('from Right Arm, '),
      expect.stringContaining('from Left Torso HE, '),
      expect.stringContaining('from Left Torso ER, '),
      expect.stringContaining('from Left Torso, '),
    ]);
    choose(battle, launcher, /Left Torso ER/);
    const [binId] = drawn(battle, [launcher]);
    expect(battle.state().ammoState?.[binId!]?.weaponType).toMatch(/er$/i);
  });

  it('offers nothing when every bin is alike', () => {
    expect(feeds(battleOf(plain('Atlas AS7-D')))).toEqual([]);
  });

  it('offers no other kind of round to a static feed', () => {
    const catapult = plain(CATAPULT);
    const mixed = {
      ...catapult,
      criticalSlots: {
        ...catapult.criticalSlots,
        RIGHT_TORSO: catapult.criticalSlots!.RIGHT_TORSO.map((slot) =>
          slot === 'IS Ammo LRM-15' ? 'IS Ammo LRM-15 Narc-capable' : slot,
        ),
      },
    };
    const free = battleOf(mixed);
    expect(feeds(free, weapon(free, 'lrm-15-1')).map((o) => o.label)).toEqual([
      'Feed LRM 15 (Left Arm) from Right Torso Narc-Capable, 8 rounds',
    ]);
    const stuck = battleOf({
      ...mixed,
      weaponQuirks: { 'LA:2:LRM 15': ['static_feed'] },
    });
    expect(feeds(stuck, weapon(stuck, 'lrm-15-1'))).toEqual([]);
    expect(feeds(stuck, weapon(stuck, 'lrm-15-2'))).toHaveLength(1);
    // The catalog's static feed keeps its choice between bins of one round.
    const cygnus = battleOf(unit(CYGNUS));
    expect(
      feeds(cygnus, weapon(cygnus, 'lb-20-x-ac-1')).map((o) => o.label),
    ).toEqual([
      expect.stringContaining('from Right Torso Slug'),
      expect.stringContaining('from Right Torso Cluster'),
    ]);
  });

  it('rebuilds from the events, and adds nothing to a battle without it', () => {
    const battle = battleOf(plain(CATAPULT));
    const bins = () => {
      const { id, events } = battle.session.getSession();
      return Object.values(
        deriveState(id, JSON.parse(JSON.stringify(events))).units[
          battle.attacker.id
        ].ammoState ?? {},
      );
    };
    expect(bins().some((bin) => 'feeds' in bin)).toBe(false);
    const first = weapon(battle, 'lrm-15-1');
    choose(battle, first, /Right Torso/);
    expect(bins().filter((bin) => bin.feeds?.includes(first))).toHaveLength(1);
    choose(battle, first, /Left Torso/);
    expect(
      bins()
        .filter((bin) => bin.feeds?.includes(first))
        .map(({ location }) => location),
    ).toEqual(['left_torso']);
  });
});
