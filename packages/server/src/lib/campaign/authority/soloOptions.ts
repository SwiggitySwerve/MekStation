/**
 * Turn Advanced Medical and fatigue on or off between missions, as the options
 * page of other campaigns does: only the options change. Stored injuries,
 * recovery counters and fatigue stay, and later days read them under the new
 * options.
 */
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';
import type { ISoloCampaignAccess } from '@/types/campaign/SoloCampaign';

import { SoloOperationConflict } from '@/lib/campaign/authority/soloOperationConflict';
import { betweenSoloMissions } from '@/lib/campaign/authority/soloRoster';
import { fatigueOptions } from '@/lib/campaign/fatigue/fatigue';
import { MedicalSystem } from '@/lib/campaign/medical/medicalTypes';
import { readSoloOperation } from '@/services/campaignPersistence/SoloOperationStore';
import { campaignOptionsWith } from '@/types/campaign/options/workingOptions';
import {
  soloOptionsSchema,
  type ISoloOptions,
} from '@/types/campaign/SoloOptions';

import {
  assertSoloOperationHead,
  readSoloSource,
  soloDatabase,
} from './soloAuthority';
import { saveSoloProgress } from './soloProgress';
import { assertSoloWorkspace } from './soloWorkspace';

/** The two options as the day steps read them; absent reads as off. */
export function soloOptionsOf(options: ICampaignOptions): ISoloOptions {
  return {
    medicalSystem:
      options.medicalSystem === MedicalSystem.ADVANCED
        ? MedicalSystem.ADVANCED
        : MedicalSystem.STANDARD,
    useFatigue: fatigueOptions({ options }).useFatigue,
  };
}

export function setSoloOptions(
  access: ISoloCampaignAccess,
  input: unknown,
): void {
  const { expected, medicalSystem, useFatigue } =
    soloOptionsSchema.parse(input);
  const db = soloDatabase();
  db.transaction(() => {
    assertSoloWorkspace(access);
    const source = readSoloSource(db, access);
    const { body, campaignId } = source.record;
    const saved = soloOptionsOf(body.options);
    // Already so: a retry after a lost reply. Nothing to write.
    if (
      saved.medicalSystem === medicalSystem &&
      saved.useFatigue === useFatigue
    )
      return;
    assertSoloOperationHead(source.head, expected);
    if (!betweenSoloMissions(body, !!readSoloOperation(db, campaignId)))
      throw new SoloOperationConflict('pending');
    saveSoloProgress(db, access, source, {
      ...body,
      updatedAt: new Date().toISOString(),
      options: campaignOptionsWith(
        campaignOptionsWith(body.options, 'medicalSystem', medicalSystem),
        'useFatigue',
        useFatigue,
      ),
    });
  }).immediate();
}
