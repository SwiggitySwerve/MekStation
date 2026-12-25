/**
 * @jest-environment node
 */

/**
 * A force deleted right after a server start, before anything has asked for
 * the encounter repository, must still clear the encounters that use it. Jest
 * gives this file its own module registry, so nothing here has created it.
 */

import { EncounterRepository } from '@/services/encounter/EncounterRepository';
import {
  getForceRepository,
  resetForceRepository,
} from '@/services/forces/ForceRepository';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { ForceType } from '@/types/force';

beforeAll(() => {
  resetSQLiteService();
  getSQLiteService({ path: ':memory:' }).initialize();
});

afterAll(() => {
  resetForceRepository();
  resetSQLiteService();
});

describe('deleteForce on a fresh process', () => {
  it('clears the encounter that used the force', () => {
    const force = getForceRepository().createForce({
      name: 'Deleted Lance',
      forceType: ForceType.Lance,
    });
    if (!force.id) throw new Error(force.error);
    // A repository of its own, as an earlier server run would have written it.
    const encounters = new EncounterRepository();
    const encounter = encounters.createEncounter({ name: 'Uses The Force' });
    if (!encounter.id) throw new Error(encounter.error);
    encounters.updateEncounter(encounter.id, { playerForceId: force.id });

    expect(getForceRepository().deleteForce(force.id).success).toBe(true);

    expect(
      getSQLiteService()
        .getDatabase()
        .prepare('SELECT player_force_json FROM encounters WHERE id = ?')
        .get(encounter.id),
    ).toEqual({ player_force_json: null });
  });
});
