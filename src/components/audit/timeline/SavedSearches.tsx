/**
 * The button and dialog for saved searches: keep the current filters under a
 * name, pick a kept search, or delete one. Nothing is drawn while no filter is
 * set and no search is kept.
 */
import React, { useState } from 'react';

import type { ITimelineFilters } from '@/hooks/audit/useEventTimeline';

import {
  Button,
  ConfirmDialog,
  Dialog,
  IconButton,
  Input,
} from '@/components/ui';
import {
  filtersOfSearch,
  hasSavedDates,
  useSavedSearches,
} from '@/hooks/audit/useSavedSearches';

interface SavedSearchesProps {
  readonly filters: ITimelineFilters;
  /** True when the filters are worth keeping. */
  readonly canSave: boolean;
  /** Today in the campaign; without it, searches with dates are not offered. */
  readonly campaignToday?: string;
  /** The filters of a picked search. */
  readonly onPick: (filters: ITimelineFilters) => void;
}

export function SavedSearches({
  filters,
  canSave,
  campaignToday,
  onPick,
}: SavedSearchesProps): React.ReactElement | null {
  const { searches, save, remove } = useSavedSearches();
  const [isOpen, setIsOpen] = useState(false);
  const [name, setName] = useState('');
  const [problem, setProblem] = useState<string>();
  const [doomed, setDoomed] = useState<string>();

  const offered = searches.filter(
    (search) => campaignToday || !hasSavedDates(search),
  );
  if (!canSave && !offered.length) return null;

  const title = offered.length ? 'Saved Searches' : 'Save Search';
  const isTaken = searches.some((search) => search.name === name.trim());

  return (
    <>
      <Button
        onClick={() => {
          setName('');
          setProblem(undefined);
          setIsOpen(true);
        }}
      >
        {title}
      </Button>
      <Dialog
        isOpen={isOpen && !doomed}
        onClose={() => setIsOpen(false)}
        title={title}
      >
        {canSave && (
          <form
            className="flex items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (!name.trim()) return setProblem('Enter a name.');
              save(name.trim(), filters, campaignToday);
              setIsOpen(false);
            }}
          >
            <div className="min-w-0 flex-1">
              <Input
                label="Name"
                value={name}
                maxLength={60}
                error={problem}
                onChange={({ target }) => {
                  setName(target.value);
                  setProblem(undefined);
                }}
              />
            </div>
            <Button type="submit" variant="primary">
              {isTaken ? 'Replace' : 'Save'}
            </Button>
          </form>
        )}
        {offered.length > 0 && (
          <ul
            aria-label="Saved searches"
            className={`space-y-2 ${canSave ? 'mt-4' : ''}`}
          >
            {offered.map((search) => (
              <li key={search.name} className="flex items-center gap-2">
                <Button
                  className="min-w-0 flex-1 !justify-start [overflow-wrap:anywhere]"
                  onClick={() => {
                    onPick(filtersOfSearch(search, campaignToday));
                    setIsOpen(false);
                  }}
                >
                  {search.name}
                </Button>
                <IconButton
                  icon="trash"
                  label={`Delete ${search.name}`}
                  onClick={() => setDoomed(search.name)}
                />
              </li>
            ))}
          </ul>
        )}
      </Dialog>
      <ConfirmDialog
        isOpen={!!doomed}
        title="Delete Saved Search?"
        confirmLabel="Delete Search"
        onCancel={() => setDoomed(undefined)}
        onConfirm={() => {
          if (doomed) remove(doomed);
          setDoomed(undefined);
          setIsOpen(false);
        }}
      >
        &quot;{doomed}&quot; is removed from this browser.
      </ConfirmDialog>
    </>
  );
}
