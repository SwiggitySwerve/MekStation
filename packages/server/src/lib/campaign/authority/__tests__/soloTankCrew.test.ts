/**
 * A tank's crew at the Solo desk: people fill its free seats, can be taken out
 * again, and all of them fight and are credited. Nobody leaves it empty.
 */
import {
  readSoloSource,
  soloDatabase,
} from '@/lib/campaign/authority/soloAuthority';
import { saveSoloProgress } from '@/lib/campaign/authority/soloProgress';
import { enrollSoloWorkspace } from '@/lib/campaign/authority/soloWorkspace';
import {
  restart,
  withSoloDatabase,
} from '@/lib/campaign/battle/__tests__/soloFixture';
import {
  freshAccess,
  operationSettings,
  twoUnitCompany,
} from '@/lib/campaign/battle/__tests__/soloOperationsFixture';
import { commitSoloAction } from '@/lib/campaign/battle/soloEncounter';
import {
  launchSoloOperation,
  prepareSoloOperation,
  soloOperationDesk,
} from '@/lib/campaign/battle/soloOperations';
import { applySoloBattle } from '@/lib/campaign/battle/soloSettlement';
import { loadCrewEquipment } from '@/lib/campaign/personnel/vehicleCrewSize';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { GameSide } from '@/types/gameplay';

import {
  assignSoloPilot,
  reseatSoloCrew,
  unassignSoloPilot,
} from '../soloAssignment';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: jest.requireActual<
    typeof import('@/__tests__/helpers/officialEquipmentDiskReader.test-helpers')
  >('@/__tests__/helpers/officialEquipmentDiskReader.test-helpers')
    .readOfficialEquipmentJson,
}));

withSoloDatabase();

it.each(['snapshot', 'journal'] as const)('%s campaign', async (mode) => {
  await loadCrewEquipment();
  const access = freshAccess();
  const input = twoUnitCompany();
  enrollSoloWorkspace(
    access,
    {
      ...input,
      selectedUnits: [
        {
          id: 'alpha',
          unitRef: 'vehicles:scorpion-light-tank',
          name: 'Scorpion Light Tank',
          tonnage: 25,
        },
        input.selectedUnits[1],
      ],
      selectedPilots: [...input.selectedPilots, { id: 'fourth', name: 'Four' }],
    },
    mode,
  );
  const [, driver, gunner, spare] = soloOperationDesk(access).pilots.map(
    (p) => p.pilotId,
  );
  const db = soloDatabase();
  db.transaction(() => {
    const source = readSoloSource(db, access);
    const { body } = source.record;
    const roster = body.rosterProjection!;
    saveSoloProgress(db, access, source, {
      ...body,
      rosterProjection: {
        ...roster,
        pilots: roster.pilots.map((p) =>
          p.pilotId === gunner || p.pilotId === spare
            ? { ...p, primaryRole: CampaignPersonnelRole.VEHICLE_DRIVER }
            : p,
        ),
      },
    });
  }).immediate();
  const assign = (unitId: string, pilotId: string) =>
    assignSoloPilot(access, {
      kind: 'AssignPilot',
      expected: soloOperationDesk(access).head,
      unitId,
      pilotId,
    });
  const tank = () =>
    soloOperationDesk(access).units.find((u) => u.unit.unitId === 'alpha')!;
  const seats = () =>
    soloOperationDesk(access).pilots.map((p) => p.assignedUnitId);
  const takeOut = (
    pilotId: string,
    expected = soloOperationDesk(access).head,
  ) => unassignSoloPilot(access, { kind: 'UnassignPilot', expected, pilotId });
  expect(tank()).toMatchObject({ unit: { pilotId: driver }, crewSize: 2 });

  // Nobody else is aboard, so the driver cannot simply leave.
  expect(() => takeOut(driver)).toThrow(/needs someone aboard/);
  const { head } = soloOperationDesk(access);
  assign('alpha', gunner);
  restart();
  expect(tank().unit).toMatchObject({ pilotId: driver, crewIds: [gunner] });
  expect(seats()).toEqual(['bravo', 'alpha', 'alpha', undefined]);
  const crewed = soloOperationDesk(access);
  // A retry after a lost reply writes nothing.
  assignSoloPilot(access, {
    kind: 'AssignPilot',
    expected: head,
    unitId: 'alpha',
    pilotId: gunner,
  });
  expect(soloOperationDesk(access)).toEqual(crewed);
  expect(() => assign('alpha', spare)).toThrow(/has no free seat/);
  expect(() => takeOut(gunner, head)).toThrow(/changed/i);

  // They swap seats, and a retry does not swap them back.
  const swap = (crew: string[], expected = soloOperationDesk(access).head) =>
    reseatSoloCrew(access, {
      kind: 'ReseatCrew',
      expected,
      unitId: 'alpha',
      crew,
    });
  expect(() => swap([gunner, spare])).toThrow(/Only the crew of/);
  expect(() => swap([gunner, gunner])).toThrow(/Only the crew of/);
  expect(() => swap([gunner, driver], head)).toThrow(/changed/i);
  swap([gunner, driver]);
  restart();
  expect(tank().unit).toMatchObject({ pilotId: gunner, crewIds: [driver] });
  expect(seats()).toEqual(['bravo', 'alpha', 'alpha', undefined]);
  const swapped = soloOperationDesk(access);
  swap([gunner, driver], crewed.head);
  expect(soloOperationDesk(access)).toEqual(swapped);
  swap([driver, gunner]);

  // The gunner moves up when the driver leaves.
  const manned = soloOperationDesk(access);
  takeOut(driver);
  expect(tank().unit).toMatchObject({ pilotId: gunner });
  expect(tank().unit.crewIds).toBeUndefined();
  const left = soloOperationDesk(access);
  takeOut(driver, manned.head);
  expect(soloOperationDesk(access)).toEqual(left);
  assign('alpha', spare);
  expect(seats()).toEqual(['bravo', undefined, 'alpha', 'alpha']);

  const desk = soloOperationDesk(access);
  const battle = await launchSoloOperation(
    access,
    prepareSoloOperation(access, {
      ...operationSettings,
      commandId: 'crewed',
      expected: desk.head,
      offerId: desk.offers[0].id,
      forceId: desk.forces[0].id,
    }),
  );
  expect(battle.session.units[0]).toMatchObject({ pilotRef: gunner });
  expect(() => takeOut(spare)).toThrow(/pending/i);
  expect(() => swap([spare, gunner])).toThrow(/pending/i);
  commitSoloAction(access, battle.session.id, battle.session.events.length, {
    kind: 'Concede',
    side: GameSide.Player,
  });
  const receipt = applySoloBattle(access, battle.session.id);
  expect(receipt).toMatchObject({ pilotIds: [gunner], crewIds: [spare] });
  expect(tank().crewSize).toBe(2);
});
