import { titleWords } from '@/utils/formatting/titleWords';

/** A faction id as a name: `free-worlds-league` reads "Free Worlds League". */
export const factionName = (factionId: string): string => titleWords(factionId);
