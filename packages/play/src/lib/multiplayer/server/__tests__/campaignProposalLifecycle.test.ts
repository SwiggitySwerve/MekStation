import type {
  ProposalEvent,
  ProposalPhase,
} from '@/lib/multiplayer/server/campaignProposalLifecycle';

import { CampaignProposalLifecycles } from '@/lib/multiplayer/server/campaignProposalLifecycle';

const EVENTS: readonly ProposalEvent[] = [
  'refuse',
  'queue',
  'commit',
  'approve',
  'veto',
  'timeout',
  'close',
  'answered',
  'unread',
];

/** How to reach each phase, and the only events it answers. */
const PHASES: readonly [
  ProposalPhase,
  readonly ProposalEvent[],
  Partial<Record<ProposalEvent, ProposalPhase>>,
][] = [
  [
    'checking',
    [],
    { refuse: 'settled', queue: 'queued', commit: 'committing' },
  ],
  [
    'queued',
    ['queue'],
    {
      approve: 'committing',
      veto: 'settled',
      timeout: 'settled',
      close: 'settled',
    },
  ],
  ['committing', ['commit'], { answered: 'settled', unread: 'unconfirmed' }],
  ['settled', ['refuse'], {}],
  [
    'unconfirmed',
    ['commit', 'unread'],
    {
      approve: 'committing',
      veto: 'committing',
      answered: 'settled',
      unread: 'unconfirmed',
      close: 'settled',
    },
  ],
];

describe('the moves of a proposal', () => {
  it.each(PHASES)('from %s', (phase, path, next) => {
    for (const event of EVENTS) {
      const proposals = new CampaignProposalLifecycles<string>();
      expect(proposals.reserve('p')).toBe(true);
      for (const step of path) proposals.move('p', step, { waiting: 'order' });
      expect(proposals.phaseOf('p')).toBe(phase);

      const before = proposals.move('p', event);

      expect([event, before?.phase]).toEqual([
        event,
        next[event] === undefined ? undefined : phase,
      ]);
      expect([event, proposals.phaseOf('p')]).toEqual([
        event,
        next[event] ?? phase,
      ]);
      expect(proposals.reserve('p')).toBe(false);
    }
  });

  it('knows nothing about an id nobody submitted', () => {
    const proposals = new CampaignProposalLifecycles<string>();
    expect(proposals.move('p', 'approve')).toBeNull();
    expect(proposals.has('p')).toBe(false);
  });
});
