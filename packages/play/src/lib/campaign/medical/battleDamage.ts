/**
 * What a battle does to someone's injuries under Advanced and Alternate
 * Medical. Standard adds one plain injury a wound (`healing.ts`).
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IInjury } from '@/types/campaign/Person';

import { MedicalSystem } from '@/lib/campaign/medical/medicalTypes';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';

import { toughnessScore } from '../personnel/toughness';
import { createDailyRandom } from '../utils/campaignRng';
import {
  alternateInjuriesAfterBattle,
  type INewInjury,
} from './alternateInjuries';
import { advancedInjuriesAfterBattle } from './hitLocationInjuries';

/** The jobs done in a 'Mech or an aircraft, for MekHQ's hit table. */
const COCKPIT_ROLES: ReadonlySet<CampaignPersonnelRole> = new Set([
  CampaignPersonnelRole.PILOT,
  CampaignPersonnelRole.LAM_PILOT,
  CampaignPersonnelRole.AEROSPACE_PILOT,
  CampaignPersonnelRole.CONVENTIONAL_AIRCRAFT_PILOT,
  CampaignPersonnelRole.VESSEL_PILOT,
  CampaignPersonnelRole.VESSEL_CREW,
]);

/**
 * The hits that become injuries: Glass Jaw doubles them and Toughness takes a
 * quarter off, unless someone has both (`InjurySPAUtility.java:86-106`).
 */
export function injuryHits(
  hits: number,
  { traits }: Pick<ICampaignRosterEntry, 'traits'>,
): number {
  const glassJaw = traits?.glassJaw === true;
  if (glassJaw === (traits?.toughness === true)) return hits;
  return glassJaw ? hits * 2 : Math.ceil(hits * 0.75);
}

/**
 * The person's injuries after a battle with `wounds` new wounds, and whether
 * an old injury killed them. Undefined under Standard Medical, which this file
 * does not cover. New hits and old injuries roll on streams of their own.
 */
export function medicalBattleDamage(
  campaign: ICampaign,
  entry: ICampaignRosterEntry,
  matchId: string,
  wounds: number,
  abilities: readonly string[],
): { injuries: IInjury[]; killed: boolean } | undefined {
  const { medicalSystem } = campaign.options;
  if (
    medicalSystem !== MedicalSystem.ADVANCED &&
    medicalSystem !== MedicalSystem.ALTERNATE
  )
    return undefined;
  const { pilotId, injuries = [] } = entry;
  const date = campaign.currentDate;
  const toughness = toughnessScore(campaign, pilotId);
  const source = (key: string) => {
    const random = createDailyRandom(
      campaign,
      date,
      `${key}:${matchId}:${pilotId}`,
    );
    return (suffix: string): INewInjury => ({
      id: `${matchId}:${pilotId}:${suffix}`,
      date,
      abilities,
      toughness,
      random,
    });
  };
  const make = source('injury');
  const hits = injuryHits(wounds, entry);
  if (medicalSystem === MedicalSystem.ALTERNATE)
    return {
      injuries: alternateInjuriesAfterBattle(injuries, hits, make),
      killed: false,
    };
  return advancedInjuriesAfterBattle(
    injuries,
    hits,
    COCKPIT_ROLES.has(entry.primaryRole),
    make,
    source('injury-stress'),
  );
}
