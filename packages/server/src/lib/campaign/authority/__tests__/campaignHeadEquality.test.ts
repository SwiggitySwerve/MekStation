/**
 * One definition of "the same campaign head", shared by the server's stale
 * checks and the browser's held reviews. A snapshot head matches only a
 * snapshot at the same version; a branch head matches only a branch head on
 * the same branch, revision and generation.
 */
import type { SoloHead } from '@/types/campaign/SoloCampaign';

import { sameCampaignHead } from '@/lib/campaign/authority/campaignHeadEquality';
import { sameCampaignHead as launchSameCampaignHead } from '@/lib/campaign/authority/campaignLaunchHead';
import { sameSoloHead } from '@/lib/campaign/authority/soloAuthority';

const SNAPSHOT: SoloHead = { kind: 'snapshot', version: 4 };
const BRANCH: SoloHead = {
  kind: 'head',
  branchId: 'root',
  revision: 7,
  effectiveGeneration: 2,
};
/** A value read back off the wire: equal, but a new object. */
const reread = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

describe('sameCampaignHead', () => {
  it('matches equal heads by value, not identity', () => {
    expect(sameCampaignHead(reread(SNAPSHOT), SNAPSHOT)).toBe(true);
    expect(sameCampaignHead(reread(BRANCH), BRANCH)).toBe(true);
  });

  it('refuses a snapshot at another version', () => {
    expect(sameCampaignHead(SNAPSHOT, { kind: 'snapshot', version: 5 })).toBe(
      false,
    );
  });

  it('never matches a snapshot head with a branch head', () => {
    expect(sameCampaignHead(SNAPSHOT, BRANCH)).toBe(false);
    expect(sameCampaignHead(BRANCH, SNAPSHOT)).toBe(false);
  });

  it.each([
    ['branch', { branchId: 'other' }],
    ['revision', { revision: 8 }],
    ['generation', { effectiveGeneration: 3 }],
  ])('refuses a branch head with another %s', (_, change) => {
    const moved = { ...BRANCH, ...change } as SoloHead;
    expect(sameCampaignHead(BRANCH, moved)).toBe(false);
    expect(sameCampaignHead(moved, BRANCH)).toBe(false);
  });

  it('is the function the server modules still export', () => {
    expect(launchSameCampaignHead).toBe(sameCampaignHead);
    expect(sameSoloHead).toBe(sameCampaignHead);
  });

  it('loads without any SQLite or persistence module', () => {
    const refuse = () => {
      throw new Error('Browser comparison loaded server persistence');
    };
    let isolated: typeof sameCampaignHead | undefined;
    jest.isolateModules(() => {
      jest.doMock('better-sqlite3', refuse);
      jest.doMock('@/services/persistence/SQLiteService', refuse);
      jest.doMock(
        '@/services/campaignPersistence/CampaignPersistenceService',
        refuse,
      );
      jest.doMock('@/lib/events/journal/SQLiteEventHistoryBranchStore', refuse);
      jest.doMock(
        '@/lib/events/journal/EventHistoryEffectiveStreamHead',
        refuse,
      );
      try {
        isolated = (
          jest.requireActual(
            '@/lib/campaign/authority/campaignHeadEquality',
          ) as {
            sameCampaignHead: typeof sameCampaignHead;
          }
        ).sameCampaignHead;
      } finally {
        jest.dontMock('better-sqlite3');
        jest.dontMock('@/services/persistence/SQLiteService');
        jest.dontMock(
          '@/services/campaignPersistence/CampaignPersistenceService',
        );
        jest.dontMock('@/lib/events/journal/SQLiteEventHistoryBranchStore');
        jest.dontMock('@/lib/events/journal/EventHistoryEffectiveStreamHead');
      }
    });
    expect(isolated?.(reread(BRANCH), BRANCH)).toBe(true);
  });
});
