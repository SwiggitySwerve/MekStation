/** @spec docs/OWNER-DECISIONS.md#shared-history-and-repair */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { SerializedCampaignBody } from '@/types/campaign/SerializedCampaign';

import { campaignFromBackup } from '@/lib/campaign/battle/battleCorrection';

import {
  canLoadCampaignBody,
  canLoadCampaignDashboard,
  deserializeCampaignBody,
  serializeCampaign,
} from '../serializeCampaign';
import { buildPopulatedCampaign } from './campaignFixture';

const body = serializeCampaign(buildPopulatedCampaign());

it('accepts a real older save with no forces assigned, corrections or loans', () => {
  const old = JSON.parse(
    readFileSync(
      join(__dirname, 'fixtures', 'missionStatusesPreMachine.json'),
      'utf8',
    ),
  ) as SerializedCampaignBody;
  expect(old.forces).toEqual([]);
  expect(canLoadCampaignBody(old)).toBe(true);
  expect(
    canLoadCampaignBody(serializeCampaign(deserializeCampaignBody(old))),
  ).toBe(true);
});

it.each([
  { options: null },
  { options: [] },
  { options: 'default' },
  { battleCorrections: {} },
  { battleCorrections: [null] },
  { battleCorrections: [{}] },
  {
    battleCorrections: [
      { correctedAt: body.currentDate, lost: { battleIds: null } },
    ],
  },
])('rejects unusable dashboard data in a cache or save %j', (patch) => {
  const damaged = { ...body, ...patch } as SerializedCampaignBody;
  expect(canLoadCampaignDashboard(damaged)).toBe(false);
  expect(canLoadCampaignBody(damaged)).toBe(false);
});

it.each([undefined, null])('rejects a missing force list (%p)', (forces) => {
  expect(
    canLoadCampaignBody({
      ...body,
      forces,
    } as unknown as SerializedCampaignBody),
  ).toBe(false);
});

it('accepts a backup restore but rejects unusable battle ids in its history', () => {
  const restored = campaignFromBackup({
    saved: body,
    current: body,
    nowIso: body.currentDate,
  });
  expect(canLoadCampaignBody(restored)).toBe(true);
  const correction = restored.battleCorrections![0];
  const lost = { ...correction.lost, battleIds: [null] as never };
  expect(
    canLoadCampaignBody({
      ...restored,
      battleCorrections: [{ ...correction, lost }],
    }),
  ).toBe(false);
});

function withAmount(amount: unknown): SerializedCampaignBody {
  const [first, second] = body.finances.transactions;
  return {
    ...body,
    finances: {
      ...body.finances,
      transactions: [first, { ...second, amount: amount as number }],
    },
  };
}

it.each([undefined, null, '100', Infinity, 4.005])(
  'rejects a ledger entry whose amount %p cannot survive the next save',
  (amount) => {
    expect(canLoadCampaignBody(withAmount(amount))).toBe(false);
  },
);

it.each([0, -12.34, 1.01, 123456.78])(
  'keeps an exact ledger amount of %p through a page save',
  (amount) => {
    const saved = withAmount(amount);
    expect(canLoadCampaignBody(saved)).toBe(true);
    expect(serializeCampaign(deserializeCampaignBody(saved)).finances).toEqual(
      saved.finances,
    );
  },
);

it('does not let missing loan money become zero on resave', () => {
  const loan = {
    id: 'loan',
    principal: 100.25,
    monthlyPayment: 10.12,
    remainingPrincipal: 0,
    annualRate: 0.04,
    termMonths: 12,
    paymentsRemaining: 0,
    startDate: body.currentDate,
    nextPaymentDate: body.currentDate,
    isDefaulted: false,
  };
  const saved = { ...body, finances: { ...body.finances, loans: [loan] } };
  expect(canLoadCampaignBody(saved)).toBe(true);
  expect(serializeCampaign(deserializeCampaignBody(saved)).finances).toEqual(
    saved.finances,
  );
  for (const key of ['principal', 'monthlyPayment', 'remainingPrincipal']) {
    const damaged = { ...loan, [key]: undefined };
    expect(
      canLoadCampaignBody({
        ...body,
        finances: { ...body.finances, loans: [damaged] },
      }),
    ).toBe(false);
  }
});

it('rejects a balance that changes on the next page save', () => {
  expect(
    canLoadCampaignBody({
      ...body,
      finances: { ...body.finances, balance: 4.005 },
    }),
  ).toBe(false);
});
