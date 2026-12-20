// @spec openspec/changes/version-battle-turn-sequence/specs/tactical-map-interface/spec.md
import { guidedBattleCatalog } from '@/pages-modules/gameplay/guidedBattleCatalog';
import {
  FiringArc,
  GameSide,
  MovementType,
  type IHexCoordinate,
} from '@/types/gameplay';
import { calculateFiringArc } from '@/utils/gameplay/firingArc';
import { DEFAULT_COMPONENT_DAMAGE } from '@/utils/gameplay/gameState/initialization';
import { calculatePhysicalDamage } from '@/utils/gameplay/physicalAttacks/physicalDamage';
import { determinePhysicalHitLocation } from '@/utils/gameplay/physicalAttacks/resolution';
import { type PhysicalHitTable } from '@/utils/gameplay/physicalAttacks/types';

import {
  CINDER,
  HALYARD,
  LANTERN,
  SORREL,
  WICKER,
  DemoWeapon,
  type IDemoProfile,
} from '../scenario.cast';
import { createDemoLedger } from '../scenario.ledger';
import { prepareDemoMelee } from '../scenario.melee';
import { facingToward, initialUnitState } from '../scenario.units';
import { DemoImpact } from '../types';

const catalog = guidedBattleCatalog();
const at = (profile: IDemoProfile, q: number, r: number): IDemoProfile => ({
  ...profile,
  start: { q, r },
});
const path = (...pairs: [number, number][]): IHexCoordinate[] =>
  pairs.map(([q, r]) => ({ q, r }));
const miss = { toHit: 9, dice: [1, 1] as const, expect: DemoImpact.Miss };
const { Walk, Jump } = MovementType;

function opened(cast: IDemoProfile[], radius = 6) {
  const ledger = createDemoLedger(cast, radius, catalog);
  ledger.initiative(1, [6, 6], [1, 1], GameSide.Player, 'Allies lead.');
  return ledger;
}

describe('Switchback Pass ledger occupancy', () => {
  const lead = at(LANTERN, 0, 0);
  const friend = at(WICKER, 1, 0);
  const foe = at(SORREL, -3, 3);

  it('lets a ground mover pass through a friendly hex', () => {
    const ledger = opened([lead, friend, foe]);
    expect(() =>
      ledger.move(
        lead,
        Walk,
        path([0, 0], [1, 0], [2, 0]),
        foe,
        'Through a friend.',
      ),
    ).not.toThrow();
  });

  it('refuses to end on a hex a friendly unit holds', () => {
    const ledger = opened([lead, friend, foe]);
    expect(() =>
      ledger.move(lead, Walk, path([0, 0], [1, 0]), foe, 'Onto a friend.'),
    ).toThrow(/share a hex/);
  });

  it('refuses to walk through an enemy mech but lets a jump clear it', () => {
    const blocker = at(SORREL, 1, 0);
    expect(() =>
      opened([lead, blocker]).move(
        lead,
        Walk,
        path([0, 0], [1, 0], [2, 0]),
        blocker,
        'Through a foe.',
      ),
    ).toThrow(/enemy/);
    expect(() =>
      opened([lead, blocker]).move(
        lead,
        Jump,
        path([0, 0], [1, 0], [2, 0]),
        blocker,
        'Over a foe.',
      ),
    ).not.toThrow();
  });
});

describe('Switchback Pass ledger melee windows', () => {
  const lead = at(LANTERN, 0, 0);
  const foe = at(SORREL, 2, 0);
  function toRegular() {
    const ledger = opened([lead, foe]);
    ledger.move(lead, Walk, path([0, 0], [1, 0]), foe, 'Close.');
    ledger.move(foe, Walk, path([2, 0], [2, -1]), lead, 'Close.');
    ledger.lockMovement();
    ledger.melee(
      'early',
      'No early attacks',
      'Both walked and neither has Street Fighter.',
    );
    ledger.shot(lead, foe, DemoWeapon.MediumLaser, miss, 'Fire.');
    ledger.shot(foe, lead, DemoWeapon.LargeLaser, miss, 'Fire.');
    ledger.lockShooting();
    return ledger;
  }

  it('refuses to skip an eligible unit before heat', () => {
    const ledger = toRegular();
    ledger.melee('regular', 'Lantern passes', 'Holds.', lead, foe);
    expect(() => ledger.heat('Cool.')).toThrow(/melee/);
  });

  it('orders eligible units by alternating from the first mover after filtering', () => {
    expect(() =>
      toRegular().melee('regular', 'Sorrel passes', 'Holds.', foe, lead),
    ).toThrow(/out of turn/);
    const ledger = toRegular();
    ledger.melee('regular', 'Lantern passes', 'Holds.', lead, foe);
    ledger.melee('regular', 'Sorrel passes', 'Holds.', foe, lead);
    expect(() => ledger.heat('Cool.')).not.toThrow();
  });

  it('refuses an empty window while an eligible unit is in reach', () => {
    expect(() =>
      toRegular().melee('regular', 'No one in reach', 'Nothing.'),
    ).toThrow(/eligible/);
  });

  it('refuses an early melee from a unit that walked without Street Fighter', () => {
    const ledger = opened([lead, foe]);
    ledger.move(lead, Walk, path([0, 0], [1, 0]), foe, 'Close.');
    ledger.move(foe, Walk, path([2, 0], [2, -1]), lead, 'Close.');
    ledger.lockMovement();
    expect(() =>
      ledger.melee('early', 'Lantern passes', 'Holds.', lead, foe),
    ).toThrow();
  });
});

/** Every location the production physical hit tables can return here. */
function reachable(
  table: PhysicalHitTable,
  arc: FiringArc,
): ReadonlySet<string> {
  const found = new Set<string>();
  for (let a = 1; a <= 6; a++)
    for (let b = 1; b <= 6; b++) {
      const dice = [a, b];
      let i = 0;
      found.add(
        determinePhysicalHitLocation(table, () => dice[i++ % 2], { arc }),
      );
    }
  return found;
}

function losses(
  before: Readonly<Record<string, number>>,
  after: Readonly<Record<string, number>>,
): Record<string, number> {
  return Object.fromEntries(
    Object.keys(before)
      .filter((key) => after[key] !== before[key])
      .map((key) => [key, before[key] - after[key]]),
  );
}

describe('Switchback Pass melee contacts', () => {
  it('lands Death From Above on a standing Mek through the production punch table and the attacker on its legs', () => {
    const attacker = initialUnitState(
      at(HALYARD, 0, 0),
      facingToward({ q: 0, r: 0 }, { q: 1, r: 0 }),
    );
    const target = initialUnitState(
      at(SORREL, 1, 0),
      facingToward({ q: 1, r: 0 }, { q: 0, r: 0 }),
    );
    const targetBefore = { ...target.armor };
    const attackerBefore = { ...attacker.armor };
    const { melee, apply } = prepareDemoMelee(
      'early',
      'dfa',
      attacker,
      target,
      {
        mode: Jump,
        path: path([-2, 0], [-1, 0], [0, 0]),
      },
    );
    apply();

    const production = calculatePhysicalDamage({
      attackType: 'dfa',
      attackerTonnage: HALYARD.tonnage,
      targetTonnage: SORREL.tonnage,
      hexesMoved: 2,
      pilotingSkill: 5,
      componentDamage: DEFAULT_COMPONENT_DAMAGE,
    });
    const table = production.hitTable;
    expect(table).toBe('punch');
    const hitArc = calculateFiringArc(
      attacker.position,
      target.position,
      target.facing,
    );
    const onTarget = losses(targetBefore, target.armor);
    for (const location of Object.keys(onTarget))
      expect(reachable(table, hitArc)).toContain(location);
    expect(Object.values(onTarget).reduce((a, b) => a + b, 0)).toBe(
      melee.damage,
    );
    expect(melee.damage).toBe(production.targetDamage);
    expect(melee.selfDamage).toBe(production.attackerDamage);

    const onAttacker = losses(attackerBefore, attacker.armor);
    // Repeated contacts count once per location with all their damage.
    expect(onTarget).toEqual({ left_arm: 5, left_torso: 7, right_arm: 5 });
    expect(onAttacker).toEqual({ left_leg: 6, right_leg: 5 });
    const byLocation = (loss: Record<string, number>) =>
      Object.entries(loss).map(([location, armor]) => ({
        location,
        armor,
        internal: 0,
      }));
    expect(melee.applied?.target).toEqual(
      expect.arrayContaining(byLocation(onTarget)),
    );
    expect(melee.applied?.target).toHaveLength(3);
    expect(melee.applied?.attacker).toEqual(
      expect.arrayContaining(byLocation(onAttacker)),
    );
    expect(melee.applied?.attacker).toHaveLength(2);
    for (const location of Object.keys(onAttacker))
      expect(['left_leg', 'right_leg']).toContain(location);
    expect(Object.values(onAttacker).reduce((a, b) => a + b, 0)).toBe(
      melee.selfDamage,
    );
  });
});

describe('Switchback Pass ledger missile groups', () => {
  function volley(cluster: readonly [number, number]) {
    const lead = at(CINDER, -3, 0);
    const foe = at(SORREL, 3, 0);
    const ledger = opened([lead, foe], 8);
    ledger.move(lead, Walk, path([-3, 0], [-2, 0]), foe, 'Close.');
    ledger.move(foe, Walk, path([3, 0], [2, 0]), lead, 'Close.');
    ledger.lockMovement();
    ledger.melee('early', 'No early attacks', 'Far apart.');
    ledger.shot(
      lead,
      foe,
      DemoWeapon.LRM15,
      {
        toHit: 8,
        dice: [4, 4],
        cluster,
        location: [3, 4],
        at: 'center_torso',
        expect: DemoImpact.Armor,
      },
      'Missiles.',
    );
    ledger.shot(foe, lead, DemoWeapon.LargeLaser, miss, 'Fire.');
    return ledger;
  }

  it('accepts a salvo that lands as one five-missile group', () => {
    expect(() => volley([1, 1]).lockShooting()).not.toThrow();
  });

  it('refuses a salvo that would need a second location roll', () => {
    expect(() => volley([3, 4]).lockShooting()).toThrow(/group/);
  });
});

describe('Switchback Pass ledger weapon range', () => {
  it('refuses a shot beyond the catalog long range', () => {
    const lead = at(LANTERN, -5, 0);
    const foe = at(SORREL, 5, 0);
    const ledger = opened([lead, foe], 12);
    ledger.move(lead, Walk, path([-5, 0], [-6, 0]), foe, 'Back.');
    ledger.move(foe, Walk, path([5, 0], [6, 0]), lead, 'Back.');
    ledger.lockMovement();
    ledger.melee('early', 'No early attacks', 'Far apart.');
    ledger.shot(lead, foe, DemoWeapon.MediumLaser, miss, 'Too far.');
    ledger.shot(foe, lead, DemoWeapon.LargeLaser, miss, 'In range.');
    expect(() => ledger.lockShooting()).toThrow(/out of range/);
  });
});
