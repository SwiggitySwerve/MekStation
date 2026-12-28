import assert from 'node:assert/strict';

import type { ISoloCampaignAccess } from '@/types/campaign/SoloCampaign';

import { createSoloCampaign } from '@/lib/campaign/authority/soloCampaign';
import { buildSoloEnrollment } from '@/lib/campaign/authority/soloEnrollment';
import { registerSoloWorkspace } from '@/lib/campaign/authority/soloWorkspace';
import {
  operationSettings,
  twoUnitCompany,
} from '@/lib/campaign/battle/__tests__/soloOperationsFixture';
import {
  launchSoloOperation,
  prepareSoloOperation,
  soloOperationDesk,
} from '@/lib/campaign/battle/soloOperations';
import { saveCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import {
  authenticateSoloOwner,
  bindNewSoloOwner,
} from '@/services/campaignPersistence/SoloCampaignStore';
import { installSoloOperations } from '@/services/campaignPersistence/SoloOperationStore';
import { insertSoloWorkspace } from '@/services/campaignPersistence/SoloWorkspaceStore';
import { resetEncounterRepository } from '@/services/encounter/EncounterRepository';
import { resetEncounterService } from '@/services/encounter/EncounterService';
import { resetForceRepository } from '@/services/forces/ForceRepository';
import { installNodeCanonicalUnitStatsResolver } from '@/services/forces/ForceRepository.helpers.server';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { resetPilotRepository } from '@/services/pilots/PilotRepository';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import {
  getUnitRepository,
  resetUnitRepository,
} from '@/services/units/UnitRepository';
import { resetVersionRepository } from '@/services/units/VersionRepository';
import { soloEnrollmentSchema } from '@/types/campaign/SoloEnrollment';
import { hashState } from '@/utils/events/hashUtils';

export function closeArchive() {
  resetEncounterService();
  resetEncounterRepository();
  resetForceRepository();
  resetPilotRepository();
  resetUnitRepository();
  resetVersionRepository();
  resetSQLiteService();
}
export function openArchive(path: string) {
  closeArchive();
  const service = getSQLiteService({ path });
  service.initialize();
  installNodeCanonicalUnitStatsResolver();
  return service.getDatabase();
}
/** A solo record with its owner binding and workspace, saved without rules. */
export function makeOlderWorkspace(access: ISoloCampaignAccess) {
  const db = getSQLiteService().getDatabase();
  db.transaction(() => {
    const envelope = buildSoloEnrollment(access.campaignId, twoUnitCompany());
    const saved = saveCampaign(envelope, 0);
    assert.ok(saved.kind === 'ok');
    bindNewSoloOwner(
      db,
      access.campaignId,
      saved.record.instanceId,
      'snapshot',
      access.credential,
    );
    insertSoloWorkspace(
      db,
      access.campaignId,
      authenticateSoloOwner(db, access).owner_id,
      hashState(envelope),
    );
    installSoloOperations(db);
  }).immediate();
}
/** Saves a campaign record as the first schema stored it. */
export function saveOldEnvelope(campaignId: string) {
  const db = getSQLiteService().getDatabase();
  const saved = db
    .transaction(() =>
      saveCampaign(buildSoloEnrollment(campaignId, twoUnitCompany()), 0),
    )
    .immediate();
  assert.ok(saved.kind === 'ok');
  const { instanceId, authority: _role, ...old } = saved.record;
  const payload = JSON.stringify({ ...old, schemaVersion: 1 });
  db.prepare('UPDATE campaigns SET payload=?, schema_version=1 WHERE id=?').run(
    payload,
    campaignId,
  );
  return { instanceId, payload };
}
export function enrollArchive(
  access: ISoloCampaignAccess,
  mode: 'journal' | 'snapshot',
  rngSeed: number,
) {
  const locust = getNodeCanonicalUnitService().getByIdSync('locust-lct-1v', {
    strict: true,
  });
  assert.ok(locust);
  const unit = { ...locust, variant: 'Archive I' };
  const created = getUnitRepository().create({
    chassis: unit.chassis,
    variant: unit.variant,
    data: unit,
  });
  assert.ok(created.success && created.data, JSON.stringify(created));
  const unitRef = created.data.id;
  const edited = getUnitRepository().update(unitRef, {
    data: { ...unit, variant: 'Archive II' },
  });
  assert.ok(
    edited.success && edited.data?.version === 2,
    JSON.stringify(edited),
  );
  const company = twoUnitCompany();
  const enrollment = soloEnrollmentSchema.parse({
    ...company,
    selectedUnits: company.selectedUnits.map(({ id }) => ({
      id,
      unitRef,
      unitSource: 'custom',
      sourceVersion: 1,
      name: 'Locust Archive I',
      tonnage: 20,
    })),
  });
  getSQLiteService()
    .getDatabase()
    .transaction(() => {
      const envelope = buildSoloEnrollment(access.campaignId, enrollment);
      const body = {
        ...envelope.body,
        currentDate: '2026-01-01T00:00:00.000Z',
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
  return { unitRef, unit };
}

export async function archiveDeployment(
  access: ISoloCampaignAccess,
  commandId: string,
  rosterUnitIds: string[],
  turnLimit = 2,
) {
  const desk = soloOperationDesk(access);
  const request = prepareSoloOperation(access, {
    ...operationSettings,
    commandId,
    turnLimit,
    rosterUnitIds,
    expected: desk.head,
    offerId: desk.offers[0].id,
    forceId: desk.forces[0].id,
  });
  return { request, battle: await launchSoloOperation(access, request) };
}
