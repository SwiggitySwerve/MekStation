/**
 * A .blk platoon with a field gun the equipment catalog lacks is refused, and
 * the refusal names the gun.
 *
 * @jest-environment node
 */
import { importBLKDefinition } from '../importBLKDefinition';

const platoon = (guns: string): string =>
  Object.entries({
    UnitType: 'Infantry',
    Name: 'Gun Platoon',
    Model: '(Field Guns)',
    year: '3067',
    type: 'IS Level 3',
    motion_type: 'Leg',
    squad_size: '7',
    squadn: '4',
    Primary: 'InfantryAssaultRifle',
    'Field Guns Equipment': guns,
  })
    .map(([tag, value]) => `<${tag}>\n${value}\n</${tag}>\n`)
    .join('\n');

it('imports the platoon with a gun the catalog has', async () => {
  const result = await importBLKDefinition(platoon('ISAC5\nIS Ammo AC/5'));
  expect(result.success).toBe(true);
});

it('names the gun the catalog lacks', async () => {
  const result = await importBLKDefinition(
    platoon('Light Auto Cannon/30\nIS Ammo LAC/10'),
  );
  if (result.success) throw new Error('imported a gun it cannot weigh');
  expect(result.error.validationErrors).toContain(
    'Field guns equipment not in the equipment catalog: Light Auto Cannon/30',
  );
});
