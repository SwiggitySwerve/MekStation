import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IInjury } from '@/types/campaign/Person';

import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { PersonnelStatus } from '@/types/campaign/enums/PersonnelStatus';

type RosterStatus = Pick<ICampaignRosterEntry, 'status' | 'departureReason'>;

/** Permanent injuries persist after a pilot is cleared for duty.
 */
export function canReturnToDuty(
  injuries: readonly Pick<IInjury, 'permanent'>[] | undefined,
  recoveryTime: number,
): boolean {
  return recoveryTime === 0 && !injuries?.some((injury) => !injury.permanent);
}

/** What returning to duty writes: the wounds healed with the recovery clock. */
export const RETURNED_TO_DUTY = {
  status: CampaignPilotStatus.Active,
  wounds: 0,
  recoveryTime: 0,
} as const;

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

export function isRosterPilotDeployable(entry: RosterStatus): boolean {
  return (
    entry.status === CampaignPilotStatus.Active && !isRosterPilotDeparted(entry)
  );
}

/** Wounded and Critical pilots recover; the missing, dead and departed do not. */
export function isRosterPilotRecovering(entry: RosterStatus): boolean {
  return (
    !isRosterPilotDeparted(entry) &&
    (entry.status === CampaignPilotStatus.Wounded ||
      entry.status === CampaignPilotStatus.Critical)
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
  return (
    entry.isCommander === true &&
    entry.status !== CampaignPilotStatus.MIA &&
    isRosterPilotSalaryEligible(entry)
  );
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

const ABSENT_STATUSES = new Set([
  PersonnelStatus.MIA,
  PersonnelStatus.POW,
  PersonnelStatus.ON_LEAVE,
  PersonnelStatus.ON_MATERNITY_LEAVE,
  PersonnelStatus.AWOL,
  PersonnelStatus.STUDENT,
  PersonnelStatus.WOUNDED,
]);

const SALARY_ELIGIBLE = new Set([
  PersonnelStatus.ACTIVE,
  PersonnelStatus.POW,
  PersonnelStatus.ON_LEAVE,
  PersonnelStatus.ON_MATERNITY_LEAVE,
  PersonnelStatus.STUDENT,
]);

const DEAD_PERSONNEL_STATUSES: ReadonlySet<PersonnelStatus> = new Set([
  PersonnelStatus.KIA,
  PersonnelStatus.ACCIDENTAL_DEATH,
  PersonnelStatus.DISEASE,
  PersonnelStatus.NATURAL_CAUSES,
  PersonnelStatus.MURDER,
  PersonnelStatus.WOUNDS,
  PersonnelStatus.MIA_PRESUMED_DEAD,
  PersonnelStatus.OLD_AGE,
  PersonnelStatus.MEDICAL_COMPLICATIONS,
  PersonnelStatus.PREGNANCY_COMPLICATIONS,
  PersonnelStatus.UNDETERMINED,
  PersonnelStatus.SUICIDE,
  PersonnelStatus.EXECUTION,
  PersonnelStatus.MISSING_PRESUMED_DEAD,
]);

const DEPARTED_UNIT_STATUSES: ReadonlySet<PersonnelStatus> = new Set([
  PersonnelStatus.RESIGNED,
  PersonnelStatus.FIRED,
  PersonnelStatus.LEFT,
  PersonnelStatus.SACKED,
  PersonnelStatus.DEFECTED,
  PersonnelStatus.STUDENT_GRADUATED,
  PersonnelStatus.RETIRED_FROM_WOUNDS,
  PersonnelStatus.MEDICAL_RETIREMENT,
  PersonnelStatus.CONTRACT_ENDED,
]);

export type NotificationSeverity =
  | 'POSITIVE'
  | 'NEUTRAL'
  | 'WARNING'
  | 'NEGATIVE';

export function isAbsent(status: PersonnelStatus): boolean {
  return ABSENT_STATUSES.has(status);
}

export function isSalaryEligible(status: PersonnelStatus): boolean {
  return SALARY_ELIGIBLE.has(status);
}

export function isDead(status: PersonnelStatus): boolean {
  return DEAD_PERSONNEL_STATUSES.has(status);
}

export function isDepartedUnit(status: PersonnelStatus): boolean {
  return isDead(status) || DEPARTED_UNIT_STATUSES.has(status);
}

export function isActiveFlexible(status: PersonnelStatus): boolean {
  return (
    status === PersonnelStatus.ACTIVE ||
    status === PersonnelStatus.CAMP_FOLLOWER
  );
}

export function getNotificationSeverity(
  status: PersonnelStatus,
): NotificationSeverity {
  if (isDead(status)) {
    return 'NEGATIVE';
  }

  if (status === PersonnelStatus.DEFECTED) {
    return 'NEGATIVE';
  }

  if (
    status === PersonnelStatus.ACTIVE ||
    status === PersonnelStatus.CAMP_FOLLOWER ||
    status === PersonnelStatus.STUDENT ||
    status === PersonnelStatus.STUDENT_GRADUATED
  ) {
    return 'POSITIVE';
  }

  if (
    status === PersonnelStatus.MIA ||
    status === PersonnelStatus.POW ||
    status === PersonnelStatus.AWOL ||
    status === PersonnelStatus.MISSING ||
    status === PersonnelStatus.DESERTED ||
    status === PersonnelStatus.WOUNDED ||
    status === PersonnelStatus.FIRED ||
    status === PersonnelStatus.SACKED ||
    status === PersonnelStatus.RETIRED_FROM_WOUNDS ||
    status === PersonnelStatus.MEDICAL_RETIREMENT
  ) {
    return 'WARNING';
  }

  return 'NEUTRAL';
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
