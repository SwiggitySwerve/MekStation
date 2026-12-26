import type { ICampaignActivityEntry } from '@/lib/campaign/activity/campaignActivityProjection';
import type { IActivityLogEntry } from '@/types/campaign/ActivityLog';

import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';

import {
  campaignActivityFeedNotice,
  displayRowsFromCampaignActivityFeed,
  SHARED_ACTIVITY_LOG_EMPTY_MESSAGE,
  activityCategoriesFor,
  activityDateOf,
  toCampaignActivityDisplayRow,
  toCampaignActivityDisplayRows,
} from '../campaignActivityDisplay';

const FIRST: ICampaignActivityEntry = {
  ordinal: 0,
  occurredAt: '3025-01-02T00:00:00.000Z',
  campaignDay: 5,
  category: 'finances',
  message: 'Spent 1,000 C-bills on Refit.',
  actorPlayerId: 'participant-1',
};

const SECOND: ICampaignActivityEntry = {
  ordinal: 12,
  occurredAt: '3025-01-03T00:00:00.000Z',
  campaignDay: 2,
  category: 'personnel',
  message: 'Hired Rook',
  actorPlayerId: 'participant-2',
};

const LOCAL: IActivityLogEntry = {
  id: 'fifo-1',
  timestamp: '3025-01-01T00:00:00.000Z',
  campaignDay: 1,
  message: 'Local-only spend',
  category: 'battle',
  payload: {
    missionId: 'm-1',
    missionName: 'Local Only',
    result: 'victory',
  },
};

describe('activityCategoriesFor', () => {
  it('offers the game master category only when a row has it', () => {
    const row = toCampaignActivityDisplayRow(FIRST);
    expect(activityCategoriesFor([row])).not.toContain('game-master');
    expect(
      activityCategoriesFor([row, { ...row, category: 'game-master' }]),
    ).toContain('game-master');
  });
});

describe('toCampaignActivityDisplayRow', () => {
  it('maps ordinal to id and copies day, category, and message', () => {
    expect(toCampaignActivityDisplayRow(FIRST)).toEqual({
      id: '0',
      campaignDay: 5,
      category: 'finances',
      message: 'Spent 1,000 C-bills on Refit.',
    });
    expect(toCampaignActivityDisplayRow(SECOND).id).toBe('12');
  });
});

describe('a removed player in the log', () => {
  it('is never shown by their stored id', () => {
    const removed = 'Removed participant pid_7Qx';
    expect(
      toCampaignActivityDisplayRow({ ...FIRST, message: removed }).message,
    ).toBe('Removed participant Player');
  });
});

describe('toCampaignActivityDisplayRows', () => {
  it('preserves caller order and does not sort by campaign day', () => {
    expect(
      toCampaignActivityDisplayRows([FIRST, SECOND]).map((row) => row.id),
    ).toEqual(['0', '12']);
    expect(
      toCampaignActivityDisplayRows([SECOND, FIRST]).map(
        (row) => row.campaignDay,
      ),
    ).toEqual([2, 5]);
  });
});

describe('the date of a row', () => {
  const start = new Date('3025-01-01T00:00:00.000Z');

  it('is the saved one, else counted from the first day, else missing', () => {
    expect(activityDateOf({ campaignDate: '3025-03-01', campaignDay: 5 })).toBe(
      '3025-03-01',
    );
    expect(activityDateOf({ campaignDay: 5 }, start)).toBe('3025-01-06');
    expect(activityDateOf({ campaignDay: 5 })).toBeUndefined();
  });

  it("is shown in the reader's own format", () => {
    const [row] = displayRowsFromCampaignActivityFeed(
      {
        source: 'local',
        entries: [{ ...LOCAL, campaignDay: 5 }],
        sourceLabel: '',
      } as never,
      start,
    );
    expect(row.date).toBe(formatCampaignDate(new Date('3025-01-06')));
  });
});

describe('displayRowsFromCampaignActivityFeed', () => {
  it('shows cached authoritative rows with a nonblocking refresh warning', () => {
    const feed = {
      source: 'authoritative',
      status: 'error',
      entries: [FIRST],
      viewerSeat: 'gm',
      message: 'Offline',
    } as const;
    expect(displayRowsFromCampaignActivityFeed(feed)).toEqual(
      toCampaignActivityDisplayRows([FIRST]),
    );
    expect(campaignActivityFeedNotice(feed)).toMatchObject({
      keepsEntries: true,
    });
    expect(campaignActivityFeedNotice(feed)?.message).toContain(
      'previously loaded',
    );
  });

  it('maps ready authoritative entries and yields nothing for forbidden', () => {
    expect(
      displayRowsFromCampaignActivityFeed({
        source: 'authoritative',
        status: 'ready',
        entries: [FIRST, SECOND],
        viewerSeat: 'player',
      }),
    ).toEqual(toCampaignActivityDisplayRows([FIRST, SECOND]));
    expect(
      displayRowsFromCampaignActivityFeed({
        source: 'authoritative',
        status: 'forbidden',
        entries: [FIRST],
        viewerSeat: null,
        message: 'not a participant in this session',
      }),
    ).toEqual([]);
  });

  it('maps local FIFO rows by their existing id', () => {
    expect(
      displayRowsFromCampaignActivityFeed({
        source: 'local',
        entries: [LOCAL],
        sourceLabel: "This browser's campaign log (not shared)",
      }),
    ).toEqual([
      {
        id: 'fifo-1',
        campaignDay: 1,
        category: 'battle',
        message: 'Local-only spend',
      },
    ]);
  });
});

describe('repairs that wait for parts', () => {
  const waiting = (key: string, message: string): IActivityLogEntry => ({
    ...LOCAL,
    id: `act-day-c1-standing-repair_blocked-${key}`,
    category: 'technical',
    message,
    payload: {
      event: 'day-event',
      dayEventType: 'repair_blocked',
      severity: 'warning',
    },
  });
  const shown = (entries: readonly IActivityLogEntry[]) =>
    displayRowsFromCampaignActivityFeed({
      source: 'local',
      entries,
      sourceLabel: "This browser's campaign log (not shared)",
    }).map(({ message }) => message);

  it('shows the latest line of each unit, also in older saves', () => {
    const old = 'Repair blocked for Atlas: missing parts';
    const saved = [
      waiting('Repair blocked for u-1: missing parts-0', old),
      waiting('Repair blocked for u-1: missing parts-1', old),
      LOCAL,
      waiting('Repair blocked for u-1: missing parts-2', old),
    ];
    expect(shown(saved)).toEqual([LOCAL.message, old]);
    const now = 'Repair blocked for Atlas: 3 repairs wait for parts';
    expect(shown([...saved, waiting('u-1-0', now)])).toEqual([
      LOCAL.message,
      now,
    ]);
  });

  it('keeps the lines of two units with one name', () => {
    const line = 'Repair blocked for Atlas: 1 repair waits for parts';
    expect(shown([waiting('u-1-0', line), waiting('u-2-0', line)])).toEqual([
      line,
      line,
    ]);
  });
});

describe('campaignActivityFeedNotice', () => {
  it('keeps a 403 as the server message rather than empty-ready', () => {
    expect(
      campaignActivityFeedNotice({
        source: 'authoritative',
        status: 'forbidden',
        entries: [],
        viewerSeat: null,
        message: 'not a participant in this session',
      }),
    ).toEqual({
      testid: 'activity-log-forbidden',
      message: 'not a participant in this session',
    });
    expect(
      campaignActivityFeedNotice({
        source: 'authoritative',
        status: 'ready',
        entries: [],
        viewerSeat: 'gm',
      })?.message,
    ).toBe(SHARED_ACTIVITY_LOG_EMPTY_MESSAGE);
  });
});

describe('messages saved with ids and code words', () => {
  it.each([
    [
      'Scenario generated for Espionage for Clan Wolf: hold_the_line',
      'Scenario generated for Espionage for Clan Wolf: Hold The Line',
    ],
    [
      'Launchable encounter created for scenario scn-contract-1798-force-1',
      'Battle ready to launch',
    ],
    ['Refit of my_mech: done', 'Refit of my_mech: done'],
  ])('shows %s as %s', (saved, plain) => {
    expect(
      toCampaignActivityDisplayRow({ ...FIRST, message: saved }).message,
    ).toBe(plain);
  });
});

describe('the end of a contract', () => {
  const messages = (...stored: readonly (string | [string, number])[]) =>
    displayRowsFromCampaignActivityFeed({
      source: 'local',
      sourceLabel: "This browser's campaign log (not shared)",
      entries: stored.map((one, index) => {
        const [message, campaignDay] = typeof one === 'string' ? [one, 1] : one;
        return { ...LOCAL, id: `e${index}`, message, campaignDay };
      }),
    }).map(({ id, message }) => `${id} ${message}`);

  it('is one row with the contract, its result and its amount', () => {
    expect(
      messages(
        'Contract "Raid" fulfilled (Partial Success)',
        'Hired Rook',
        'Contract "Raid" final payment: 250,000 C-bills',
      ),
    ).toEqual([
      'e0 Contract "Raid" closed (Partial Success); paid 250,000 C-bills',
      'e1 Hired Rook',
    ]);
  });

  it('is one row whichever entry was stored first', () => {
    expect(
      messages(
        'Contract "Raid" final payment: 9 C-bills',
        'Contract "Raid" fulfilled (Success)',
      ),
    ).toEqual(['e0 Contract "Raid" closed (Success); paid 9 C-bills']);
  });

  it('never joins two contracts, two days, or a result without a payment', () => {
    const apart: readonly (string | [string, number])[] = [
      'Contract "Raid" fulfilled (Failed)',
      'Contract "Garrison" final payment: 9 C-bills',
      ['Contract "Garrison" fulfilled (Success)', 2],
    ];
    expect(messages(...apart)).toHaveLength(3);
  });

  it('gives each of two contracts of one name its own payment', () => {
    expect(
      messages(
        'Contract "Raid" fulfilled (Success)',
        'Contract "Raid" final payment: 1 C-bills',
        'Contract "Raid" fulfilled (Failed)',
        'Contract "Raid" final payment: 2 C-bills',
      ),
    ).toEqual([
      'e0 Contract "Raid" closed (Success); paid 1 C-bills',
      'e2 Contract "Raid" closed (Failed); paid 2 C-bills',
    ]);
  });
});
