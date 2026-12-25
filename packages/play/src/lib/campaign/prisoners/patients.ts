/**
 * A prisoner as a person: the roster entry they would be, and a doctor's care
 * while they are held. MekHQ treats prisoners as patients
 * (ForceHumanResources.java:368-381, e7adc2c).
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IPrisoner } from '@/types/campaign/Prisoner';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import { MedicalSystem } from '@/lib/campaign/medical/medicalTypes';
import { statusForWounds } from '@/lib/campaign/personnel/statusRules';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { MarketExperienceLevel } from '@/types/campaign/markets/marketTypes';
import { PilotExperienceLevel } from '@/types/pilot';

import { processHealing } from '../healingProcessing';
import { recruitRosterEntry } from '../markets/hiredRecruit';
import { medicalBattleDamage } from '../medical/battleDamage';
import { assignDoctors } from '../medical/doctorCapacity';
import {
  battleInjuries,
  DAYS_PER_WOUND,
  healInjuries,
} from '../medical/healing';
import { createKeyedRandom } from '../utils/campaignRng';
import { prisonerHealing, prisonerWounds } from './capacity';
import { isBondsman } from './fate';
import { prisonerExperience, prisonerSkills } from './ransom';

/** The roster counts the levels the hiring market offers. */
const MARKET_LEVELS: Readonly<
  Record<PilotExperienceLevel, MarketExperienceLevel>
> = {
  [PilotExperienceLevel.Green]: MarketExperienceLevel.GREEN,
  [PilotExperienceLevel.Regular]: MarketExperienceLevel.REGULAR,
  [PilotExperienceLevel.Veteran]: MarketExperienceLevel.VETERAN,
  [PilotExperienceLevel.Elite]: MarketExperienceLevel.ELITE,
};

/**
 * The roster entry a prisoner is on `date`: what a hire gets, with the wounds
 * they still have as injuries and recovery time. A bondsman's entry is marked
 * as one.
 */
export function prisonerEntry(
  campaign: ICampaign,
  prisoner: IPrisoner,
  date: Date,
): ICampaignRosterEntry {
  const entry: ICampaignRosterEntry = {
    ...recruitRosterEntry(
      {
        id: prisoner.id,
        name: prisoner.name,
        role: CampaignPersonnelRole.PILOT,
        skills: prisonerSkills(prisoner),
        experienceLevel: MARKET_LEVELS[prisonerExperience(prisoner)],
      },
      date,
    ),
    ...(prisoner.bondsmanFrom !== undefined && { isBondsman: true }),
    originFaction: prisoner.faction,
  };
  const { options } = campaign;
  const { wounds, restedDays } = prisonerHealing(prisoner, options, date);
  if (!wounds) return entry;
  const capture = new Date(prisoner.capturedOn);
  // What a wounded pilot of ours would have under these medical rules.
  const medical = medicalBattleDamage(
    { ...campaign, currentDate: capture },
    entry,
    prisoner.matchId,
    wounds,
    [],
  );
  const injuries =
    medical?.injuries ??
    battleInjuries({
      matchId: prisoner.matchId,
      pilotId: entry.pilotId,
      wounds,
      date: capture,
      random: createKeyedRandom(campaign, `${prisoner.id}:injuries`),
    });
  const left = Math.min(wounds, injuries.length);
  // Standard: the days rested on the next wound come off its injury.
  const healed = healInjuries(
    { wounds: left, recoveryTime: left * DAYS_PER_WOUND, injuries },
    medical ? 0 : restedDays,
    medical !== undefined,
  );
  const { recoveryTime } = healed;
  return {
    ...entry,
    wounds: left,
    injuries: healed.injuries,
    recoveryTime,
    status: statusForWounds({ wounds: left, recoveryTime }),
  };
}

/**
 * One day of care for the wounded prisoners, in the beds the company's own
 * people leave free, bondsmen first (OptimizeInfirmaryAssignments.java:240-248,
 * e7adc2c). The doctor's check is the day's ordinary one. A prisoner is held
 * with a count of wounds and no injuries, so it is the standard check under
 * every medical system. One nobody has a bed for heals with rest alone.
 * Returns what the doctors' finished jobs change on the roster.
 */
export function treatPrisoners(
  campaign: ICampaign,
  date: Date,
  entries: readonly ICampaignRosterEntry[],
  pilots: ReadonlyMap<string, IPilot>,
  beds?: number,
): {
  readonly campaign: ICampaign;
  readonly patches: ReadonlyMap<string, Partial<ICampaignRosterEntry>>;
} {
  const patches = new Map<string, Partial<ICampaignRosterEntry>>();
  const day = date.toISOString().slice(0, 10);
  const plain: ICampaign = {
    ...campaign,
    options: { ...campaign.options, medicalSystem: MedicalSystem.STANDARD },
  };
  const patients = (campaign.prisoners ?? [])
    .filter(
      (one) =>
        one.treatedOn !== day && prisonerWounds(one, plain.options, date) > 0,
    )
    .sort((a, b) => Number(isBondsman(b, date)) - Number(isBondsman(a, date)))
    .map((prisoner) => ({
      prisoner,
      entry: prisonerEntry(
        plain,
        prisoner,
        new Date(date.getTime() - 86_400_000),
      ),
    }));
  if (!patients.length) return { campaign, patches };
  const doctors = assignDoctors(
    [...entries, ...patients.map(({ entry }) => entry)],
    pilots,
    plain.options,
    beds,
  );
  const healed = new Map<string, IPrisoner>();
  for (const { prisoner, entry } of patients) {
    const assigned = doctors.get(entry.pilotId);
    if (!assigned) continue;
    const doctor = { ...assigned, ...patches.get(assigned.pilotId) };
    const care = processHealing({
      campaign: plain,
      date,
      entries: [doctor, entry],
      pilots,
      random: createKeyedRandom(
        campaign,
        `prisoner-care:${prisoner.id}:${day}`,
      ),
    }).patches;
    const earned = care.get(doctor.pilotId);
    if (earned)
      patches.set(doctor.pilotId, {
        ...patches.get(doctor.pilotId),
        ...earned,
      });
    const wounds = care.get(entry.pilotId)?.wounds;
    // Nothing is stored when rest alone would have done as well today.
    if (
      wounds !== undefined &&
      wounds < prisonerWounds(prisoner, plain.options, date)
    )
      healed.set(prisoner.id, { ...prisoner, wounds, treatedOn: day });
  }
  return {
    campaign: healed.size
      ? {
          ...campaign,
          prisoners: campaign.prisoners!.map(
            (one) => healed.get(one.id) ?? one,
          ),
        }
      : campaign,
    patches,
  };
}
