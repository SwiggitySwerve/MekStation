/**
 * @spec openspec/changes/preserve-design-and-campaign-unit-identity/specs/unit-entity-model/spec.md
 * @spec openspec/specs/campaign-refit-and-prestige/spec.md
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { AssignedDesignResult } from '@/types/campaign/AssignedDesign';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';

import atlasDesign from '../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';
import clanAtlasDesign from '../../../../../public/data/units/battlemechs/3-succession-wars/advanced/Atlas C 2.json';
import { loadCampaignRefitDesign } from '../campaignRefitAssignedDesign';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

beforeAll(async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
});

const EDITOR_UNIT_ID = '3f8b2c1e-4d5a-4b6c-9e7f-0a1b2c3d4e5f';
const DIGEST = 'a'.repeat(64);

function rosterUnit(
  overrides: Partial<IRosterUnitProjection> = {},
): IRosterUnitProjection {
  return {
    unitId: 'unit-atlas',
    unitName: 'Roster Atlas',
    chassisVariant: 'AS7-D',
    readiness: 'Ready',
    unitRef: 'atlas-as7-d',
    unitSource: 'canonical',
    ...overrides,
  } as IRosterUnitProjection;
}

function readerReturning(result: AssignedDesignResult) {
  return jest.fn(async () => result);
}

async function load(
  unit: IRosterUnitProjection,
  read: ReturnType<typeof readerReturning>,
) {
  return loadCampaignRefitDesign({
    campaignId: 'campaign-1',
    unit,
    editorUnitId: EDITOR_UNIT_ID,
    rulesLevel: RulesLevel.STANDARD,
    read,
  });
}

describe('loadCampaignRefitDesign', () => {
  it('hydrates the verified canonical copy with its armor, equipment and tech base', async () => {
    const read = readerReturning({
      kind: 'bound',
      unitSource: 'canonical',
      design: atlasDesign as never,
      digest: DIGEST,
    });

    const loaded = await load(rosterUnit(), read);

    expect(read).toHaveBeenCalledWith('campaign-1', {
      unitId: 'unit-atlas',
      unitRef: 'atlas-as7-d',
      unitSource: 'canonical',
      sourceVersion: undefined,
    });
    if (loaded.kind !== 'assigned') throw new Error(JSON.stringify(loaded));
    const { state } = loaded;
    expect(state.id).toBe(EDITOR_UNIT_ID);
    expect(state.tonnage).toBe(100);
    expect(state.techBase).toBe(TechBase.INNER_SPHERE);
    expect(state.rulesLevel).toBe(RulesLevel.STANDARD);
    expect(state.isModified).toBe(false);
    expect(state.librarySave).toBeUndefined();
    expect(state.sourceDefinition).toEqual({
      source: 'canonical',
      id: 'atlas-as7-d',
    });
    // The design's own per-location maxima, not an even spread of the total.
    expect(state.armorAllocation[MechLocation.CENTER_TORSO]).toBe(47);
    expect(state.armorAllocation.centerTorsoRear).toBe(14);
    expect(state.armorAllocation[MechLocation.HEAD]).toBe(9);
    expect(state.armorAllocation[MechLocation.LEFT_LEG]).toBe(41);
    // Equipment identities stay on their recorded locations.
    const lrm = state.equipment.find((item) => item.equipmentId === 'lrm-20');
    expect(lrm?.location).toBe(MechLocation.LEFT_TORSO);
    expect(lrm?.slots?.length).toBeGreaterThan(0);
    expect(
      state.equipment.filter((item) => item.equipmentId === 'medium-laser')
        .length,
    ).toBeGreaterThanOrEqual(2);
  });

  it('hydrates a versioned custom copy with its Clan tech base and pinned version', async () => {
    const design = {
      ...clanAtlasDesign,
      id: 'custom-clan-atlas',
      currentVersion: 7,
    };
    const read = readerReturning({
      kind: 'bound',
      unitSource: 'custom',
      design,
      digest: DIGEST,
    });

    const loaded = await load(
      rosterUnit({
        unitRef: 'custom-clan-atlas',
        unitSource: 'custom',
        sourceVersion: 3,
      }),
      read,
    );

    if (loaded.kind !== 'assigned') throw new Error(JSON.stringify(loaded));
    expect(loaded.state.techBase).toBe(TechBase.CLAN);
    expect(loaded.state.sourceDefinition).toEqual({
      source: 'custom',
      id: 'custom-clan-atlas',
      version: 3,
    });
    expect(loaded.state.librarySave).toBeUndefined();
  });

  it('opens the design a battle would load for a unit with no stored copy', async () => {
    const read = readerReturning({ kind: 'unbound' });
    const catalog = jest
      .spyOn(getCanonicalUnitService(), 'getById')
      .mockResolvedValue(atlasDesign as never);
    const loaded = await load(rosterUnit(), read);
    if (loaded.kind !== 'assigned') throw new Error(JSON.stringify(loaded));
    expect(loaded.state.armorAllocation[MechLocation.CENTER_TORSO]).toBe(47);
    expect(loaded.state.equipment.length).toBeGreaterThan(5);

    // Without its design, a template would strip the unit once refitted.
    catalog.mockResolvedValue(null);
    expect(await load(rosterUnit(), read)).toMatchObject({ kind: 'refused' });
    catalog.mockRestore();
  });

  it('opens the pinned library version for a custom unit with no stored copy', async () => {
    const saved = jest
      .spyOn(customUnitApiService, 'getVersion')
      .mockResolvedValue({
        version: 3,
        savedAt: '',
        notes: null,
        revertSource: null,
        data: { ...clanAtlasDesign, id: 'custom-clan-atlas' } as never,
      });
    const loaded = await load(
      rosterUnit({
        unitRef: 'custom-clan-atlas',
        unitSource: 'custom',
        sourceVersion: 3,
      }),
      readerReturning({ kind: 'unbound' }),
    );
    expect(loaded.kind).toBe('assigned');
    expect(saved).toHaveBeenCalledWith('custom-clan-atlas', 3);
    saved.mockRestore();
  });

  it('keeps the legacy editor without a read when the unit has no design reference', async () => {
    const read = readerReturning({ kind: 'unbound' });
    expect(await load(rosterUnit({ unitRef: undefined }), read)).toEqual({
      kind: 'legacy',
    });
    expect(read).not.toHaveBeenCalled();
  });

  it('refuses when the assigned copy is refused', async () => {
    const read = readerReturning({
      kind: 'refused',
      message: 'Assigned design for unit-atlas could not be verified.',
    });
    expect(await load(rosterUnit(), read)).toEqual({
      kind: 'refused',
      message: 'Assigned design for unit-atlas could not be verified.',
    });
  });

  it('refuses when the read throws', async () => {
    const read = jest.fn(async () => {
      throw new Error('offline');
    });
    const loaded = await load(rosterUnit(), read);
    expect(loaded).toMatchObject({ kind: 'refused' });
  });

  it('refuses an unsupported family without reading', async () => {
    const read = readerReturning({ kind: 'unbound' });
    const loaded = await load(
      rosterUnit({ unitRef: 'vehicles:manticore-heavy-tank' }),
      read,
    );
    expect(loaded).toMatchObject({ kind: 'refused' });
    expect(read).not.toHaveBeenCalled();
  });

  it('refuses a bound copy the unit contract rejects', async () => {
    const read = readerReturning({
      kind: 'bound',
      unitSource: 'canonical',
      design: { id: 'atlas-as7-d', unitType: 'BattleMech' } as never,
      digest: DIGEST,
    });
    expect(await load(rosterUnit(), read)).toMatchObject({ kind: 'refused' });
  });
});
