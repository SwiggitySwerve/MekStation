/**
 * What a TAG mark takes off the spotting penalties (MegaMek 48fcb2f64a1b,
 * ComputeToHit.java:1694-1699, ComputeAttackerToHitMods.java:214-218).
 */
import type {
  IAttackDeclaredPayload,
  IAttackResolvedPayload,
  IGameEvent,
  IToHitModifier,
} from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';
import { paysForSpotting } from '@/utils/gameplay/designatorMarkers';
import { semiGuidedTagPreviewNote } from '@/utils/gameplay/toHit/semiGuidedTagModifiers';

import { catalogBattle, type ICatalogBattle } from './catalogBattle';

const SLING = 'battlemechs/2-star-league/advanced/Sling SL-1G';

function weaponId(battle: ICatalogBattle, name: RegExp): string {
  const found = battle.attacker.weapons.find((w) => name.test(w.name));
  if (!found) throw new Error(`No ${name} weapon`);
  return found.id;
}

/** The modifiers the attacker's `id` was declared with, and its final number. */
function shot(all: readonly IGameEvent[], attackerId: string, id: string) {
  const declared = all
    .filter((event) => event.type === GameEventType.AttackDeclared)
    .map((event) => event.payload as IAttackDeclaredPayload)
    .find((payload) => payload.attackerId === attackerId)!;
  const data = declared.weaponAttacks?.[declared.weapons.indexOf(id)];
  const modifiers: readonly IToHitModifier[] =
    data?.modifiers ?? declared.modifiers;
  const resolved = all
    .filter((event) => event.type === GameEventType.AttackResolved)
    .map((event) => event.payload as IAttackResolvedPayload)
    .find((p) => p.attackerId === attackerId && p.weaponId === id)!;
  return {
    names: modifiers.map(({ name }) => name),
    declared: data?.toHitNumber ?? declared.toHitNumber,
    resolved: resolved.toHitNumber,
  };
}

/** Indirect LRM behind woods; the friend spots and fires its own TAG. */
function indirectVolley(spotterTags: boolean) {
  const woods = [
    { q: -2, r: 1 },
    { q: -2, r: 2 },
  ];
  const battle = catalogBattle(SLING, 8, undefined, [], {
    friend: SLING,
    woods,
  });
  battle.nextWeaponPhase();
  const lrm = weaponId(battle, /LRM 5/);
  const spotterWeapon = weaponId(battle, spotterTags ? /^TAG/ : /LRM 5/);
  battle.session.applyAttack('friend', battle.target.id, [spotterWeapon]);
  const from = battle.session.getSession().events.length;
  const { events } = battle.fire([lrm], [6, 6, 6, 6, 6, 6, 6, 6], {
    [lrm]: 'Indirect',
  });
  const all = [...battle.session.getSession().events.slice(0, from), ...events];
  return shot(all, battle.attacker.id, lrm);
}

describe('a spotter that attacks, and a TAG mark', () => {
  it('costs the indirect shot +1 while the target is unmarked', () => {
    const { declared, resolved } = indirectVolley(false);

    expect(resolved).toBe(declared);
  });

  it('costs nothing once a TAG of the same phase marks the target', () => {
    const { declared, resolved } = indirectVolley(true);

    expect(resolved).toBe(declared - 1);
  });
});

describe('a unit that both tags and spots', () => {
  /** A unit that fires, then spots if asked, then kicks: the number to roll. */
  function kickNumber(weapon: RegExp, spots: boolean): number {
    const battle = catalogBattle(SLING, 1);
    battle.nextWeaponPhase();
    const { session, attacker, target } = battle;
    session.applyAttack(attacker.id, target.id, [weaponId(battle, weapon)]);
    if (spots) session.requestSpot(attacker.id, target.id);
    session.advancePhase();
    session.applyPhysicalAttack(attacker.id, target.id, 'kick');
    const declared = session
      .getSession()
      .events.find(
        (event) => event.type === GameEventType.PhysicalAttackDeclared,
      )!.payload as { toHitNumber: number };
    return declared.toHitNumber;
  }

  it('pays +1 on a kick for spotting', () => {
    expect(kickNumber(/LRM 5/, true)).toBe(kickNumber(/LRM 5/, false) + 1);
  });

  it('pays nothing when it also fired TAG', () => {
    expect(kickNumber(/^TAG/, true)).toBe(kickNumber(/^TAG/, false));
  });
});

describe('a unit that spots and then fires', () => {
  /** The number its LRM 5 needs, with or without spotting first. */
  function volley(spots: boolean) {
    const battle = catalogBattle(SLING, 8);
    battle.nextWeaponPhase();
    const { session, attacker, target } = battle;
    if (spots) session.requestSpot(attacker.id, target.id);
    const from = session.getSession().events.length;
    const lrm = weaponId(battle, /LRM 5/);
    session.applyAttack(attacker.id, target.id, [lrm]);
    session.advancePhase();
    return shot(session.getSession().events.slice(from), attacker.id, lrm);
  }

  it('fires in the same phase at +1 (ComputeAttackerToHitMods.java:213)', () => {
    const plain = volley(false);
    const spotting = volley(true);

    expect(spotting.declared).toBe(plain.declared + 1);
    expect(spotting.resolved).toBe(plain.resolved + 1);
  });
});

it('forgets the TAG shot when the turn ends', () => {
  const battle = catalogBattle(SLING, 3);
  battle.fire([weaponId(battle, /^TAG/)], [6, 6]);
  const attacker = () =>
    battle.session.getSession().currentState.units[battle.attacker.id];

  expect(attacker().firedTag).toBe(true);
  battle.nextWeaponPhase();
  expect(attacker().firedTag).toBeUndefined();
});

it('takes no spotting +1 on a volley that holds a TAG', () => {
  const tag = { id: 'tag-1', name: 'TAG' };

  expect(paysForSpotting({ isSpotting: true }, [tag])).toBe(false);
  expect(paysForSpotting({ isSpotting: true })).toBe(true);
});

it('shows what a TAG hit would leave of an ordinary indirect shot', () => {
  const lines = [
    { name: 'Gunnery', value: 4 },
    { name: 'Indirect fire', value: 2 },
  ];

  expect(semiGuidedTagPreviewNote({ spotterAttacked: true }, lines)?.name).toBe(
    'If TAG Hits: To-Hit 5',
  );
});
