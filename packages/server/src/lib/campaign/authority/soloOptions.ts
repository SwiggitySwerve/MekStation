/**
 * Choose the medical system, fatigue and whether enemies bring vehicles and
 * fighters between missions, as the options page of other campaigns does: only the options
 * change. Stored injuries,
 * recovery counters and fatigue stay, and later days read them under the new
 * options. Alternate Medical heals only by a day's checks, so it needs the care
 * that `soloDayCare` gives the days of an order.
 */
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';
import type { ISoloCampaignAccess } from '@/types/campaign/SoloCampaign';

import { SoloOperationConflict } from '@/lib/campaign/authority/soloOperationConflict';
import { betweenSoloMissions } from '@/lib/campaign/authority/soloRoster';
import { enemyLancesOf } from '@/lib/campaign/encounter/enemyLances';
import { fatigueOptions } from '@/lib/campaign/fatigue/fatigue';
import { MedicalSystem } from '@/lib/campaign/medical/medicalTypes';
import { NEW_CAMPAIGN_AIR_SUPPORT } from '@/lib/campaign/presetService';
import { readSoloOperation } from '@/services/campaignPersistence/SoloOperationStore';
import { createDefaultCampaignOptions } from '@/types/campaign/createDefaultCampaignOptions';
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

/** Whether this campaign's days can run the checks Alternate Medical needs. */
export const canUseAlternateMedical = (options: ICampaignOptions): boolean =>
  options.soloDayChecks === true && options.soloDayCare === true;

/** The options as the days and battles read them; absent reads as off. */
export function soloOptionsOf(options: ICampaignOptions): ISoloOptions {
  return {
    medicalSystem: options.medicalSystem ?? MedicalSystem.STANDARD,
    useFatigue: fatigueOptions({ options }).useFatigue,
    enemyVehicles: enemyLancesOf(options, undefined) !== undefined,
    enemyAircraft: (options.enemyAirSupport ?? 0) > 0,
  };
}

/** One switch for the three numbers: a new campaign's, or 'Mechs only. */
function withEnemyVehicles(
  options: ICampaignOptions,
  on: boolean,
): ICampaignOptions {
  const { enemyMechLances, enemyMixedLances, enemyVehicleLances } =
    createDefaultCampaignOptions();
  return on
    ? { ...options, enemyMechLances, enemyMixedLances, enemyVehicleLances }
    : { ...options, enemyMixedLances: 0, enemyVehicleLances: 0 };
}

export function setSoloOptions(
  access: ISoloCampaignAccess,
  input: unknown,
): void {
  const { expected, medicalSystem, useFatigue, enemyVehicles, enemyAircraft } =
    soloOptionsSchema.parse(input);
  const db = soloDatabase();
  db.transaction(() => {
    assertSoloWorkspace(access);
    const source = readSoloSource(db, access);
    const { body, campaignId } = source.record;
    const saved = soloOptionsOf(body.options);
    const sameEnemies =
      enemyVehicles === undefined || saved.enemyVehicles === enemyVehicles;
    const sameAircraft =
      enemyAircraft === undefined || saved.enemyAircraft === enemyAircraft;
    // Already so: a retry after a lost reply. Nothing to write.
    if (
      saved.medicalSystem === medicalSystem &&
      saved.useFatigue === useFatigue &&
      sameEnemies &&
      sameAircraft
    )
      return;
    assertSoloOperationHead(source.head, expected);
    if (
      medicalSystem === MedicalSystem.ALTERNATE &&
      saved.medicalSystem !== medicalSystem &&
      !canUseAlternateMedical(body.options)
    )
      throw new SoloOperationConflict('medical');
    if (!betweenSoloMissions(body, !!readSoloOperation(db, campaignId)))
      throw new SoloOperationConflict('pending');
    const enemies = sameEnemies
      ? body.options
      : withEnemyVehicles(body.options, enemyVehicles);
    saveSoloProgress(db, access, source, {
      ...body,
      updatedAt: new Date().toISOString(),
      options: campaignOptionsWith(
        campaignOptionsWith(
          sameAircraft
            ? enemies
            : {
                ...enemies,
                enemyAirSupport: enemyAircraft ? NEW_CAMPAIGN_AIR_SUPPORT : 0,
              },
          'medicalSystem',
          medicalSystem,
        ),
        'useFatigue',
        useFatigue,
      ),
    });
  }).immediate();
}
