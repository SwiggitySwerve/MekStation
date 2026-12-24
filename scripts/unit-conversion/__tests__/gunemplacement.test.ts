/** Gun emplacement source facts. */
import { gunEmplacement } from '../families/gunemplacement';
import { SourceError } from '../python-values';
import { blkUnit, setBlock } from './helpers';

const SOURCE = [
  ['UnitType', 'GunEmplacement'],
  ['Name', 'Calliope Turret'],
  ['Model', '(2800)'],
  ['year', '2800'],
  ['type', 'IS Level 3'],
  ['GUNS Equipment', 'Large Laser\nIS Ammo LRM-5'],
  ['turret', '1'],
  ['quirks', 'rumble_seat'],
].reduce((text, [name, value]) => setBlock(text, name, value), '');

it('converts the guns and states no weight, armor or movement', () => {
  const unit = blkUnit(gunEmplacement, SOURCE);
  expect(unit).toMatchObject({
    id: 'calliope-turret-2800-is-level-3',
    sourceTechType: 'IS Level 3',
    unitType: 'Gun Emplacement',
    techBase: 'INNER_SPHERE',
    year: 2800,
    tonnage: 0,
    isTurret: true,
    equipment: [
      { id: 'large-laser', name: 'Large Laser', location: 'GUNS' },
      { id: 'is-ammo-lrm-5', name: 'IS Ammo LRM-5', location: 'GUNS' },
    ],
    quirks: ['rumble_seat'],
  });
  expect(unit).not.toHaveProperty('armor');
  expect(unit).not.toHaveProperty('movement');
});

it('refuses a file without a year, and equipment MegaMek would drop', () => {
  expect(() => blkUnit(gunEmplacement, setBlock(SOURCE, 'year', null))).toThrow(
    SourceError,
  );
  expect(() =>
    blkUnit(gunEmplacement, setBlock(SOURCE, 'Turret Equipment', 'PPC')),
  ).toThrow(SourceError);
});

it('keeps two designs that share a name apart by their source rating', () => {
  const clan = blkUnit(
    gunEmplacement,
    setBlock(SOURCE, 'type', 'Clan Level 3'),
  );
  const sphere = blkUnit(gunEmplacement, SOURCE);
  expect(clan.id).not.toBe(sphere.id);
  expect(gunEmplacement.fileName('Calliope Turret (2800)', clan)).toBe(
    'Calliope Turret (2800) (Clan Level 3)',
  );
});
