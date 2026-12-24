/**
 * Assigned-design admission (preserve-design-and-campaign-unit-identity
 * task 1.2.2): a roster unit whose library design was deleted, or whose
 * canonical ref left the catalog, stays ready through its verified stored
 * copy - and only that exact instance.
 */

import type {
  AssignedDesignResult,
  AssignedDesignUnit,
} from '@/types/campaign/AssignedDesign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import {
  needsAssignedDesign,
  readLaunchAssignedDesigns,
  pendingAssignedDesignAdmissions,
  resolveAssignedDesignAdmissions,
} from '@/lib/campaign/readiness/assignedDesignAdmission';
import { verifyAssignedCombatDesign } from '@/lib/campaign/readiness/assignedDesignVerdict';
import {
  admitCampaignLaunch,
  admitRosterUnitSource,
  readyCanonicalCatalog,
  UNAVAILABLE_CANONICAL_CATALOG,
} from '@/lib/campaign/readiness/canonicalCatalogAdmission';
import { buildMissionReadinessProjection } from '@/lib/campaign/readiness/missionReadinessProjection';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';

import atlas from '../../../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';
import platoon from '../../../../../../../public/data/units/infantry/foot-platoon-rifle.json';

const CAMPAIGN = 'campaign-1';
const CUSTOM_REF = 'custom-deleted-atlas';
const CANONICAL_REF = 'retired-atlas';
// Both refs are gone from the live catalogs.
const catalog = readyCanonicalCatalog(['atlas-as7-d'], ['custom-live']);

function unit(
  overrides: Partial<IRosterUnitProjection>,
): IRosterUnitProjection {
  return {
    unitId: 'u-custom',
    unitName: 'Pinned Atlas',
    chassisVariant: 'AS7-D',
    unitRef: CUSTOM_REF,
    unitSource: 'custom',
    sourceVersion: 2,
    readiness: 'Ready',
    ...overrides,
  };
}

const customUnit = unit({});
const canonicalUnit = unit({
  unitId: 'u-canonical',
  unitRef: CANONICAL_REF,
  unitSource: 'canonical',
  sourceVersion: undefined,
});

function customCopy(ref = CUSTOM_REF): AssignedDesignResult {
  return {
    kind: 'bound',
    unitSource: 'custom',
    digest: 'a'.repeat(64),
    design: { ...atlas, id: ref },
  };
}

function canonicalCopy(): AssignedDesignResult {
  return {
    kind: 'bound',
    unitSource: 'canonical',
    digest: 'b'.repeat(64),
    design: { ...atlas, id: CANONICAL_REF } as never,
  };
}

function reader(
  answers: Readonly<Record<string, AssignedDesignResult>>,
): jest.Mock<Promise<AssignedDesignResult>, [string, AssignedDesignUnit]> {
  return jest.fn(async (_campaignId: string, asked: AssignedDesignUnit) => {
    const answer = answers[asked.unitId];
    if (!answer) throw new Error(`unexpected read ${asked.unitId}`);
    return answer;
  });
}

function admitWith(
  target: IRosterUnitProjection,
  admissions: Awaited<ReturnType<typeof resolveAssignedDesignAdmissions>>,
  campaignId = CAMPAIGN,
  snapshot = catalog,
) {
  return admitRosterUnitSource({
    ...target,
    catalog: snapshot,
    assignedDesigns: admissions,
    campaignId,
  });
}

function pilot(pilotId: string): ICampaignRosterEntry {
  return {
    pilotId,
    pilotName: pilotId,
    status: CampaignPilotStatus.Active,
    wounds: 0,
    recoveryTime: 0,
    xp: 0,
    campaignXpEarned: 0,
    campaignKills: 0,
    campaignMissions: 0,
    hireDate: new Date('3025-01-01T00:00:00.000Z'),
    primaryRole: CampaignPersonnelRole.PILOT,
    rankIndex: 0,
  };
}

describe('needsAssignedDesign', () => {
  it('asks only for units the ready catalog would refuse', () => {
    expect(needsAssignedDesign(customUnit, catalog)).toBe(true);
    expect(needsAssignedDesign(canonicalUnit, catalog)).toBe(true);
    expect(
      needsAssignedDesign(
        unit({ unitRef: 'custom-live', unitSource: 'custom' }),
        catalog,
      ),
    ).toBe(false);
    expect(
      needsAssignedDesign(
        unit({ unitRef: 'atlas-as7-d', unitSource: 'canonical' }),
        catalog,
      ),
    ).toBe(false);
    expect(needsAssignedDesign(customUnit, { status: 'loading' })).toBe(false);
    expect(needsAssignedDesign(customUnit, UNAVAILABLE_CANONICAL_CATALOG)).toBe(
      false,
    );
    expect(needsAssignedDesign(unit({ unitRef: undefined }), catalog)).toBe(
      false,
    );
    // A recorded source/ref mismatch is refused by the catalog rule itself.
    expect(
      needsAssignedDesign(unit({ unitSource: 'canonical' }), catalog),
    ).toBe(false);
    expect(
      needsAssignedDesign(unit({ unitSource: 'bogus' as never }), catalog),
    ).toBe(false);
  });
});

describe('assigned-design admission', () => {
  it('admits a deleted custom design and a retired canonical ref through their verified copies', async () => {
    const read = reader({
      'u-custom': customCopy(),
      'u-canonical': canonicalCopy(),
    });
    const admissions = await resolveAssignedDesignAdmissions({
      campaignId: CAMPAIGN,
      units: [customUnit, canonicalUnit],
      read,
    });

    expect(read).toHaveBeenCalledTimes(2);
    expect(read).toHaveBeenCalledWith(CAMPAIGN, {
      unitId: 'u-custom',
      unitRef: CUSTOM_REF,
      unitSource: 'custom',
      sourceVersion: 2,
    });
    expect(admitWith(customUnit, admissions)).toEqual({ admitted: true });
    expect(admitWith(canonicalUnit, admissions)).toEqual({ admitted: true });
    // Without the copies, the catalog rules still refuse both.
    expect(admitRosterUnitSource({ ...customUnit, catalog })).toMatchObject({
      blocker: { code: 'roster_source_custom' },
    });
    expect(admitRosterUnitSource({ ...canonicalUnit, catalog })).toMatchObject({
      blocker: { code: 'canonical_ref_missing' },
    });
  });

  it('reads every unit in parallel, not one after another', async () => {
    const resolvers: (() => void)[] = [];
    const read = jest.fn(
      (_campaignId: string, asked: AssignedDesignUnit) =>
        new Promise<AssignedDesignResult>((resolve) => {
          resolvers.push(() =>
            resolve(
              asked.unitId === 'u-custom' ? customCopy() : canonicalCopy(),
            ),
          );
        }),
    );
    const pending = resolveAssignedDesignAdmissions({
      campaignId: CAMPAIGN,
      units: [customUnit, canonicalUnit],
      read,
    });
    await Promise.resolve();
    expect(read).toHaveBeenCalledTimes(2);
    resolvers.forEach((resolve) => resolve());
    await pending;
  });

  it('never lets one bound instance bless another instance of the same ref', async () => {
    const twin = unit({ unitId: 'u-twin' });
    const admissions = await resolveAssignedDesignAdmissions({
      campaignId: CAMPAIGN,
      units: [customUnit],
      read: reader({ 'u-custom': customCopy() }),
    });

    expect(admitWith(twin, admissions)).toMatchObject({
      admitted: false,
      blocker: { code: 'roster_source_custom', subjectId: 'u-twin' },
    });
  });

  it('keeps an unbound instance on the catalog rules', async () => {
    const twin = unit({ unitId: 'u-twin' });
    const admissions = await resolveAssignedDesignAdmissions({
      campaignId: CAMPAIGN,
      units: [twin],
      read: reader({ 'u-twin': { kind: 'unbound' } }),
    });

    expect(admitWith(twin, admissions)).toMatchObject({
      blocker: { code: 'roster_source_custom' },
    });
  });

  it('ignores a verdict whose identity no longer matches the roster unit', async () => {
    const admissions = await resolveAssignedDesignAdmissions({
      campaignId: CAMPAIGN,
      units: [customUnit],
      read: reader({ 'u-custom': customCopy() }),
    });

    expect(
      admitWith({ ...customUnit, sourceVersion: 3 }, admissions),
    ).toMatchObject({
      blocker: { code: 'roster_source_custom' },
    });
    expect(
      admitWith({ ...customUnit, unitRef: 'custom-other' }, admissions),
    ).toMatchObject({ blocker: { code: 'roster_source_custom' } });
  });

  it('ignores verdicts read for a different campaign', async () => {
    const admissions = await resolveAssignedDesignAdmissions({
      campaignId: CAMPAIGN,
      units: [customUnit],
      read: reader({ 'u-custom': customCopy() }),
    });

    expect(admitWith(customUnit, admissions, 'campaign-2')).toMatchObject({
      blocker: { code: 'roster_source_custom' },
    });
    expect(
      admitRosterUnitSource({
        ...customUnit,
        catalog,
        assignedDesigns: admissions,
      }),
    ).toMatchObject({ blocker: { code: 'roster_source_custom' } });
  });

  it('keeps loading and unavailable catalog refusals for bound units', async () => {
    const admissions = await resolveAssignedDesignAdmissions({
      campaignId: CAMPAIGN,
      units: [customUnit, canonicalUnit],
      read: reader({
        'u-custom': customCopy(),
        'u-canonical': canonicalCopy(),
      }),
    });

    expect(
      admitWith(canonicalUnit, admissions, CAMPAIGN, {
        status: 'loading',
      } as never),
    ).toMatchObject({ blocker: { code: 'catalog_loading' } });
    expect(
      admitWith(
        canonicalUnit,
        admissions,
        CAMPAIGN,
        UNAVAILABLE_CANONICAL_CATALOG as never,
      ),
    ).toMatchObject({ blocker: { code: 'catalog_unavailable' } });
    expect(
      admitWith(customUnit, admissions, CAMPAIGN, {
        status: 'loading',
      } as never),
    ).toMatchObject({ blocker: { code: 'roster_source_custom' } });
  });

  it('stops launch when a live listing masks an unreadable assigned copy', async () => {
    const live = unit({ unitId: 'u-live', unitRef: 'custom-live' });
    const read = reader({
      'u-live': {
        kind: 'bound',
        unitSource: 'custom',
        digest: 'c'.repeat(64),
        design: { id: live.unitRef },
      },
    });
    await expect(
      readLaunchAssignedDesigns(CAMPAIGN, [live], read),
    ).rejects.toThrow(/assigned design/);
    const admissions = await resolveAssignedDesignAdmissions({
      campaignId: CAMPAIGN,
      units: [live],
      read,
    });
    expect(admitWith(live, admissions).admitted).toBe(false);
  });

  it('does not bless an unsupported family or a copy the combat parser rejects', async () => {
    const infantry = unit({
      unitId: 'u-infantry',
      unitRef: 'infantry:retired-platoon',
      unitSource: 'canonical',
      sourceVersion: undefined,
    });
    const broken = unit({ unitId: 'u-broken' });
    const admissions = await resolveAssignedDesignAdmissions({
      campaignId: CAMPAIGN,
      units: [infantry, broken],
      read: reader({
        'u-infantry': {
          kind: 'bound',
          unitSource: 'canonical',
          digest: 'c'.repeat(64),
          design: { id: 'retired-platoon', unitType: 'Infantry' } as never,
        },
        'u-broken': {
          kind: 'bound',
          unitSource: 'custom',
          digest: 'd'.repeat(64),
          design: { id: CUSTOM_REF },
        },
      }),
    });

    expect(admitWith(infantry, admissions)).toMatchObject({
      blocker: { code: 'assigned_design_refused' },
    });
    expect(admitWith(broken, admissions)).toMatchObject({
      blocker: { code: 'assigned_design_refused' },
    });
  });

  it('refuses a unit whose assignment read is refused, even when the catalog has it', async () => {
    const live = unit({ unitId: 'u-live', unitRef: 'custom-live' });
    const admissions = await resolveAssignedDesignAdmissions({
      campaignId: CAMPAIGN,
      units: [live, customUnit],
      read: reader({
        'u-live': { kind: 'refused', message: 'copy digest mismatch' },
        'u-custom': { kind: 'refused', message: 'names a different design' },
      }),
    });

    expect(admitWith(live, admissions)).toMatchObject({
      admitted: false,
      blocker: {
        code: 'assigned_design_refused',
        subjectId: 'u-live',
        message: expect.stringContaining('copy digest mismatch'),
      },
    });
    expect(admitWith(customUnit, admissions)).toMatchObject({
      blocker: { code: 'assigned_design_refused' },
    });
  });

  it('turns a thrown read or a duplicate unit id into a refusal', async () => {
    const admissions = await resolveAssignedDesignAdmissions({
      campaignId: CAMPAIGN,
      units: [customUnit, canonicalUnit, { ...canonicalUnit }],
      read: jest.fn(async (_c: string, asked: AssignedDesignUnit) => {
        if (asked.unitId === 'u-custom') throw new Error('offline');
        return canonicalCopy();
      }),
    });

    expect(admitWith(customUnit, admissions)).toMatchObject({
      blocker: {
        code: 'assigned_design_refused',
        message: expect.stringContaining('offline'),
      },
    });
    expect(admitWith(canonicalUnit, admissions)).toMatchObject({
      blocker: { code: 'assigned_design_refused' },
    });
  });

  it('holds catalog misses as pending while their copies load', () => {
    const pending = pendingAssignedDesignAdmissions(CAMPAIGN, [customUnit]);
    expect(admitWith(customUnit, pending)).toMatchObject({
      admitted: false,
      blocker: { code: 'assigned_design_pending' },
    });
  });
});

describe('assigned designs in readiness and launch gates', () => {
  it('lets mission readiness select a bound unit and blocks its unbound twin', async () => {
    const bound = { ...customUnit, pilotId: 'p1' };
    const twin = unit({ unitId: 'u-twin', pilotId: 'p2' });
    const admissions = await resolveAssignedDesignAdmissions({
      campaignId: CAMPAIGN,
      units: [bound, twin],
      read: reader({ 'u-custom': customCopy(), 'u-twin': { kind: 'unbound' } }),
    });

    const projection = buildMissionReadinessProjection({
      campaignId: CAMPAIGN,
      mission: undefined,
      units: [bound, twin],
      pilots: [pilot('p1'), pilot('p2')],
      catalog,
      assignedDesigns: admissions,
    });

    expect(projection.blockedUnitIds).toEqual(['u-twin']);
    expect(projection.selectedRosterUnitIds).toEqual(['u-custom']);
    expect(
      projection.units
        .find((entry) => entry.unit.unitId === 'u-twin')
        ?.reasons.map((reason) => reason.code),
    ).toContain('roster_source_custom');
    expect(projection.canLaunch).toBe(true);
    expect(projection.loading).toBe(false);
  });

  it('reports pending copies as loading in mission readiness', () => {
    const projection = buildMissionReadinessProjection({
      campaignId: CAMPAIGN,
      mission: undefined,
      units: [customUnit],
      catalog,
      assignedDesigns: pendingAssignedDesignAdmissions(CAMPAIGN, [customUnit]),
    });

    expect(projection.loading).toBe(true);
    expect(projection.blockedUnitIds).toEqual(['u-custom']);
  });

  it('admits a campaign launch through the snapshot copies for its own campaign only', async () => {
    const admissions = await resolveAssignedDesignAdmissions({
      campaignId: CAMPAIGN,
      units: [customUnit],
      read: reader({ 'u-custom': customCopy() }),
    });

    expect(
      admitCampaignLaunch({
        snapshot: {
          campaignId: CAMPAIGN,
          catalog,
          assignedDesigns: admissions,
        },
        expected: { campaignId: CAMPAIGN },
        selectedUnits: [customUnit],
      }),
    ).toEqual({ admitted: true });
    expect(
      admitCampaignLaunch({
        snapshot: {
          campaignId: CAMPAIGN,
          catalog,
          assignedDesigns: admissions,
        },
        expected: { campaignId: CAMPAIGN },
        // Same ref, no version: not the instance that was verified.
        selectedUnits: [{ ...customUnit, sourceVersion: undefined }],
      }),
    ).toMatchObject({ blocker: { code: 'roster_source_custom' } });
    expect(
      admitCampaignLaunch({
        snapshot: {
          campaignId: 'campaign-2',
          catalog,
          assignedDesigns: admissions,
        },
        expected: { campaignId: 'campaign-2' },
        selectedUnits: [customUnit],
      }),
    ).toMatchObject({ blocker: { code: 'roster_source_custom' } });
  });
});

it('refuses a platoon in a campaign battle and says why', () => {
  const unitRef = 'infantry:foot-platoon-rifle';
  const verdict = verifyAssignedCombatDesign(unitRef, {
    kind: 'bound',
    unitSource: 'canonical',
    digest: 'c'.repeat(64),
    design: { ...platoon, variant: platoon.model, tonnage: 0 },
  });
  expect(verdict).toEqual({
    kind: 'refused',
    message: expect.stringContaining(
      'campaign battles cannot use infantry or battle armor yet',
    ) as string,
  });
});

it.each([
  ['gunemplacements', 'Gun Emplacement'],
  ['buildings', 'Building'],
  ['handheld', 'Handheld Weapon'],
])('refuses %s in a campaign battle and says why', (family, unitType) => {
  const verdict = verifyAssignedCombatDesign(`${family}:calliope`, {
    kind: 'bound',
    unitSource: 'canonical',
    digest: 'c'.repeat(64),
    design: {
      id: 'calliope',
      chassis: 'Calliope Turret',
      variant: '(2800)',
      unitType,
      tonnage: 0,
    } as never,
  });
  expect(verdict).toEqual({
    kind: 'refused',
    message: expect.stringContaining('are for look-up only') as string,
  });
});
