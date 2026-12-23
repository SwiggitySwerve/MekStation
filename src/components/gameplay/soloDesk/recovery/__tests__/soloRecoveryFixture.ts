/** Server-shaped recovery quotes shared by the panel's behaviour and axe tests. */
import type { ISoloOperationDesk } from '@/types/campaign/SoloOperations';
import type { ISoloRecoveryQuote } from '@/types/campaign/SoloRecovery';

import { fullDesk } from '../../roster/__tests__/soloRosterFixture';

export const SERVICE_ID = 'a'.repeat(64);
export const CARE_ID = 'b'.repeat(64);
export const REST_ID = 'c'.repeat(64);

export const serviceQuote: ISoloRecoveryQuote = {
  id: SERVICE_ID,
  kind: 'service',
  unitId: 'u-atlas',
  title: 'Full service: Atlas AS7-D',
  details: ['Restore 12 armor points', 'Reload AC/20 ammunition'],
  cost: 18_500,
  upkeep: 900,
  days: 3,
  endsOn: '3025-02-05T00:00:00.000Z',
  balanceAfter: 980_600,
  stock: [
    { partId: 'armor-pt', available: 4, use: 4, buy: 8, cost: 1_600 },
    { partId: 'ac20-ammo', available: 2, use: 1, buy: 0, cost: 0 },
  ],
  readiness: [
    { unitId: 'u-atlas', status: 'eligible', reason: 'Armor and ammo full' },
  ],
};

export const careQuote: ISoloRecoveryQuote = {
  id: CARE_ID,
  kind: 'care',
  pilotId: 'p-ana',
  unitId: 'u-atlas',
  title: 'Medical care: Ana',
  details: ['Treat 1 wound'],
  cost: 0,
  upkeep: 0,
  days: 7,
  endsOn: '3025-02-09T00:00:00.000Z',
  balanceAfter: 1_000_000,
  stock: [],
  readiness: [
    {
      unitId: 'u-atlas',
      status: 'risky',
      reason: 'Ana heals 1 of 2 wounds',
    },
  ],
};

export const restQuote: ISoloRecoveryQuote = {
  id: REST_ID,
  kind: 'rest',
  title: 'Rest the company',
  details: [],
  cost: 0,
  upkeep: 0,
  days: 1,
  endsOn: '3025-02-03T00:00:00.000Z',
  balanceAfter: 1_000_000,
  stock: [],
  blocked: 'No pilot needs rest.',
  readiness: [],
};

export const recoveryDesk: ISoloOperationDesk = {
  ...fullDesk,
  recovery: [serviceQuote, careQuote, restQuote],
};
