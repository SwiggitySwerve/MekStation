/**
 * Deleting a force clears the encounters that name it, also when the force is
 * the first thing a freshly started server is asked about.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { ForceType } from '@/types/force';

let folder: string;

beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'force-deletion-'));
});

afterEach(() => {
  fs.rmSync(folder, { recursive: true, force: true });
});

/** Runs `work` on the same database with every module loaded anew. */
async function inFreshServer<T>(
  work: (server: {
    forces: typeof import('../ForceService');
    encounters: () => Promise<
      typeof import('../../encounter/EncounterRepository')
    >;
  }) => Promise<T>,
): Promise<T> {
  jest.resetModules();
  const { getSQLiteService, resetSQLiteService } =
    await import('@/services/persistence/SQLiteService');
  getSQLiteService({ path: path.join(folder, 'test.db') }).initialize();
  try {
    return await work({
      forces: await import('../ForceService'),
      encounters: () => import('../../encounter/EncounterRepository'),
    });
  } finally {
    resetSQLiteService();
  }
}

it('clears the encounter of a force deleted right after a restart', async () => {
  const { forceId, encounterId } = await inFreshServer(
    async ({ forces, encounters }) => {
      const force = forces
        .getForceService()
        .createForce({ name: 'Lance', forceType: ForceType.Lance });
      const repository = (await encounters()).getEncounterRepository();
      const encounter = repository.createEncounter({ name: 'Raid' });
      repository.updateEncounter(encounter.id!, { playerForceId: force.id });
      expect(repository.getAllEncountersWithRawIds()[0]).toMatchObject({
        rawForceIds: { playerForceId: force.id },
      });
      return { forceId: force.id!, encounterId: encounter.id! };
    },
  );

  await inFreshServer(async ({ forces }) => {
    expect(forces.getForceService().deleteForce(forceId)).toMatchObject({
      success: true,
    });
  });

  await inFreshServer(async ({ encounters }) => {
    const [row] = (await encounters())
      .getEncounterRepository()
      .getAllEncountersWithRawIds();
    expect(row.encounter.id).toBe(encounterId);
    expect(row.rawForceIds.playerForceId).toBeNull();
  });
});
