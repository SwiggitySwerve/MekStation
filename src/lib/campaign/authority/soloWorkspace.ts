/**
 * Create from the validated wizard once. The browser has already received
 * its owner cookie before this transaction starts, so losing the response
 * is recoverable without exposing or rotating a credential.
 * @spec openspec/specs/campaign-authority/spec.md
 */
import type { ISoloCampaignAccess } from '@/types/campaign/SoloCampaign';

import {
  type SoloMode,
  hasSoloBinding,
  authenticateSoloOwner,
} from '@/services/campaignPersistence/SoloCampaignStore';
import { installSoloOperations } from '@/services/campaignPersistence/SoloOperationStore';
import {
  findSoloWorkspace,
  insertSoloWorkspace,
} from '@/services/campaignPersistence/SoloWorkspaceStore';
import { soloEnrollmentSchema } from '@/types/campaign/SoloEnrollment';
import { hashState } from '@/utils/events/hashUtils';

import { soloDatabase, readSoloSource } from './soloAuthority';
import { createSoloCampaign } from './soloCampaign';
import { buildSoloEnrollment } from './soloEnrollment';

export function registerSoloWorkspace(
  access: ISoloCampaignAccess,
  enrollmentDigest: string,
): void {
  const db = soloDatabase();
  if (!db.inTransaction)
    throw new Error('Registration requires the creation transaction');
  const source = readSoloSource(db, access);
  insertSoloWorkspace(db, access.campaignId, source.ownerId, enrollmentDigest);
  installSoloOperations(db);
}

export function assertSoloWorkspace(access: ISoloCampaignAccess): string {
  const db = soloDatabase();
  const owner = authenticateSoloOwner(db, access);
  assertWorkspaceOwner(
    findSoloWorkspace(db, access.campaignId),
    owner.owner_id,
  );
  return owner.owner_id;
}

/** Compare an already authenticated source owner with the stored binding. */
export function assertWorkspaceOwner(
  workspace: ReturnType<typeof findSoloWorkspace>,
  ownerId: string,
): void {
  if (workspace?.ownerId !== ownerId)
    throw new Error('Verified solo workspace required');
}

export function enrollSoloWorkspace(
  access: ISoloCampaignAccess,
  input: unknown,
  mode: SoloMode,
): void {
  const db = soloDatabase();
  const enrollment = soloEnrollmentSchema.parse(input);
  const fingerprint = hashState(enrollment);
  db.transaction(() => {
    if (hasSoloBinding(db, access.campaignId)) {
      const source = readSoloSource(db, access);
      const saved = findSoloWorkspace(db, access.campaignId);
      if (
        !saved ||
        saved.ownerId !== source.ownerId ||
        saved.digest !== fingerprint
      )
        throw new Error('Campaign ID already used with different enrollment');
      return;
    }
    const envelope = buildSoloEnrollment(access.campaignId, enrollment);
    createSoloCampaign(envelope, mode, enrollment.selection, access.credential);
    registerSoloWorkspace(access, fingerprint);
  }).immediate();
}
