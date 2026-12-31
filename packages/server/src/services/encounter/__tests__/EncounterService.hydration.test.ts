import type { IUpdateEncounterInput } from '@/types/encounter';

import {
  type IForce,
  ForcePosition,
  ForceStatus,
  ForceType,
} from '@/types/force';
import { logger } from '@/utils/logger';

const mockForces = new Map<string, IForce>();

jest.mock('@/services/forces/ForceRepository', () => ({
  getForceRepository: () => ({
    exists: (id: string) => mockForces.has(id),
    getForceById: (id: string) => mockForces.get(id) ?? null,
    getForcesByIds: () => mockForces,
    getAllForces: () => Array.from(mockForces.values()),
  }),
}));

import {
  getEncounterRepository,
  resetEncounterRepository,
} from '@/services/encounter/EncounterRepository';
import {
  getEncounterService,
  resetEncounterService,
} from '@/services/encounter/EncounterService';
import { calculateStats } from '@/services/forces/ForceRepository.helpers';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';

/** A stored encounter that names these forces, with or without their rows. */
function storedEncounter(input: IUpdateEncounterInput): string {
  const repository = getEncounterRepository();
  const { id } = repository.createEncounter({ name: 'Hydration Fixture' });
  if (!id || !repository.updateEncounter(id, input).success)
    throw new Error('Could not store the encounter');
  return id;
}

function makeForce(id: string, name: string): IForce {
  return {
    id,
    name,
    forceType: ForceType.Lance,
    status: ForceStatus.Active,
    childIds: [],
    assignments: [],
    stats: {
      totalBV: 4500,
      totalTonnage: 200,
      assignedPilots: 4,
      assignedUnits: 4,
      emptySlots: 0,
      averageSkill: { gunnery: 4, piloting: 5 },
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

describe('EncounterService.hydrateEncounter — orphaned reference repair', () => {
  let warnSpy: jest.SpyInstance;

  beforeEach(() => {
    getSQLiteService({ path: ':memory:' }).initialize();
    mockForces.clear();
    resetEncounterService();
    warnSpy = jest.spyOn(logger, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    warnSpy.mockRestore();
    resetEncounterRepository();
    resetSQLiteService();
  });

  it('hydrates a valid forceId without warning', () => {
    mockForces.set('force-good', makeForce('force-good', 'Alpha Lance'));
    const id = storedEncounter({ playerForceId: 'force-good' });

    const result = getEncounterService().getEncounter(id);

    expect(result?.playerForce).toEqual({
      forceId: 'force-good',
      forceName: 'Alpha Lance',
      totalBV: 4500,
      unitCount: 4,
    });
    expect(warnSpy).not.toHaveBeenCalled();
  });

  // The enemy's size is worked out from these two numbers.
  it('counts a unit that starts aboard another in Battle Value and size', () => {
    const values = { platoon: 80, carrier: 250, mek: 1500 };
    const assignments = Object.keys(values).map((unitId, index) => ({
      id: `slot-${unitId}`,
      pilotId: null,
      unitId,
      position: ForcePosition.Member,
      slot: index + 1,
    }));
    mockForces.set('force-good', {
      ...makeForce('force-good', 'Alpha Lance'),
      assignments,
      stats: calculateStats(assignments, {}, (unitId) => ({
        bv: values[unitId as keyof typeof values],
        tonnage: 10,
      })),
    });
    const id = storedEncounter({ playerForceId: 'force-good' });
    const { mapConfig } = getEncounterService().getEncounter(id)!;
    for (const aboard of [undefined, { 'slot-platoon': 'slot-carrier' }]) {
      if (aboard)
        getEncounterRepository().updateEncounter(id, {
          mapConfig: { ...mapConfig, aboard },
        });
      const read = getEncounterService().getEncounter(id);
      expect(read?.mapConfig.aboard).toEqual(aboard);
      expect(read?.playerForce).toMatchObject({ totalBV: 1830, unitCount: 3 });
    }
  });

  it('replaces an orphaned playerForce with null and warns once', () => {
    // No mockForces.set — getForceById will return null for the stored id.
    const id = storedEncounter({ playerForceId: 'force-deleted' });

    const result = getEncounterService().getEncounter(id);

    expect(result?.playerForce).toBeNull();
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledWith(
      '[encounter] orphaned force reference',
      {
        encounterId: id,
        forceId: 'force-deleted',
        side: 'player',
      },
    );
  });

  it('dedups the warn — second read of the same orphan stays quiet', () => {
    const id = storedEncounter({ playerForceId: 'force-deleted' });

    const service = getEncounterService();
    service.getEncounter(id);
    service.getEncounter(id);
    service.getEncounter(id);

    expect(warnSpy).toHaveBeenCalledTimes(1);
  });

  it('re-warns after resetEncounterService() clears the dedup Set', () => {
    const id = storedEncounter({ playerForceId: 'force-deleted' });

    getEncounterService().getEncounter(id);
    expect(warnSpy).toHaveBeenCalledTimes(1);

    resetEncounterService();

    getEncounterService().getEncounter(id);
    expect(warnSpy).toHaveBeenCalledTimes(2);
  });

  it('null-replaces both sides and warns once per side when both are orphans', () => {
    const id = storedEncounter({
      playerForceId: 'force-deleted-p',
      opponentForceId: 'force-deleted-o',
    });

    const result = getEncounterService().getEncounter(id);

    expect(result?.playerForce).toBeNull();
    expect(result?.opponentForce).toBeNull();
    expect(warnSpy).toHaveBeenCalledTimes(2);
    // Distinct (encounterId, forceId, side) keys for the two warns
    expect(warnSpy).toHaveBeenCalledWith(
      '[encounter] orphaned force reference',
      expect.objectContaining({ side: 'player', forceId: 'force-deleted-p' }),
    );
    expect(warnSpy).toHaveBeenCalledWith(
      '[encounter] orphaned force reference',
      expect.objectContaining({ side: 'opponent', forceId: 'force-deleted-o' }),
    );
  });
});
