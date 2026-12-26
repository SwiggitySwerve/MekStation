/** A purchase paid with experience counts once for each id the page gives it. */
import type { NextApiHandler, NextApiRequest, NextApiResponse } from 'next';

import { createMocks } from 'node-mocks-http';

import { openVerifiedSQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournalRecovery';
import { SQLiteEventJournalWriter } from '@/lib/events/journal/SQLiteEventJournalWriter';
import buyEdge from '@/pages/api/pilots/[id]/buy-edge';
import improveGunnery from '@/pages/api/pilots/[id]/improve-gunnery';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import {
  getPilotRepository,
  resetPilotRepository,
  resetPilotService,
} from '@/services/pilots';
import { PilotType } from '@/types/pilot';

let id: string;
const pilot = () => getPilotRepository().getById(id)!;

async function send(route: NextApiHandler, body: object, pilotId = id) {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: 'POST',
    query: { id: pilotId },
    body: body as never,
  });
  await route(req, res);
  return {
    status: res._getStatusCode(),
    body: res._getJSONData() as { xpSpent: number; xpRemaining: number },
  };
}

const create = (startingXp: number) =>
  getPilotRepository().create({
    identity: { name: 'Mara Voss' },
    type: PilotType.Persistent,
    skills: { gunnery: 2, piloting: 5 },
    startingXp,
  }).id!;

beforeEach(() => {
  resetSQLiteService();
  resetPilotRepository();
  resetPilotService();
  getSQLiteService({ path: ':memory:' }).initialize();
  id = create(5000);
});
afterEach(() => {
  jest.restoreAllMocks();
  resetSQLiteService();
});

it('answers the same id again without a second price, also for the last step', async () => {
  const first = await send(improveGunnery, { purchaseId: 'a' });
  expect(first.status).toBe(200);
  expect(first.body.xpSpent).toBeGreaterThan(0);
  expect(await send(improveGunnery, { purchaseId: 'a' })).toEqual(first);
  expect(pilot().skills.gunnery).toBe(1);

  await send(buyEdge, { edge: 0, purchaseId: 'b' });
  await send(buyEdge, { edge: 0, purchaseId: 'b' });
  const once = pilot().career!.xp;
  await send(buyEdge, { edge: 0, purchaseId: 'c' });
  expect(first.body.xpRemaining - once).toBe(once - pilot().career!.xp);
  await openVerifiedSQLiteEventJournal(getSQLiteService().getDatabase());
});

it('refuses an id that paid for something else', async () => {
  await send(buyEdge, { edge: 0, purchaseId: 'a' });
  const { xp } = pilot().career!;
  for (const answer of [
    await send(buyEdge, { edge: 1, purchaseId: 'a' }),
    await send(improveGunnery, { purchaseId: 'a' }),
    await send(buyEdge, { edge: 0, purchaseId: 'a' }, create(5000)),
  ])
    expect(answer.status).toBe(409);
  expect(pilot().career!.xp).toBe(xp);
});

it('keeps no id of a refused purchase', async () => {
  id = create(0);
  expect((await send(buyEdge, { edge: 0, purchaseId: 'a' })).status).toBe(400);
  getPilotRepository().addXp(id, 500);
  expect((await send(buyEdge, { edge: 0, purchaseId: 'a' })).status).toBe(200);
});

it('takes nothing when the purchase cannot be written down', async () => {
  jest
    .spyOn(SQLiteEventJournalWriter.prototype, 'appendInBorrowedTransaction')
    .mockImplementation(() => {
      throw new Error('disk full');
    });
  await expect(send(improveGunnery, { purchaseId: 'a' })).rejects.toThrow(
    'disk full',
  );
  expect(pilot()).toMatchObject({
    skills: { gunnery: 2 },
    career: { xp: 5000 },
  });
});
