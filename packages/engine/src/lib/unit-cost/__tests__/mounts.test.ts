/**
 * Which mounts Clan CASE covers, and items priced from the unit, after MegaMek
 * 48fcb2f64 (Aero.java:1811-1839, AmmoType.java:2069, MiscType.java:1030-1043).
 */
import { aeroEquipmentCost } from '../aeroEquipmentCost';
import { mountsCost, mountsOf, unitPricedItem } from '../mounts';

const priceOf = () => 1_000;
const mounted = (...names: string[]) =>
  mountsOf({
    techBase: 'CLAN',
    equipment: names.map((name, index) => ({
      name,
      location: `L${index}`,
    })),
  });

it('marks a one-shot launcher as explosive, and Gauss ammunition as not', () => {
  const explosive = new Set<string>();
  mountsCost(
    mounted('CLGauss Ammo', 'CLSRM6 (OS)'),
    () => undefined,
    priceOf,
    new Set(),
    explosive,
  );
  expect(Array.from(explosive)).toEqual(['L1']);
});

it('gives a Clan fighter CASE for the rounds in a rocket launcher', () => {
  const cost = (clan: boolean) =>
    aeroEquipmentCost(
      {
        techBase: 'CLAN',
        tonnage: 50,
        equipment: [{ name: 'RocketLauncher20Prototype', location: 'NOS' }],
      },
      clan,
      priceOf,
      new Set(),
    );
  expect(cost(true) - cost(false)).toBe(50_000);
});

it('prices fire control on the weapons, the C3 master among them', () => {
  const price = unitPricedItem('advancedfirecontrol', {
    tonnage: 50,
    size: 0,
    mounts: mounted('CLERMediumLaser', 'ISC3MasterUnit'),
    priceOf,
    unpriced: new Set(),
  });
  expect(price).toBe(200);
});
