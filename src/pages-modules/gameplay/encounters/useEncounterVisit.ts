import { useState } from 'react';

/** One showing of an encounter. Coming back to it later is another visit. */
export interface IEncounterVisit {
  readonly encounterId: string | null;
}

/**
 * The visit the page is in; another object once `encounterId` changes. Next.js
 * keeps the page's state then, so what belongs to a visit is kept with it.
 */
export function useEncounterVisit(encounterId: string | null): IEncounterVisit {
  const [visit, setVisit] = useState<IEncounterVisit>({ encounterId });
  if (visit.encounterId === encounterId) return visit;
  const next = { encounterId };
  setVisit(next);
  return next;
}

/** Whether work is `running` that began in this visit, not in an earlier one. */
export function useBegunInVisit(
  running: boolean,
  visit: IEncounterVisit,
): boolean {
  const [begunIn, setBegunIn] = useState<IEncounterVisit | null>(null);
  const owner = running ? (begunIn ?? visit) : null;
  if (owner !== begunIn) setBegunIn(owner);
  return owner === visit;
}
