/**
 * A transaction-local result may be used twice. Across an unlocked action,
 * the owner and the complete campaign source must be checked again.
 * @spec openspec/specs/campaign-authority/spec.md
 * @spec openspec/specs/campaign-combat-loop/spec.md
 */
import { soloDatabase } from '@/lib/campaign/authority/soloAuthority';
import { enrollSoloWorkspace } from '@/lib/campaign/authority/soloWorkspace';
import { getForceRepository } from '@/services/forces/ForceRepository';
import { GameSide } from '@/types/gameplay';

import { saveCampaignBattle } from '../campaignBattle';
import { soloBattleView } from '../soloBattleView';
import {
  commitSoloAction,
  launchSoloEncounter,
  loadSoloBattle,
  previewSoloEncounter,
} from '../soloEncounter';
import {
  prepareSoloOperation,
  soloOperationDesk,
  launchSoloOperation,
} from '../soloOperations';
import { applySoloBattle } from '../soloSettlement';
import { restart, withSoloDatabase } from './soloFixture';
import {
  twoUnitCompany,
  freshAccess,
  operationSettings,
} from './soloOperationsFixture';

withSoloDatabase();

function stage(mode: 'snapshot' | 'journal') {
  const access = freshAccess();
  enrollSoloWorkspace(access, twoUnitCompany(), mode);
  const initial = soloOperationDesk(access);
  const input = {
    ...operationSettings,
    commandId: 'review',
    expected: initial.head,
    forceId: initial.forces[0].id,
    offerId: initial.offers[0].id,
  };
  return { access, input };
}

function reads() {
  const db = soloDatabase();
  const queries = jest.spyOn(db, 'prepare');
  const forces = jest.spyOn(getForceRepository(), 'getForceById');
  return {
    counts() {
      const sql = queries.mock.calls.map(([query]) =>
        query.replace(/\s+/g, ' '),
      );
      return {
        authority: sql.filter((query) =>
          /SELECT payload FROM campaigns WHERE id/i.test(query),
        ).length,
        history: sql.filter((query) =>
          /match_id AS matchId, save FROM solo_battles/i.test(query),
        ).length,
        forces: forces.mock.calls.length,
      };
    },
    clear() {
      queries.mockClear();
      forces.mockClear();
    },
    restore() {
      queries.mockRestore();
      forces.mockRestore();
    },
  };
}

it.each(['snapshot', 'journal'] as const)(
  'keeps one copy of each live force through %s review and rereads both at launch',
  async (mode) => {
    const { access, input } = stage(mode);
    const probe = reads();
    try {
      const review = prepareSoloOperation(access, input);
      const preparing = probe.counts();
      probe.clear();
      const direct = previewSoloEncounter(access, review.selection);
      const previewing = probe.counts();
      expect(review).toEqual({ ...direct.request, launchId: input.commandId });
      probe.clear();
      const desk = soloOperationDesk(access);
      const reviewing = probe.counts();
      expect(desk.operation).toMatchObject({
        kind: 'review',
        request: review,
        opponents: [operationSettings.opponentRef],
      });
      probe.clear();
      const original = await launchSoloOperation(access, review);
      const launching = probe.counts();
      probe.clear();
      expect(await launchSoloOperation(access, review)).toEqual(original);
      const retrying = probe.counts();
      expect({
        preparing: preparing.forces,
        previewing,
        reviewing,
        launching,
        retrying,
      }).toEqual({
        preparing: 4, // two empty formations, then the two completed formations
        previewing: { authority: 1, history: 0, forces: 2 },
        reviewing: { authority: 1, history: 0, forces: 2 }, // no history table before the first launch
        launching: { authority: 2, history: 0, forces: 4 }, // fresh reads on both sides of asynchronous preparation
        retrying: { authority: 1, history: 1, forces: 0 },
      });
    } finally {
      probe.restore();
    }
  },
);

it('cannot bypass a workspace review through the headless launch service', async () => {
  const { access, input } = stage('snapshot');
  const review = prepareSoloOperation(access, input);
  await expect(
    launchSoloEncounter(access, { ...review, launchId: 'alternate' }),
  ).rejects.toThrow(/review/);
  expect(soloOperationDesk(access).operation).toMatchObject({
    kind: 'review',
    request: review,
  });
});

it('rechecks the open review after preparation even when the head and both forces are unchanged', async () => {
  const { access, input } = stage('journal');
  const review = prepareSoloOperation(access, input);
  const launch = launchSoloOperation(access, review);
  const db = soloDatabase();
  db.prepare(
    'UPDATE solo_operation_reviews SET closed=1 WHERE campaign_id=?',
  ).run(access.campaignId);
  await expect(launch).rejects.toThrow(/review/);
  db.prepare(
    'UPDATE solo_operation_reviews SET closed=0 WHERE campaign_id=?',
  ).run(access.campaignId);
  expect(soloOperationDesk(access).operation).toMatchObject({
    kind: 'review',
    request: review,
  });
});

it.each(['snapshot', 'journal'] as const)(
  'reads one verified %s history and source for status, settlement and retry',
  async (mode) => {
    const { access, input } = stage(mode);
    const opened = await launchSoloOperation(
      access,
      prepareSoloOperation(access, input),
    );
    const { id, events } = opened.session;
    const probe = reads();
    try {
      expect(soloOperationDesk(access).operation).toMatchObject({
        kind: 'playing',
        matchId: id,
      });
      const playing = probe.counts();
      probe.clear();
      const completed = commitSoloAction(access, id, events.length, {
        kind: 'Concede',
        side: GameSide.Player,
      });
      const acting = probe.counts();
      probe.clear();
      expect(soloOperationDesk(access).operation).toMatchObject({
        kind: 'ended',
        matchId: id,
      });
      const ended = probe.counts();
      probe.clear();
      const receipt = applySoloBattle(access, id);
      const settling = probe.counts();
      probe.clear();
      expect(applySoloBattle(access, id)).toEqual(receipt);
      const retry = probe.counts();
      probe.clear();
      expect(soloBattleView(access, id)).toMatchObject({
        receipt,
        session: { id },
      });
      const replay = probe.counts();
      const stored = soloDatabase()
        .prepare(
          'SELECT battle_digest FROM solo_battle_receipts WHERE match_id=?',
        )
        .pluck()
        .get(id);
      expect(stored).toBe(saveCampaignBattle(completed).digest);
      const one = { history: 1, authority: 1, forces: 0 };
      expect({ playing, acting, ended, settling, retry, replay }).toEqual({
        playing: one,
        acting: { ...one, authority: 2 },
        ended: one,
        settling: { ...one, authority: mode === 'journal' ? 2 : 1 }, // recheck a checkpoint just appended
        retry: one,
        replay: one,
      });
    } finally {
      probe.restore();
    }
  },
);

it('does not reuse verified history when a complete save changes at the same head', async () => {
  const { access, input } = stage('journal');
  const { session } = await launchSoloOperation(
    access,
    prepareSoloOperation(access, input),
  );
  const { id } = session;
  const final = commitSoloAction(access, id, session.events.length, {
    kind: 'Concede',
    side: GameSide.Player,
  });
  restart();
  expect(loadSoloBattle(access, id)).toEqual(final);
  const db = soloDatabase();
  expect(soloOperationDesk(access).operation?.kind).toBe('ended');
  db.prepare(
    "UPDATE solo_battles SET save=json_set(save,'$.commands[0].through',-1) WHERE match_id=?",
  ).run(id);
  expect(() => soloOperationDesk(access)).toThrow(/battle record/);
  expect(() => applySoloBattle(access, id)).toThrow(/battle record/);
  expect(
    db.prepare('SELECT count(*) FROM solo_battle_receipts').pluck().get(),
  ).toBe(0);
});

it.each(['match', 'campaign history', 'missing receipt'])(
  'refuses inconsistent settlement evidence on retry, desk and replay (%s)',
  async (mismatch) => {
    const { access, input } = stage('snapshot');
    const { session } = await launchSoloOperation(
      access,
      prepareSoloOperation(access, input),
    );
    const { id } = session;
    const ended = commitSoloAction(access, id, session.events.length, {
      kind: 'Concede',
      side: GameSide.Player,
    });
    const receipt = applySoloBattle(access, id);
    const db = soloDatabase();
    const next = soloOperationDesk(access);
    expect(next.receipts).toEqual([receipt]);
    if (mismatch === 'match') {
      // Both matches were legitimately applied. Only the row binding distinguishes their receipts.
      const followup = prepareSoloOperation(access, {
        ...input,
        commandId: 'next',
        expected: next.head,
        offerId: next.offers[0].id,
      });
      const { session: other } = await launchSoloOperation(access, followup);
      commitSoloAction(access, other.id, other.events.length, {
        kind: 'Concede',
        side: GameSide.Player,
      });
      const second = applySoloBattle(access, other.id);
      expect(soloOperationDesk(access).receipts).toEqual([receipt, second]);
      db.prepare(
        'UPDATE solo_battle_receipts SET receipt=? WHERE match_id=?',
      ).run(JSON.stringify(second), id);
    } else if (mismatch === 'missing receipt') {
      db.prepare('DELETE FROM solo_battle_receipts WHERE match_id=?').run(id);
    } else {
      db.prepare(
        "UPDATE campaigns SET payload=json_set(payload,'$.body.processedBattleIds',json('[]')) WHERE id=?",
      ).run(access.campaignId);
    }
    expect(() => applySoloBattle(access, id)).toThrow(/receipt/i);
    expect(() => soloOperationDesk(access)).toThrow(/receipt/i);
    expect(() => soloBattleView(access, ended)).toThrow(/receipt/i);
    expect(() => soloBattleView(access, id)).toThrow(/receipt/i);
    expect(
      db.prepare('SELECT count(*) FROM solo_battle_receipts').pluck().get(),
    ).toBe(mismatch === 'match' ? 2 : mismatch === 'missing receipt' ? 0 : 1);
  },
);
