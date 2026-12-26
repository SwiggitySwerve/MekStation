import type { RandomFn } from '@/types/campaign/events/randomEventTypes';

import { itemAt } from '@/utils/indexed';

export function selectRandomEvent<T>(
  events: readonly T[],
  random: RandomFn,
): T {
  const index = Math.floor(random() * events.length);
  return itemAt(events, index);
}

export function isBirthday(
  birthDate: string | Date | undefined,
  currentDate: string,
): boolean {
  if (!birthDate) return false;
  const birth = new Date(birthDate);
  const current = new Date(currentDate);
  return (
    birth.getUTCMonth() === current.getUTCMonth() &&
    birth.getUTCDate() === current.getUTCDate()
  );
}

export function isSpecificDate(
  month: number,
  day: number,
  currentDate: string,
): boolean {
  const d = new Date(currentDate);
  return d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

export function calculateAge(
  birthDate: string | Date,
  currentDate: string,
): number {
  const birth = new Date(birthDate);
  const current = new Date(currentDate);
  let age = current.getUTCFullYear() - birth.getUTCFullYear();
  const monthDiff = current.getUTCMonth() - birth.getUTCMonth();
  if (
    monthDiff < 0 ||
    (monthDiff === 0 && current.getUTCDate() < birth.getUTCDate())
  ) {
    age--;
  }
  return age;
}

/** Repeatable rolls for the event tests; the game draws from the campaign's own dice. */
export function createSeededRandom(seed: number): RandomFn {
  let state = seed;
  return () => {
    state = (1103515245 * state + 12345) & 0x7fffffff;
    return state / 0x7fffffff;
  };
}
