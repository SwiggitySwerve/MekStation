import { InMemoryEventJournal } from '@/lib/events/journal/InMemoryEventJournal';

import { defineEventJournalConformance } from './EventJournalConformance';

defineEventJournalConformance('InMemoryEventJournal', () => {
  let journal = new InMemoryEventJournal<{ readonly value: string }>();
  return {
    current: () => journal,
    // A second instance over the first one's state: nothing is persisted.
    restart: async () => {
      journal = Object.assign(new InMemoryEventJournal(), journal);
    },
    failNextCommitAfterWrites: () => journal.failNextCommit(),
    assertStorageConsistent: () => Promise.resolve(),
    dispose: () => Promise.resolve(),
  };
});
