/** MekHQ's Person.canDrive and canGun, by unit file. */
import { CampaignPersonnelRole as Role } from '@/types/campaign/enums/CampaignPersonnelRole';

import {
  crewTradeOf,
  crewTradeRefusal,
  hasCrewTrade,
  otherTradesNote,
} from '../crewTrade';

it.each([
  [{ unitType: 'BattleMech', configuration: 'Biped' }, Role.PILOT],
  [{ unitType: 'BattleMech', configuration: 'QuadVee' }, Role.PILOT],
  [{ unitType: 'BattleMech', configuration: 'LAM' }, Role.LAM_PILOT],
  [{ unitType: 'Vehicle', motionType: 'Tracked' }, Role.VEHICLE_DRIVER],
  [{ unitType: 'Vehicle', motionType: 'WiGE' }, Role.VEHICLE_DRIVER],
  [{ unitType: 'Vehicle', motionType: 'Submarine' }, Role.VEHICLE_CREW_NAVAL],
  [{ unitType: 'VTOL', motionType: 'VTOL' }, Role.VEHICLE_CREW_VTOL],
  [{ unitType: 'Support Vehicle', motionType: 'VTOL' }, Role.VEHICLE_CREW_VTOL],
  [
    { unitType: 'Support Vehicle', motionType: 'AERODYNE' },
    Role.CONVENTIONAL_AIRCRAFT_PILOT,
  ],
  [{ unitType: 'Aerospace', motionType: 'AERODYNE' }, Role.AEROSPACE_PILOT],
  [{ unitType: 'Conventional Fighter' }, Role.CONVENTIONAL_AIRCRAFT_PILOT],
  [{ unitType: 'Small Craft' }, Role.VESSEL_PILOT],
  [{ unitType: 'Infantry', motionType: 'VTOL' }, Role.SOLDIER],
  [{ unitType: 'BATTLEARMOR' }, Role.BATTLE_ARMOUR],
  [{ unitType: 'ProtoMech' }, Role.PROTOMEK_PILOT],
  [{ unitType: 'Building' }, undefined],
  [null, undefined],
])('%j asks for %s', (design, trade) => {
  expect(crewTradeOf(design)).toBe(trade);
});

it('takes the first or the second role, and old saves as Mech pilots', () => {
  const driver = { primaryRole: Role.VEHICLE_DRIVER };
  expect(hasCrewTrade(driver, Role.PILOT)).toBe(false);
  expect(
    hasCrewTrade({ ...driver, secondaryRole: Role.PILOT }, Role.PILOT),
  ).toBe(true);
  expect(hasCrewTrade({}, Role.PILOT)).toBe(true);
});

it('lets any combat trade take a unit whose trade is not known', () => {
  expect(hasCrewTrade({ primaryRole: Role.SOLDIER }, undefined)).toBe(true);
  expect(hasCrewTrade({ primaryRole: Role.DOCTOR }, undefined)).toBe(false);
});

it('names both trades, and leaves support staff out of the note', () => {
  const kai = { pilotName: 'Kai Marik', primaryRole: Role.VEHICLE_DRIVER };
  const doc = { pilotName: 'Dr. Ohm', primaryRole: Role.DOCTOR };
  expect(crewTradeRefusal(kai, 'Atlas AS7-D', Role.PILOT)).toBe(
    "Kai Marik's trade is Vehicle Driver. Atlas AS7-D needs the trade Pilot.",
  );
  expect(otherTradesNote([kai, doc], 'Atlas AS7-D', Role.PILOT)).toBe(
    'Atlas AS7-D needs the trade Pilot. Free, but of another trade: Kai Marik (Vehicle Driver).',
  );
  expect(otherTradesNote([doc], 'Atlas AS7-D', Role.PILOT)).toBeNull();
});
