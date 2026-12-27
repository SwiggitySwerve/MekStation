/** A match with a gap is refused and quarantined; the other one keeps running. */

import { ReplayQuarantineRegistry } from '@/lib/events/replay/ReplayQuarantineRegistry';

import { InMemoryMatchStore } from '../InMemoryMatchStore';
import { recoverActiveMatches } from '../MatchRecovery';
import {
  isolationLiveHost,
  isolationMatchMeta,
  isolationProbeSocket,
  punchSequenceGap,
} from './matchIsolationFixtures';

describe('per-session quarantine isolation', () => {
  it('a gapped session is quarantined while the healthy one keeps serving', async () => {
    const store = new InMemoryMatchStore();
    await store.createMatch(isolationMatchMeta('match-healthy'));
    await isolationLiveHost('match-healthy', store);
    const healthyLog = await store.getEvents('match-healthy', 0);
    expect(healthyLog.length).toBeGreaterThanOrEqual(2);

    await store.createMatch(isolationMatchMeta('match-gapped'));
    await punchSequenceGap(store, 'match-gapped', healthyLog);

    const quarantine = new ReplayQuarantineRegistry();
    const result = await recoverActiveMatches(store, quarantine);

    expect(result.blocked.map((entry) => entry.matchId)).toEqual([
      'match-gapped',
    ]);
    expect(result.blocked[0]?.reason).toBe('sequence-gap');
    expect(result.hosts.has('match-gapped')).toBe(false);
    expect(
      quarantine.isQuarantined({
        authorityType: 'match',
        authorityId: 'match-gapped',
      }),
    ).toBe(true);

    const recovered = result.hosts.get('match-healthy');
    expect(recovered).toBeDefined();
    expect(
      quarantine.isQuarantined({
        authorityType: 'match',
        authorityId: 'match-healthy',
      }),
    ).toBe(false);
    expect(
      await recovered!.admitSocket(isolationProbeSocket(), 'pA'),
    ).not.toBeNull();
  });
});
