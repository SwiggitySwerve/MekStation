import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { isPackedText } from '@/utils/textPacking';

import {
  createWaitingLogPacker,
  unpackWaitingLogs,
  withPackedLogs,
  withPlainLogs,
} from '../waitingLogs';

const outcome = {
  matchId: 'match-1',
  report: {
    log: Array.from({ length: 30 }, (_, sequence) => ({
      sequence,
      type: 'attack_declared',
    })),
  },
} as unknown as ICombatOutcome;

const stored = (pendingBattleOutcomes: readonly ICombatOutcome[]) =>
  JSON.stringify({
    state: { campaign: { pendingBattleOutcomes } },
    version: 0,
  });

describe('the stored form of a waiting log', () => {
  const packed = createWaitingLogPacker().pack([outcome]);

  it('is a text that reads back as the log', () => {
    expect(isPackedText(packed[0]?.report.log)).toBe(true);
    expect(unpackWaitingLogs(packed)).toEqual([outcome]);
  });

  it('is not made for a battle without events', () => {
    const empty = { ...outcome, report: { ...outcome.report, log: [] } };
    expect(createWaitingLogPacker().pack([empty])).toEqual([empty]);
  });

  it.each<[string, (text: string) => string]>([
    ['the open campaign', (text) => text],
    [
      'a copy put aside',
      (campaign) => JSON.stringify({ window: 'w', campaign, roster: null }),
    ],
    [
      'a lifecycle slot',
      (value) => JSON.stringify({ stamp: 1, campaignId: 'c', value }),
    ],
  ])('is changed to the plain list and back in %s', (_what, wrap) => {
    const plain = wrap(stored([outcome]));
    const small = wrap(stored(packed));
    expect(withPlainLogs(small)).toBe(plain);
    expect(withPackedLogs(plain)).toBe(small);
  });

  it('is exported as it is when it cannot be read', () => {
    const [{ report }] = packed;
    const log = String(report.log).slice(0, -2) as unknown as typeof report.log;
    const damaged = stored([{ ...outcome, report: { ...report, log } }]);
    expect(withPlainLogs(damaged)).toBe(damaged);
  });

  it('leaves every other stored text as it is', () => {
    for (const text of ['', 'pendingBattleOutcomes', '["packed-text-1:"]'])
      expect([withPlainLogs(text), withPackedLogs(text)]).toEqual([text, text]);
  });
});
