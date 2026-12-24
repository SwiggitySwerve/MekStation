/**
 * Timeline searches a player keeps under a name, in this browser, and the
 * "last N days" choices of the date filter they can refer to.
 */

import { useMemo } from 'react';

import { usePersistedState } from '@/hooks/usePersistedState';

import type { ITimelineFilters } from './useEventTimeline';

const STORAGE_KEY = 'mekstation:timeline-searches';
const DAY_MS = 86_400_000;

/** The day counts the date filter offers, counted back from today. */
export const RECENT_DAYS = [7, 30, 365] as const;

export const daysBefore = (today: string, days: number): string =>
  new Date(Date.parse(today) - days * DAY_MS).toISOString().slice(0, 10);

/** Which "last N days" choice these dates are on `today`, if any. */
export const recentDays = (
  dates: ITimelineFilters['campaignDates'],
  today: string,
): number | undefined =>
  RECENT_DAYS.find(
    (days) => !dates?.to && dates?.from === daysBefore(today, days),
  );

/**
 * One kept search. A "last N days" choice is kept as `lastDays` and counted
 * from the day it is used on; a custom range is kept as `from` and `to`.
 */
export interface ISavedSearch {
  readonly name: string;
  readonly searchQuery?: string;
  readonly types?: string[];
  readonly lastDays?: number;
  readonly from?: string;
  readonly to?: string;
  readonly rootEventsOnly?: boolean;
}

/** True when the search filters by campaign date, which needs a campaign. */
export const hasSavedDates = ({ lastDays, from, to }: ISavedSearch): boolean =>
  !!(lastDays || from || to);

/** The filters a kept search stands for, on `today`. */
export function filtersOfSearch(
  { searchQuery, types, lastDays, from, to, rootEventsOnly }: ISavedSearch,
  today?: string,
): ITimelineFilters {
  return {
    searchQuery,
    types,
    campaignDates:
      lastDays && today
        ? { from: daysBefore(today, lastDays) }
        : from || to
          ? { from, to }
          : undefined,
    rootEventsOnly,
  };
}

function searchOfFilters(
  name: string,
  { searchQuery, types, campaignDates, rootEventsOnly }: ITimelineFilters,
  today?: string,
): ISavedSearch {
  const lastDays = today ? recentDays(campaignDates, today) : undefined;
  return {
    name,
    searchQuery,
    types,
    rootEventsOnly,
    ...(lastDays ? { lastDays } : campaignDates),
  };
}

const isOptional = (value: unknown, is: (given: unknown) => boolean): boolean =>
  value === undefined || is(value);
const isText = (value: unknown): boolean => typeof value === 'string';
const isDay = (value: unknown): boolean =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

/** True for a stored entry with a name and at least one filter it can apply. */
function isSavedSearch(value: unknown): value is ISavedSearch {
  if (typeof value !== 'object' || value === null) return false;
  const { name, ...filters } = value as Record<string, unknown>;
  const { searchQuery, types, lastDays, from, to, rootEventsOnly } = filters;
  return (
    typeof name === 'string' &&
    name !== '' &&
    isOptional(searchQuery, isText) &&
    isOptional(types, (all) => Array.isArray(all) && all.every(isText)) &&
    isOptional(lastDays, (days) => RECENT_DAYS.some((n) => n === days)) &&
    isOptional(from, isDay) &&
    isOptional(to, isDay) &&
    isOptional(rootEventsOnly, (only) => typeof only === 'boolean') &&
    !!(searchQuery || types || lastDays || from || to || rootEventsOnly)
  );
}

export interface ISavedSearches {
  /** By name. Stored entries that cannot be used are left out. */
  readonly searches: readonly ISavedSearch[];
  /** Keeps the filters under `name`, in place of a search of that name. */
  readonly save: (
    name: string,
    filters: ITimelineFilters,
    today?: string,
  ) => void;
  readonly remove: (name: string) => void;
}

export function useSavedSearches(): ISavedSearches {
  const [stored, setStored] = usePersistedState<unknown>(STORAGE_KEY, []);
  const searches = useMemo(
    () => (Array.isArray(stored) ? stored.filter(isSavedSearch) : []),
    [stored],
  );
  const without = (name: string): ISavedSearch[] =>
    searches.filter((search) => search.name !== name);
  return {
    searches,
    save: (name, filters, today) =>
      setStored(
        [...without(name), searchOfFilters(name, filters, today)].sort((a, b) =>
          a.name.localeCompare(b.name),
        ),
      ),
    remove: (name) => setStored(without(name)),
  };
}
