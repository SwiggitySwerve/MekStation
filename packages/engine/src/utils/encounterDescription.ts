import type { IEncounter } from '@/types/encounter';

/**
 * An encounter's description as a person reads it. A campaign mission without
 * a text of its own is stored as "Campaign mission <id> for <campaign>."; the
 * encounter's name already says which contract it is, so the id is left out.
 */
export function encounterDescription({
  description,
}: Pick<IEncounter, 'description'>): string | undefined {
  return description?.replace(
    /^Campaign mission (?:contract|mission)-[\w-]+ for /,
    'Campaign mission for ',
  );
}
