/**
 * Missile rack identification owner.
 *
 * The runner (`weaponAttackFiringModeProjectiles`) and the selected-AMS session
 * path (`gameSessionAttackResolution.ams`) each carried their own copy of the
 * rack-size read and the missile classifier. The reference functions below are
 * those copies, frozen as oracles, so the shared owner is proven to answer the
 * same for every id/name pair the firing side can present. Rocket launchers
 * are the one family those copies missed.
 */
import { WEAPON_CATALOG_FILES } from '@/utils/construction/equipmentBVCatalogData';

import {
  clusterRackSize,
  isMissileClusterWeapon,
  missileRackSize,
  projectileDamageGroups,
  weaponClusterModifier,
} from '../clusterWeapons';
import { isMissileWeapon } from '../specialWeaponMechanics';

function baseId(id: string): string {
  const match = id.match(/^(.+)-(\d+)$/);
  return match ? match[1] : id;
}

// Runner copy (IWeapon-shaped), frozen.
function runnerRackSize(id: string, name: string): number | undefined {
  const pattern = /(?:lrm|srm|mrm|atm|mml)[\s-]?(\d+)/i;
  for (const candidate of [baseId(id), id, name]) {
    const match = candidate.match(pattern);
    if (!match) continue;
    const size = parseInt(match[1], 10);
    if (Number.isFinite(size) && size > 0) return size;
  }
  return undefined;
}
function runnerIsMissile(id: string, name: string): boolean {
  const base = baseId(id);
  return (
    isMissileWeapon(base) ||
    isMissileWeapon(name) ||
    /\bmml[\s-]?\d+/i.test(`${base} ${name}`)
  );
}

// Session copy (id/name shaped), frozen.
function sessionRackSize(id: string, name: string): number | null {
  for (const candidate of [baseId(id), id, name]) {
    const match = candidate.match(/(?:lrm|srm|mrm|atm|mml)[\s-]?(\d+)/i);
    if (!match) continue;
    const rackSize = Number.parseInt(match[1], 10);
    if (Number.isFinite(rackSize) && rackSize > 0) return rackSize;
  }
  return null;
}
function sessionIsMissile(id: string, name: string): boolean {
  return (
    isMissileWeapon(baseId(id)) ||
    isMissileWeapon(name) ||
    /\bmml[\s-]?\d+/i.test(`${id} ${name}`)
  );
}

const CATALOG_PAIRS: readonly (readonly [string, string])[] =
  WEAPON_CATALOG_FILES.flatMap((file) =>
    (file.items ?? []).map(
      (item) => [String(item.id), String(item.name)] as const,
    ),
  );

const HAND_PAIRS: readonly (readonly [string, string])[] = [
  ['lrm-20', 'LRM 20'],
  ['lrm-15-3', 'LRM 15'],
  ['w-0', 'LRM 15'],
  ['w-0', 'Streak SRM 4'],
  ['mml-7-0', 'MML 7'],
  ['clan-streak-srm-4-2', 'Streak SRM 4'],
  ['lrm-ammo-0', 'LRM Ammo'],
  ['lrm-0', 'LRM'],
  ['ac-20-0', 'Autocannon/20'],
  ['lb-10-x-0', 'LB 10-X AC'],
  ['uac-5-0', 'Ultra AC/5'],
  ['rac-5-0', 'Rotary AC/5'],
  ['mrm-40-0', 'MRM 40'],
  ['LRM-10-0', 'LRM 10'],
  ['medium-laser-0', 'Medium Laser'],
  ['x-0', 'Thunderbolt 20'],
  ['cllrm16-0', 'LRM 16'],
  ['', ''],
];

describe('missile rack identification owner', () => {
  const isRocket = ([, name]: readonly [string, string]): boolean =>
    /rocket launcher \d/i.test(name);
  // The copies predate the torpedo launchers' own names (torpedoNames.test.ts).
  const isTorpedo = ([, name]: readonly [string, string]): boolean =>
    /\b[ls]rt \d/i.test(name);
  // The copies took this torpedo launcher for an SRM by its id alone; a
  // weapon's type now comes from its own name (#3754).
  const pairs = [...CATALOG_PAIRS, ...HAND_PAIRS].filter(
    (pair) => !isRocket(pair) && !isTorpedo(pair) && pair[0] !== 'srmt1os',
  );

  it('covers the whole catalog plus the hand-picked edge cases', () => {
    expect(CATALOG_PAIRS.length).toBeGreaterThan(400);
    expect(pairs.length).toBeGreaterThan(400);
  });

  it('reads the same rack as the runner and the session copies', () => {
    for (const [id, name] of pairs) {
      const owner = missileRackSize(id, name);
      expect([id, name, owner]).toEqual([id, name, runnerRackSize(id, name)]);
      expect([id, name, owner ?? null]).toEqual([
        id,
        name,
        sessionRackSize(id, name),
      ]);
    }
  });

  it('classifies the same weapons as the runner and the session copies', () => {
    for (const [id, name] of pairs) {
      const owner = isMissileClusterWeapon(id, name);
      expect([id, name, owner]).toEqual([id, name, runnerIsMissile(id, name)]);
      expect([id, name, owner]).toEqual([id, name, sessionIsMissile(id, name)]);
    }
  });

  it('reads hydrated mount ids and rejects non-missile cluster weapons', () => {
    expect(missileRackSize('lrm-16-0', 'LRM 16')).toBe(16);
    expect(missileRackSize('streak-srm-4-2', 'Streak SRM 4')).toBe(4);
    expect(missileRackSize('lrm-20', 'LRM 20')).toBe(20);
    expect(missileRackSize('uac-5-0', 'Ultra AC/5')).toBeUndefined();
    expect(missileRackSize('rac-5-0', 'Rotary AC/5')).toBeUndefined();
    expect(missileRackSize('lb-10-x-0', 'LB 10-X AC')).toBeUndefined();
    expect(isMissileClusterWeapon('lrm-16-0', 'LRM 16')).toBe(true);
    expect(isMissileClusterWeapon('uac-5-0', 'Ultra AC/5')).toBe(false);
    expect(isMissileClusterWeapon('rac-5-0', 'Rotary AC/5')).toBe(false);
    expect(isMissileClusterWeapon('lb-10-x-0', 'LB 10-X AC')).toBe(false);
  });

  it('reads every rocket launcher as a missile rack', () => {
    const rockets = CATALOG_PAIRS.filter(isRocket);
    expect(rockets.length).toBeGreaterThan(8);
    for (const [id, name] of rockets) {
      const size = Number(/(\d+)$/.exec(name)?.[1]);
      expect([id, missileRackSize(id, name)]).toEqual([id, size]);
      expect([id, missileRackSize(`${id}-3`, name)]).toEqual([id, size]);
      expect(isMissileClusterWeapon(id, name)).toBe(true);
    }
  });

  it('reads a Hyper-Assault Gauss rifle as a rack that is no missile', () => {
    for (const size of [20, 30, 40]) {
      expect(clusterRackSize(`hag${size}-1`, `HAG/${size}`)).toBe(size);
      expect(missileRackSize(`hag${size}-1`, `HAG/${size}`)).toBeUndefined();
      expect(isMissileClusterWeapon(`hag${size}`, `HAG/${size}`)).toBe(false);
    }
    expect(clusterRackSize('smg-j-15-hagel', 'SMG (J-15 Hagel)')).toBe(
      undefined,
    );
  });

  // ISSilverBulletGauss.java:80,123 and LBXHandler.java, MegaMek 48fcb2f64.
  it('scatters a Silver Bullet Gauss shot one pellet to a location', () => {
    const weaponId = 'marauder-mad-11d-sbgr-1';
    const weaponName = 'Silver Bullet Gauss Rifle';

    expect(clusterRackSize(weaponId, weaponName)).toBe(15);
    expect(isMissileClusterWeapon(weaponId, weaponName)).toBe(false);
    expect(
      projectileDamageGroups({
        weaponId,
        weaponName,
        perProjectile: 1,
        landedDamage: 3,
        optionalRules: undefined,
      }),
    ).toEqual([1, 1, 1]);
    expect(clusterRackSize('gauss-rifle-1', 'Gauss Rifle')).toBeUndefined();
  });

  it('shifts the cluster roll by the weapon and its range', () => {
    const hag = (range?: number) =>
      weaponClusterModifier('hag20-0', 'HAG/20', range);
    expect([8, 9, 16, 17].map(hag)).toEqual([2, 0, 0, -2]);
    expect(hag()).toBe(0);
    expect(
      weaponClusterModifier(
        'clrocketlauncher10prototype-registry-0',
        'Prototype Rocket Launcher 10',
        3,
      ),
    ).toBe(-1);
    expect(weaponClusterModifier('rl10-0', 'Rocket Launcher 10', 3)).toBe(0);
  });
});
