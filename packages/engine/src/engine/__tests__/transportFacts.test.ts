/** What catalog vehicles can carry, and what platoons and squads take up. */
import { GameSide } from '@/types/gameplay';
import { computeInfantryCarryingWeightFromContract } from '@/utils/construction/infantry/carryingWeight';

import { adapted, catalogUnitFiles, readCatalogUnit } from './catalogBattle';

const facts = (file: string) => adapted(file, GameSide.Player, 'unit');

it('gives a vehicle the rooms of its record', () => {
  expect(facts('vehicles/Maxim Heavy Hover Transport').troopRooms).toEqual([
    { kind: 'compartment', space: 3 },
  ]);
  // One foot platoon's quarters weigh 5 tons.
  expect(facts('vehicles/Croyle Systems Cortez Series N').troopRooms).toEqual([
    { kind: 'infantryBay', space: 5 },
  ]);
  expect(
    facts('vehicles/Trireme Infantry Transport').troopRooms?.map(
      ({ kind }) => kind,
    ),
  ).toContain('battleArmorBay');
  expect(facts('vehicles/Manticore Heavy Tank').troopRooms).toBeUndefined();
});

it('weighs a platoon by its living troopers and a squad as it was built', () => {
  expect(facts('infantry/clan-foot-point-anti-mech-flamer').transportMass)
    // 0.085 on foot and 0.015 for the climbing gear (TestInfantry.java:601-650).
    .toEqual({ perTrooper: 0.1, fixed: 0, cubicle: 5 });
  expect(
    facts('battlearmor/Elemental Battle Armor [Laser](Sqd5)').transportMass,
  ).toEqual({ perTrooper: 0, fixed: 5, cubicle: 6 });
  const guns = facts('infantry/clan-field-gun-point-motorized-ac2-basic');
  expect(guns.transportMass).toMatchObject({
    perTrooper: 0.195,
    guns: [6, 6, 6, 6],
    cubicle: 7,
  });
});

it('knows the weight of every catalog platoon', () => {
  // Three hand-written samples have no platoon record and enter no battle.
  const platoons = catalogUnitFiles('infantry').filter(
    (file) => 'platoon' in readCatalogUnit(file),
  );
  expect(platoons.length).toBeGreaterThan(200);
  const wrong = platoons.filter((file) => {
    const { transportMass, structure } = facts(file);
    if (!transportMass) return true;
    const { perTrooper, fixed, guns = [] } = transportMass;
    const troopers = Object.values(structure)[0] ?? 0;
    const whole =
      perTrooper * troopers + fixed + guns.reduce((sum, gun) => sum + gun, 0);
    const recorded = computeInfantryCarryingWeightFromContract(
      readCatalogUnit(file) as Parameters<
        typeof computeInfantryCarryingWeightFromContract
      >[0],
    );
    return !recorded.available || Math.abs(whole - recorded.weightExact) > 1e-9;
  });
  expect(wrong).toEqual([]);
});
