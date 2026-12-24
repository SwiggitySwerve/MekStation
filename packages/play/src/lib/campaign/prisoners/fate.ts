/**
 * What becomes of a captured enemy: seppuku, bondsref, a Clan bondsman or a
 * prisoner, who wants to change sides, and who the company still guards.
 * MekHQ CapturePrisoners.java (e7adc2c), in its MekHQ capture style.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IRandomEvent } from '@/types/campaign/events/randomEventTypes';
import type { IPrisoner } from '@/types/campaign/Prisoner';

import { CampaignType } from '@/types/campaign/CampaignType';
import {
  RandomEventCategory,
  RandomEventSeverity,
} from '@/types/campaign/events/randomEventTypes';

import type { RandomFn } from '../utils/campaignRng';

import {
  CLAN_EMPLOYERS,
  MERCENARY_EMPLOYERS,
} from '../contracts/contractMarketConstants';

/** 1 in 100 to change sides (CapturePrisoners.java:99). */
const DEFECTION_CHANCE = 100;
/** A mercenary's die is this share of it (CapturePrisoners.java:100,419-421). */
const MERCENARY_MULTIPLIER = 0.8;
/** A Clan warrior held by pirates or mercenaries: five times the die (CapturePrisoners.java:101,423-433). */
const CLAN_DEZGRA_MULTIPLIER = 5;
/**
 * The d6 a captured Clan warrior's captor needs to take them as a bondsman,
 * before the invasion and after it: strict 0, opportunistic 5, liberal never
 * (HonorRating.java:39-42, megamek 48fcb2f; mm-data 50f7efe CW.yml:53-54 and
 * CGB.yml:58; a rating a Clan's file leaves out is strict before and
 * opportunistic after, Faction.java:158-162).
 */
const BONDSMAN_TARGETS: Readonly<Record<string, readonly [number, number]>> = {
  Wolf: [5, Infinity],
  'Jade Falcon': [0, 5],
  'Ghost Bear': [0, Infinity],
};
/** The invasion counts from this year, or the next on half the rolls (Faction.java:654-657). */
const INVASION_YEAR = 3053;
/** The Draconis Combine, as contracts name it. */
const COMBINE = 'Kurita';

const die = (random: RandomFn): number => Math.floor(random() * 6) + 1;

/** A Clan the campaign knows by name, or 'Clan' where it does not say which. */
export const isClanFaction = (faction: string): boolean =>
  faction === 'Clan' || CLAN_EMPLOYERS.includes(faction);

export const isMercenaryFaction = (faction: string): boolean =>
  MERCENARY_EMPLOYERS.includes(faction) || /^merc/i.test(faction);

/**
 * What kind of force is capturing. The creation wizard records the chosen kind
 * as the campaign's faction id; otherwise the campaign type says it.
 */
export function capturingForce(
  campaign: Pick<ICampaign, 'factionId' | 'campaignType'>,
): CampaignType {
  return (
    Object.values(CampaignType).find((type) => type === campaign.factionId) ??
    campaign.campaignType
  );
}

/** What kind of force a faction named by a contract or a person's origin is. */
export function factionKind(faction: string): CampaignType {
  if (isClanFaction(faction)) return CampaignType.CLAN;
  if (isMercenaryFaction(faction)) return CampaignType.MERCENARY;
  if (/pirate/i.test(faction)) return CampaignType.PIRATE;
  if (/comstar|word of blake/i.test(faction)) return CampaignType.COMSTAR;
  return CampaignType.HOUSE_COMMAND;
}

/** The sides of the die on which one face means this prisoner would change sides. */
export function defectionChance(faction: string, captor: CampaignType): number {
  const chance = Math.round(
    DEFECTION_CHANCE * (isMercenaryFaction(faction) ? MERCENARY_MULTIPLIER : 1),
  );
  const dezgra =
    captor === CampaignType.PIRATE || captor === CampaignType.MERCENARY;
  return isClanFaction(faction) && dezgra
    ? chance * CLAN_DEZGRA_MULTIPLIER
    : chance;
}

export type CaptureFate = 'seppuku' | 'bondsref' | 'bondsman' | 'prisoner';

/**
 * A Clan warrior taken by a Clan performs bondsref on snake eyes, else becomes
 * a bondsman on the captured Clan's target; taken by anyone else, bondsref on
 * a 1 on a d6. A Combine warrior performs seppuku on snake eyes
 * (CapturePrisoners.java:335-390). Rolls nothing for anyone else.
 */
export function rollFate(
  faction: string,
  captor: CampaignType,
  year: number,
  random: RandomFn,
): CaptureFate {
  if (isClanFaction(faction)) {
    const first = die(random);
    if (captor !== CampaignType.CLAN)
      return first === 1 ? 'bondsref' : 'prisoner';
    if (first + die(random) === 2) return 'bondsref';
    const invaded = year >= INVASION_YEAR + Math.floor(random() * 2);
    const [before, after] = BONDSMAN_TARGETS[faction] ?? [0, 5];
    return die(random) >= (invaded ? after : before) ? 'bondsman' : 'prisoner';
  }
  return faction === COMBINE && die(random) + die(random) === 2
    ? 'seppuku'
    : 'prisoner';
}

/** The day a new bondsman takes their place: one to six weeks on (CapturePrisoners.java:353). */
export function bondsmanDate(captured: Date, random: RandomFn): string {
  return new Date(captured.getTime() + die(random) * 7 * 86_400_000)
    .toISOString()
    .slice(0, 10);
}

/**
 * The prisoners under guard. A bondsman, or one becoming a bondsman, is not a
 * current prisoner: no guard, ransom or prisoner event touches them
 * (PrisonerStatus.java:105-107).
 */
export const guardedPrisoners = (
  campaign: Pick<ICampaign, 'prisoners'>,
): readonly IPrisoner[] =>
  (campaign.prisoners ?? []).filter((one) => one.bondsmanFrom === undefined);

/** Whether their waiting weeks are over (CampaignNewDayManager.java:987-992). */
export const isBondsman = (prisoner: IPrisoner, date: Date): boolean =>
  prisoner.bondsmanFrom !== undefined &&
  prisoner.bondsmanFrom <= date.toISOString().slice(0, 10);

/**
 * The day's news of the captured: who took their own life since the last day,
 * reported once and then forgotten, and who becomes a bondsman today. Returns
 * the same campaign when there is nobody to forget.
 */
export function captureNews(
  campaign: ICampaign,
  date: Date,
): {
  readonly campaign: ICampaign;
  readonly events: readonly IRandomEvent[];
} {
  const day = date.toISOString().slice(0, 10);
  const report = (
    id: string,
    title: string,
    description: string,
  ): IRandomEvent => ({
    id,
    category: RandomEventCategory.PRISONER,
    severity: RandomEventSeverity.MINOR,
    title,
    description,
    effects: [],
    timestamp: date.toISOString(),
  });
  const { fallen, ...custody } = campaign.prisonerCustody ?? {};
  const deaths = (fallen ?? []).map((one) =>
    report(
      `prisoner-fallen-${one.id}`,
      one.how === 'seppuku' ? 'Seppuku' : 'Bondsref',
      `${one.name} of ${one.faction} performed ${one.how} rather than be held.`,
    ),
  );
  const joined = (campaign.prisoners ?? [])
    .filter((one) => one.bondsmanFrom === day)
    .map((one) =>
      report(
        `prisoner-bondsman-${one.id}`,
        'New Bondsman',
        `${one.name} of ${one.faction} is now your bondsman.`,
      ),
    );
  return {
    campaign: fallen ? { ...campaign, prisonerCustody: custody } : campaign,
    events: [...deaths, ...joined],
  };
}
