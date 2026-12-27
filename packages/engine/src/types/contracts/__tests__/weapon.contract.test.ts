/** Every weapon catalog file below meets the weapon contract. */

import fs from 'node:fs';
import path from 'node:path';

import { WeaponContract } from '@/types/contracts';

const REPO_ROOT = path.resolve(__dirname, '../../../../../..');
const WEAPONS_DIR = path.join(
  REPO_ROOT,
  'public',
  'data',
  'equipment',
  'official',
  'weapons',
);

interface IRawWeaponFile {
  $schema?: string;
  version?: string;
  generatedAt?: string;
  count?: number;
  items: unknown[];
}

function loadWeaponFile(fileName: string): IRawWeaponFile {
  const fullPath = path.join(WEAPONS_DIR, fileName);
  const raw = fs.readFileSync(fullPath, 'utf-8');
  return JSON.parse(raw) as IRawWeaponFile;
}

// One file for each kind of weapon the schema tells apart.
const FIXTURES = [
  { file: 'energy-laser.json', label: 'Energy/Laser' },
  { file: 'energy-ppc.json', label: 'Energy/PPC' },
  { file: 'ballistic-autocannon.json', label: 'Ballistic/Autocannon' },
  { file: 'ballistic-machinegun.json', label: 'Ballistic/MachineGun' },
  { file: 'missile-lrm.json', label: 'Missile/LRM' },
] as const;

describe('WeaponContract round-trip', () => {
  for (const fixture of FIXTURES) {
    describe(`${fixture.label} (${fixture.file})`, () => {
      const file = loadWeaponFile(fixture.file);

      it('has a non-empty `items` array', () => {
        expect(Array.isArray(file.items)).toBe(true);
        expect(file.items.length).toBeGreaterThan(0);
      });

      it('parses every weapon through WeaponContract', () => {
        const failures: { index: number; id: unknown; issues: unknown }[] = [];

        file.items.forEach((item, index) => {
          const id = (item as { id?: unknown })?.id;
          const result = WeaponContract.safeParse(item);
          if (!result.success) {
            failures.push({
              index,
              id,
              issues: result.error.issues,
            });
          }
        });

        if (failures.length > 0) {
          throw new Error(
            `WeaponContract.safeParse failed for ${failures.length} item(s) in ${fixture.file}:\n` +
              JSON.stringify(failures.slice(0, 3), null, 2),
          );
        }
        expect(failures).toHaveLength(0);
      });
    });
  }

  it('rejects a weapon with an unknown category (negative control)', () => {
    // Negative control proves the schema is actually rejecting things
    // and not just returning success on every input.
    const bogus = {
      id: 'fake-weapon',
      name: 'Fake Weapon',
      category: 'Nonsense',
      subType: 'X',
      techBase: 'INNER_SPHERE',
      rulesLevel: 'STANDARD',
      damage: 1,
      heat: 0,
      ranges: { minimum: 0, short: 1, medium: 2, long: 3 },
      weight: 1,
      criticalSlots: 1,
      costCBills: 1,
      battleValue: 1,
      introductionYear: 3000,
    };
    const result = WeaponContract.safeParse(bogus);
    expect(result.success).toBe(false);
  });
});
