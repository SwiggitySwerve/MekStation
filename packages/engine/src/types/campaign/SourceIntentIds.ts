/**
 * Beginnings of the intent ids that a campaign's source builds for its own
 * orders: the server, and the game master's page. An intent id is the identity
 * of its order in the campaign's log, so the same id with other work is
 * refused. Stored ids depend on the spelling of each prefix.
 */
export enum SourceIntentPrefix {
  Removal = 'remove-participant-',
  DayWithoutLog = 'host-advance-day-',
  GmIntervention = 'gm-intervention-',
  BattleFunds = 'coop-recon-funds-',
}

const sourcePrefixes = Object.values(SourceIntentPrefix);

/** Whether `id` begins like one the source builds. A guest may not use it. */
export function isSourceIntentId(id: string): boolean {
  return sourcePrefixes.some((prefix) => id.startsWith(prefix));
}
