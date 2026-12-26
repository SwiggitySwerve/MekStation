import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IInjury } from '@/types/campaign/Person';

import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';

type RosterStatus = Pick<ICampaignRosterEntry, 'status' | 'departureReason'>;

/** A status inside a sentence; its label is `PILOT_STATUS_LABEL`. */
export const PILOT_STATUS_WORDS: Readonly<Record<CampaignPilotStatus, string>> =
  {
    [CampaignPilotStatus.Active]: 'active',
    [CampaignPilotStatus.Wounded]: 'wounded',
    [CampaignPilotStatus.Critical]: 'critically wounded',
    [CampaignPilotStatus.OnLeave]: 'on leave',
    [CampaignPilotStatus.MIA]: 'missing in action',
    [CampaignPilotStatus.KIA]: 'killed in action',
    [CampaignPilotStatus.Retired]: 'retired',
    [CampaignPilotStatus.Deserted]: 'deserted',
  };

/** Permanent injuries persist after a pilot is cleared for duty.
 */
export function canReturnToDuty(
  injuries: readonly Pick<IInjury, 'permanent'>[] | undefined,
  recoveryTime: number,
): boolean {
  return recoveryTime === 0 && !injuries?.some((injury) => !injury.permanent);
}

/** What full recovery writes. Whoever is on leave stays on leave. */
export const recovered = ({
  status,
}: Pick<RosterStatus, 'status'>): Pick<
  ICampaignRosterEntry,
  'status' | 'wounds' | 'recoveryTime'
> => ({
  status:
    status === CampaignPilotStatus.OnLeave
      ? status
      : CampaignPilotStatus.Active,
  wounds: 0,
  recoveryTime: 0,
});

/** The status of someone who joins or comes back with these wounds. */
export const statusForWounds = ({
  wounds,
  recoveryTime,
}: Pick<
  ICampaignRosterEntry,
  'wounds' | 'recoveryTime'
>): CampaignPilotStatus =>
  wounds >= 5
    ? CampaignPilotStatus.Critical
    : wounds > 0 || recoveryTime > 0
      ? CampaignPilotStatus.Wounded
      : CampaignPilotStatus.Active;

/** Employment departure, including legacy markers whose status stayed Active. */
export function isRosterPilotDeparted(entry: RosterStatus): boolean {
  return (
    entry.departureReason != null ||
    entry.status === CampaignPilotStatus.Retired ||
    entry.status === CampaignPilotStatus.Deserted
  );
}

/** Preserve existing injury/MIA salary rules; exclude deaths and departures. */
export function isRosterPilotSalaryEligible(entry: RosterStatus): boolean {
  return (
    entry.status !== CampaignPilotStatus.KIA && !isRosterPilotDeparted(entry)
  );
}

/** A bondsman draws no pay: `Person.java:5468` (e7adc2c). */
export function isRosterPilotPaid(
  entry: RosterStatus & Pick<ICampaignRosterEntry, 'isBondsman'>,
): boolean {
  return !entry.isBondsman && isRosterPilotSalaryEligible(entry);
}

/** Alive, here and one of ours: neither dead, missing, captured nor departed. */
export function isRosterPilotPresent(entry: RosterStatus): boolean {
  return (
    entry.status !== CampaignPilotStatus.MIA &&
    isRosterPilotSalaryEligible(entry)
  );
}

export function isRosterPilotDeployable(entry: RosterStatus): boolean {
  return (
    entry.status === CampaignPilotStatus.Active && !isRosterPilotDeparted(entry)
  );
}

/**
 * Wounded and Critical pilots recover, and the hurt who are on leave (MekHQ
 * treats those too: `PersonnelStatus.java:670`); the missing, dead and
 * departed do not.
 */
export function isRosterPilotRecovering(
  entry: RosterStatus & Pick<ICampaignRosterEntry, 'wounds' | 'recoveryTime'>,
): boolean {
  return (
    !isRosterPilotDeparted(entry) &&
    (entry.status === CampaignPilotStatus.Wounded ||
      entry.status === CampaignPilotStatus.Critical ||
      (entry.status === CampaignPilotStatus.OnLeave &&
        (entry.wounds > 0 || entry.recoveryTime > 0)))
  );
}

/**
 * Whether this person is the commander now. The dead, the missing (captured
 * too) and the departed keep the saved mark but not the title; naming someone
 * else clears the mark. MekHQ takes the title from whoever leaves the unit
 * (`Person.java:1885` at e7adc2c6f3b17ec8ad243d30843e22207fe935e4).
 */
export function holdsCommand(
  entry: RosterStatus & Pick<ICampaignRosterEntry, 'isCommander'>,
): boolean {
  return entry.isCommander === true && isRosterPilotPresent(entry);
}

/** Older saves returned a pilot to duty without clearing the wound count. */
export function hasLeftoverWounds(
  entry: RosterStatus &
    Pick<ICampaignRosterEntry, 'wounds' | 'recoveryTime' | 'injuries'>,
): boolean {
  return (
    isRosterPilotDeployable(entry) &&
    entry.wounds > 0 &&
    canReturnToDuty(entry.injuries, entry.recoveryTime)
  );
}

export function rosterStatusForDeparture(
  reason: 'retired' | 'deserted',
): CampaignPilotStatus {
  return reason === 'retired'
    ? CampaignPilotStatus.Retired
    : CampaignPilotStatus.Deserted;
}

/** Correct known legacy Active departures without changing other saved statuses. */
export function normalizeRosterPilotDeparture(
  entry: ICampaignRosterEntry,
): ICampaignRosterEntry {
  const reason = entry.departureReason;
  if (
    entry.status !== CampaignPilotStatus.Active ||
    (reason !== 'retired' && reason !== 'deserted')
  )
    return entry;
  return { ...entry, status: rosterStatusForDeparture(reason) };
}

/**
 * Whole days of recovery made up on `date`. The healing speed is spread over
 * the calendar: at 0.5 every other day counts, at 1.5 one and two in turn.
 */
export function recoveryDaysOn(
  { healingRateMultiplier: speed }: ICampaignOptions,
  date: Date,
): number {
  const day = Math.floor(date.getTime() / 86_400_000);
  // Rounded, so that ten steps of 0.1 add up to one day.
  const madeUpBy = (days: number) =>
    Math.floor(Number((days * speed).toFixed(6)));
  return madeUpBy(day + 1) - madeUpBy(day);
}
