import { randomBytes } from 'node:crypto';

import type { SoloMode } from '@/services/campaignPersistence/SoloCampaignStore';
import type { SerializedCampaignBody } from '@/types/campaign/SerializedCampaign';
import type {
  ISoloCampaignAccess,
  SoloHead,
} from '@/types/campaign/SoloCampaign';
import type { ISoloOperationDesk } from '@/types/campaign/SoloOperations';

import {
  readSoloSource,
  soloDatabase,
} from '@/lib/campaign/authority/soloAuthority';
import { createSoloCampaign } from '@/lib/campaign/authority/soloCampaign';
import { buildSoloEnrollment } from '@/lib/campaign/authority/soloEnrollment';
import { saveSoloProgress } from '@/lib/campaign/authority/soloProgress';
import { registerSoloWorkspace } from '@/lib/campaign/authority/soloWorkspace';
import { getPilotRepository } from '@/services/pilots/PilotRepository';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { CampaignPreset } from '@/types/campaign/CampaignPreset';
import { CampaignType } from '@/types/campaign/CampaignType';
import {
  soloEnrollmentSchema,
  type SoloEnrollment,
} from '@/types/campaign/SoloEnrollment';
import { TerrainPreset } from '@/types/encounter';
import { hashState } from '@/utils/events/hashUtils';

import { campaignOutcome, type ICampaignBattle } from '../campaignBattle';
import {
  launchSoloOperation,
  prepareSoloOperation,
  soloOperationDesk,
} from '../soloOperations';
import { inSoloDatabase, nondefault } from './soloFixture';

/** The owner's own progress write, through the writer a settlement uses. */
export function saveProgress(
  access: ISoloCampaignAccess,
  edit: (body: SerializedCampaignBody) => SerializedCampaignBody,
  updatedAt?: string,
) {
  const db = soloDatabase();
  db.transaction(() => {
    const source = readSoloSource(db, access);
    saveSoloProgress(db, access, source, {
      ...edit(source.record.body),
      updatedAt:
        updatedAt ??
        new Date(
          Date.parse(source.record.body.updatedAt) + 60_000,
        ).toISOString(),
    });
  }).immediate();
}

/** The rows orders added; pay and upkeep for the days have rows of their own. */
export function orderRows<T extends { readonly id: string }>(
  rows: readonly T[],
): readonly T[] {
  return rows.filter((row) => row.id.startsWith('solo-recovery-'));
}

export function soloHeadPosition(head: SoloHead): number {
  return head.kind === 'head' ? head.revision : head.version;
}

export async function expectSameSoloPlay(
  scenario: (mode: SoloMode) => Promise<ICampaignBattle>,
): Promise<void> {
  const snapshot = await inSoloDatabase(() => scenario('snapshot'));
  const journal = await inSoloDatabase(() => scenario('journal'));
  expect(journal.session.config.seed).toBe(snapshot.session.config.seed);
  expect(journal.commands).toEqual(snapshot.commands);
  expect(journal.diceState).toBe(snapshot.diceState);
  expect(journal.session.events.map((event) => event.type)).toEqual(
    snapshot.session.events.map((event) => event.type),
  );
}

/** The unit lost armor but no structure, location or component, and its pilot is fit. */
export function damagedButDeployable(
  battle: ICampaignBattle,
  rosterUnitId = 'alpha',
): boolean {
  const { units, currentState } = battle.session;
  const row = campaignOutcome(battle).roster.find(
    (entry) => entry.rosterUnitId === rosterUnitId,
  )!;
  const opening = units.find((unit) => unit.id === row.unitId)!;
  const { armor, structure } = currentState.units[row.unitId];
  return (
    !row.destroyed &&
    row.destroyedLocations.length === 0 &&
    row.destroyedComponents.length === 0 &&
    // Actuators, engine, gyro and the like are recorded as critical hits.
    !row.criticalHits?.length &&
    row.pilotState.wounds === 0 &&
    Object.entries(opening.campaignCondition!.structure).every(
      ([location, points]) => structure[location] === points,
    ) &&
    Object.entries(opening.campaignCondition!.armor).some(
      ([location, points]) => armor[location] < points,
    )
  );
}

export function freshAccess(campaignId = 'red-thunder') {
  return { campaignId, credential: randomBytes(32).toString('hex') };
}
export function twoUnitCompany(): SoloEnrollment {
  return {
    name: 'Red Thunder',
    description: 'Command lance',
    campaignType: CampaignType.MERCENARY,
    selectedPreset: CampaignPreset.STANDARD,
    selectedUnits: [
      {
        id: 'alpha',
        unitRef: 'atlas-as7-d',
        tonnage: 100,
        name: 'Atlas AS7-D',
      },
      {
        id: 'bravo',
        unitRef: 'hunchback-hbk-4g',
        tonnage: 50,
        name: 'Hunchback HBK-4G',
      },
    ],
    selectedPilots: [
      { id: 'p1', name: 'One' },
      { id: 'p2', name: 'Two' },
      { id: 'reserve', name: 'Three' },
    ],
    pilotAssignments: { alpha: 'p2', bravo: 'p1' },
    selection: nondefault,
  };
}
export const operationSettings = {
  terrain: TerrainPreset.Clear,
  radius: 4,
  turnLimit: 3,
  opponentRef: 'locust-lct-1v',
  rosterUnitIds: ['alpha'],
};

/** A review request for the desk's first offer and force. */
export function deskRequest(
  desk: ISoloOperationDesk,
  commandId: string,
  overrides: object = {},
) {
  return {
    ...operationSettings,
    rosterUnitIds: [...operationSettings.rosterUnitIds],
    ...overrides,
    commandId,
    expected: desk.head,
    offerId: desk.offers[0].id,
    forceId: desk.forces[0].id,
  };
}

/** The pilots of alpha and bravo, the unassigned reserve, and a fresh read of
 * their vault records in that order. */
export function pairPilots(desk: ISoloOperationDesk) {
  const assigned = (unitId: string) =>
    desk.units.find((row) => row.unit.unitId === unitId)!.unit.pilotId!;
  const alphaPilot = assigned('alpha');
  const bravoPilot = assigned('bravo');
  const reserve = desk.pilots.find((pilot) => !pilot.assignedUnitId)!;
  const vault = () =>
    [alphaPilot, bravoPilot, reserve.pilotId].map((pilotId) =>
      getPilotRepository().getById(pilotId),
    );
  return { alphaPilot, bravoPilot, reserve, vault };
}

/** Remaining rounds by bin. */
export const bins = (unit: {
  readonly ammoState?: Readonly<
    Record<string, { readonly binId: string; readonly remainingRounds: number }>
  >;
}) =>
  Object.fromEntries(
    Object.values(unit.ammoState ?? {}).map((bin) => [
      bin.binId,
      bin.remainingRounds,
    ]),
  );

/** Pin the two inputs to the contract market and scenario seed. Let the real
 * wizard enrollment, deployment and engine generate everything else. */
export function enrollSeededPair(
  access: ISoloCampaignAccess,
  mode: SoloMode,
  { currentDate, rngSeed }: { currentDate: string; rngSeed: number },
) {
  const company = twoUnitCompany();
  const [alpha, bravo] = company.selectedUnits;
  const enrollment = soloEnrollmentSchema.parse({
    ...company,
    selectedUnits: [
      {
        ...alpha,
        unitRef: 'locust-lct-1v',
        name: 'Locust LCT-1V',
        tonnage: 20,
      },
      { ...bravo, unitRef: 'atlas-as7-d', name: 'Atlas AS7-D', tonnage: 100 },
    ],
  });
  enrollSeededCompany(access, mode, enrollment, { currentDate, rngSeed });
}

/**
 * Builds the company with fixed dice. The first hiring list is drawn while the
 * company is built, so setting `rngSeed` afterwards would leave it random.
 */
function buildSeededEnrollment(
  campaignId: string,
  enrollment: SoloEnrollment,
  rngSeed: number,
) {
  const dice = new SeededRandom(rngSeed);
  const random = jest
    .spyOn(Math, 'random')
    .mockImplementation(() => dice.next());
  try {
    return buildSoloEnrollment(campaignId, enrollment);
  } finally {
    random.mockRestore();
  }
}

export function enrollSeededCompany(
  access: ISoloCampaignAccess,
  mode: SoloMode,
  enrollment: SoloEnrollment,
  { currentDate, rngSeed }: { currentDate: string; rngSeed: number },
) {
  soloDatabase()
    .transaction(() => {
      const envelope = buildSeededEnrollment(
        access.campaignId,
        enrollment,
        rngSeed,
      );
      const body = {
        ...envelope.body,
        currentDate,
        campaignStartDate: currentDate,
        rngSeed,
      };
      createSoloCampaign(
        { ...envelope, body },
        mode,
        enrollment.selection,
        access.credential,
      );
      registerSoloWorkspace(access, hashState(enrollment));
    })
    .immediate();
}

/** Enrolls the seeded pair on a snapshot campaign and launches both against an Atlas. */
export async function launchSeededPair(rngSeed: number, commandId: string) {
  const access = freshAccess();
  enrollSeededPair(access, 'snapshot', {
    currentDate: '2026-01-01T00:00:00.000Z',
    rngSeed,
  });
  const review = prepareSoloOperation(
    access,
    deskRequest(soloOperationDesk(access), commandId, {
      turnLimit: 10,
      opponentRef: 'atlas-as7-d',
      rosterUnitIds: ['alpha', 'bravo'],
    }),
  );
  return { access, opened: await launchSoloOperation(access, review) };
}

/** A seeded snapshot company whose enemies are one vehicle lance. */
export function enrollAgainstVehicles(rngSeed: number) {
  const access = freshAccess();
  enrollSeededCompany(
    access,
    'snapshot',
    soloEnrollmentSchema.parse(twoUnitCompany()),
    { currentDate: '3025-06-01T00:00:00.000Z', rngSeed },
  );
  saveProgress(access, (body) => ({
    ...body,
    options: {
      ...body.options,
      enemyMechLances: 0,
      enemyMixedLances: 0,
      enemyVehicleLances: 1,
    },
  }));
  return access;
}
