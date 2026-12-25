/**
 * @jest-environment node
 */

/**
 * Removing a flaw against the real repository and SQLite: the flaw and the XP
 * it granted go together, or neither does.
 */

import { getAllSPAs, getSPADefinition, spaOfferRefusal } from '@/lib/spa';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { DEFAULT_PILOT_SKILLS, PilotType } from '@/types/pilot';

import { getPilotRepository, resetPilotRepository } from '../PilotRepository';
import { PilotService } from '../PilotService';

beforeEach(() => {
  resetSQLiteService();
  resetPilotRepository();
  getSQLiteService({ path: ':memory:' }).initialize();
});

afterEach(() => {
  resetPilotRepository();
  resetSQLiteService();
});

describe('PilotService.removeSPA on a flaw whose XP is spent', () => {
  it('refuses and keeps the flaw', () => {
    const service = new PilotService();
    const created = getPilotRepository().create({
      identity: { name: 'Flawed' },
      type: PilotType.Persistent,
      skills: DEFAULT_PILOT_SKILLS,
    });
    if (!created.id) throw new Error(created.error);
    const id = created.id;
    const flaw = getSPADefinition('clan_pilot_training');
    const ability = getAllSPAs().find(
      (spa) =>
        spaOfferRefusal(spa.id) === null &&
        (spa.xpCost ?? 0) > 0 &&
        (spa.xpCost ?? 0) <= 15 &&
        !spa.requiresDesignation &&
        !spa.isFlaw &&
        !spa.isOriginOnly,
    );
    if (!flaw || !ability) throw new Error('No flaw or affordable ability');
    expect(service.purchaseSPA(id, flaw.id).success).toBe(true);
    expect(service.purchaseSPA(id, ability.id).success).toBe(true);

    const removed = service.removeSPA(id, flaw.id);

    expect(removed.success).toBe(false);
    const pilot = getPilotRepository().getById(id);
    expect(pilot?.abilities.map((a) => a.abilityId).sort()).toEqual(
      [ability.id, flaw.id].sort(),
    );
    expect(pilot?.career?.xp).toBe(15 - (ability.xpCost ?? 0));
  });
});
