import type { IRepairTicket } from '@/types/campaign/RepairTicket';
import type { SerializedCampaignBody } from '@/types/campaign/SerializedCampaign';
import type { ISoloOperationDesk } from '@/types/campaign/SoloOperations';

/**
 * The desk and the launch preview read the same saved roster. A unit the desk
 * offers must launch, and a refused unit must show the refusal as a blocker.
 * @spec openspec/specs/campaign-combat-loop/spec.md
 * @spec openspec/specs/campaign-unit-combat-state/spec.md
 */
import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import {
  readSoloSource,
  soloDatabase,
} from '@/lib/campaign/authority/soloAuthority';
import { saveSoloProgress } from '@/lib/campaign/authority/soloProgress';
import { enrollSoloWorkspace } from '@/lib/campaign/authority/soloWorkspace';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import {
  createInitialCombatState,
  type IUnitCombatState,
} from '@/types/campaign/UnitCombatState';

import {
  cancelSoloOperation,
  prepareSoloOperation,
  soloOperationDesk,
} from '../soloOperations';
import { withSoloDatabase } from './soloFixture';
import {
  freshAccess,
  operationSettings,
  twoUnitCompany,
} from './soloOperationsFixture';

withSoloDatabase();

const CATAPULT = 'catapult-cplt-c1';
const LEFT_BIN = 'left_torso-3-ammo-lrm-15';
const RIGHT_BIN = 'right_torso-3-ammo-lrm-15';
type Mode = 'snapshot' | 'journal';

function catapultCompany() {
  const company = twoUnitCompany();
  return {
    ...company,
    selectedUnits: [
      company.selectedUnits[0],
      { id: 'bravo', unitRef: CATAPULT, tonnage: 65, name: 'Catapult CPLT-C1' },
    ],
  };
}

/** A converted Catapult after a hard fight: armor loss, one empty LRM bin. */
function wornCatapult(unitId: string): IUnitCombatState {
  const design = adaptUnitFromData(
    getNodeCanonicalUnitService().getByIdSync(CATAPULT, { strict: true })!,
  );
  const base = createInitialCombatState({
    unitId,
    armorPerLocation: { ...design.armor, left_torso: 2, head: 4 },
    structurePerLocation: design.structure,
    ammoPerBin: { [LEFT_BIN]: 0, [RIGHT_BIN]: 3 },
  });
  return {
    ...base,
    heatEnd: 0,
    lastCombatOutcomeId: 'earlier',
    lastUpdated: '3025-01-02T00:00:00.000Z',
  };
}

function ticket(
  unitId: string,
  status: IRepairTicket['status'],
  id = 'armor-lt',
): IRepairTicket {
  return {
    ticketId: `earlier:${unitId}:${id}`,
    unitId,
    kind: 'armor',
    location: 'left_torso',
    pointsToRestore: 10,
    expectedHours: 2,
    partsRequired: [],
    source: 'combat',
    matchId: 'earlier',
    createdAt: '3025-01-02T00:00:00.000Z',
    status,
  };
}

/** Save campaign progress through the same writer a settlement uses. */
function saveProgress(
  access: ReturnType<typeof freshAccess>,
  edit: (body: SerializedCampaignBody) => SerializedCampaignBody,
) {
  const db = soloDatabase();
  db.transaction(() => {
    const source = readSoloSource(db, access);
    saveSoloProgress(db, access, source, {
      ...edit(source.record.body),
      updatedAt: '3025-01-02T00:00:00.000Z',
    });
  }).immediate();
}

function enroll(
  mode: Mode,
  edit: (body: SerializedCampaignBody) => SerializedCampaignBody,
) {
  const access = freshAccess(`parity-${mode}`);
  enrollSoloWorkspace(access, catapultCompany(), mode);
  saveProgress(access, edit);
  return access;
}

function withUnit(
  body: SerializedCampaignBody,
  unitId: string,
  patch: {
    readonly state?: IUnitCombatState | null;
    readonly readiness?: 'Ready' | 'Damaged';
    readonly wounds?: number;
    readonly tickets?: readonly IRepairTicket[];
  },
): SerializedCampaignBody {
  const roster = body.rosterProjection!;
  const unit = roster.units.find((row) => row.unitId === unitId)!;
  const states = { ...body.unitCombatStates };
  if (patch.state === null) delete states[unitId];
  else if (patch.state) states[unitId] = patch.state;
  return {
    ...body,
    unitCombatStates: states,
    repairQueue: [...(body.repairQueue ?? []), ...(patch.tickets ?? [])],
    rosterProjection: {
      ...roster,
      units: roster.units.map((row) =>
        row === unit && patch.readiness
          ? { ...row, readiness: patch.readiness }
          : row,
      ),
      pilots: roster.pilots.map((pilot) =>
        pilot.pilotId === unit.pilotId && patch.wounds !== undefined
          ? { ...pilot, wounds: patch.wounds }
          : pilot,
      ),
    },
  };
}

/** Review one unit. A successful review is cancelled so the next one starts clean. */
function review(
  access: ReturnType<typeof freshAccess>,
  unitId: string,
  desk: ISoloOperationDesk,
) {
  const raw = {
    ...operationSettings,
    rosterUnitIds: [unitId],
    commandId: `review-${unitId}`,
    expected: desk.head,
    forceId: desk.forces[0].id,
    offerId: desk.offers[0].id,
  };
  try {
    const launch = prepareSoloOperation(access, raw);
    cancelSoloOperation(access, launch.launchId);
    return { ok: true as const };
  } catch (error) {
    return { ok: false as const, message: (error as Error).message };
  }
}

/** Every unit: the desk blocks it exactly when review refuses it, with that reason. */
function expectParity(access: ReturnType<typeof freshAccess>) {
  const desk = soloOperationDesk(access);
  return desk.units.map((row) => {
    // A cancelled review moves the head, so each review reads it afresh.
    const outcome = review(access, row.unit.unitId, soloOperationDesk(access));
    const blocker = row.reasons.find((reason) => reason.severity === 'blocker');
    expect({
      unitId: row.unit.unitId,
      blocked: row.status === 'blocked',
      message: blocker?.message,
    }).toEqual({
      unitId: row.unit.unitId,
      blocked: !outcome.ok,
      message: outcome.ok ? undefined : outcome.message,
    });
    return {
      unitId: row.unit.unitId,
      status: row.status,
      codes: row.reasons.map((reason) => reason.code),
    };
  });
}

describe.each(['snapshot', 'journal'] as const)(
  '%s desk and launch agree',
  (mode) => {
    it('offers an injured Catapult with a spent bin, queued repairs and armor damage, and launches it', () => {
      const access = enroll(mode, (body) =>
        withUnit(body, 'bravo', {
          state: wornCatapult('bravo'),
          readiness: 'Damaged',
          wounds: 2,
          tickets: [ticket('bravo', 'queued')],
        }),
      );
      const rows = expectParity(access);
      expect(rows.find((row) => row.unitId === 'bravo')).toMatchObject({
        status: 'risky',
        codes: expect.arrayContaining(['repair_queued']),
      });
    });

    it('blocks a Catapult whose saved condition has a destroyed component, and the reserve swap launches', () => {
      const state = wornCatapult('bravo');
      const access = enroll(mode, (body) =>
        withUnit(body, 'bravo', {
          readiness: 'Damaged',
          wounds: 1,
          state: {
            ...state,
            destroyedComponents: [
              {
                location: 'LT',
                slot: 2,
                componentType: 'weapon',
                name: 'LRM 15',
                destroyedAt: 'earlier',
              },
            ],
          },
        }),
      );
      const rows = expectParity(access);
      expect(rows.map((row) => row.status)).toEqual(['eligible', 'blocked']);
    });

    it('blocks a Catapult whose saved condition has a destroyed location', () => {
      const state = wornCatapult('bravo');
      const access = enroll(mode, (body) =>
        withUnit(body, 'bravo', {
          readiness: 'Damaged',
          state: {
            ...state,
            destroyedLocations: ['left_arm'],
            currentStructurePerLocation: {
              ...state.currentStructurePerLocation,
              left_arm: 0,
            },
          },
        }),
      );
      expect(expectParity(access).map((row) => row.status)).toEqual([
        'eligible',
        'blocked',
      ]);
    });

    it('blocks an active repair and still launches the reserve', () => {
      const access = enroll(mode, (body) =>
        withUnit(body, 'bravo', {
          state: wornCatapult('bravo'),
          readiness: 'Damaged',
          tickets: [ticket('bravo', 'in-progress')],
        }),
      );
      expect(expectParity(access).map((row) => row.status)).toEqual([
        'eligible',
        'blocked',
      ]);
    });
  },
);

it('blocks a unit whose roster pilot record names a different unit', () => {
  const access = enroll('snapshot', (body) => {
    const roster = body.rosterProjection!;
    const pilotId = roster.units.find(
      (unit) => unit.unitId === 'bravo',
    )!.pilotId;
    return {
      ...body,
      rosterProjection: {
        ...roster,
        pilots: roster.pilots.map((pilot) =>
          pilot.pilotId === pilotId
            ? { ...pilot, assignedUnitId: 'alpha' }
            : pilot,
        ),
      },
    };
  });
  expect(expectParity(access).map((row) => row.status)).toEqual([
    'eligible',
    'blocked',
  ]);
});

it('blocks a damaged snapshot unit whose saved condition is missing instead of offering it with a warning', () => {
  const access = enroll('snapshot', (body) =>
    withUnit(body, 'bravo', { state: null, readiness: 'Damaged' }),
  );
  expect(expectParity(access).map((row) => row.status)).toEqual([
    'eligible',
    'blocked',
  ]);
});
