/**
 * Committed battle rules on the grant arm (Phase 5.1 player visibility).
 *
 * A shared SetHouseRules commit is a whole-state `campaign` snapshot. After
 * a GM-only fact the baseline law withholds that snapshot from a restricted
 * grant, so its items never carry the new rules. The legacy arm already puts
 * the validated rules on the restricted viewer's fold
 * (`withCampaignPublicHouseRules`); these rows pin that the grant arm hands
 * the same member the same view and digest, on first join, through the
 * scoped snapshot frame, and on reconnect, without the save's other material
 * or a synthetic item at the withheld cut.
 * @spec openspec/specs/coop-campaign-sync/spec.md
 * @spec openspec/specs/campaign-authority/spec.md
 */

import type { IProjectCampaignStreamPage } from '@/lib/campaign/delivery/campaignDeliveryTypes';
import type {
  ICampaignAuthoritativeState,
  ICampaignEvent,
} from '@/types/campaign/CampaignSync';
import type { CampaignHouseRules } from '@/types/gameplay/HouseRules';
import type { IErrorCode, IServerMessage } from '@/types/multiplayer/Protocol';

import { foldCampaignGrantDeliveryItems } from '@/lib/campaign/delivery/foldCampaignGrantDelivery';
import { getCampaignEvents } from '@/lib/campaign/sync/campaignEventLog';
import {
  campaignViewerFactsDigest,
  campaignViewerProjectionDigest,
  campaignViewerStateDigest,
  projectCampaignForViewer,
} from '@/lib/campaign/sync/campaignViewerProjection';
import { JournalCampaignEventStore } from '@/lib/campaign/sync/JournalCampaignEventStore';
import { CampaignMatchHost } from '@/lib/multiplayer/server/CampaignMatchHost';
import { CampaignSyncSession } from '@/lib/multiplayer/server/CampaignSyncSession';
import { campaignScopeAdmits } from '@/lib/multiplayer/server/campaignWireScopeBoundary';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';

import { createGmGrantScopes } from '../../grants/campaignGrantGuards';
import { buildScopedCampaignSnapshot } from '../buildScopedCampaignSnapshot';
import { startCampaignGrantChannelSession } from '../campaignGrantChannelSession';
import { projectCampaignStreamForGrant } from '../projectCampaignStreamForGrant';
import { verifyScopedSnapshotEquivalenceAtEveryCut } from '../verifyScopedSnapshotEquivalence';
import {
  appendCampaignEvent,
  closeCampaignDeliveryHarness,
  EVENT_TS,
  fundsEvent,
  issueTestGrant,
  mintGrantPrincipal,
  openCampaignDeliveryHarness,
  PARTICIPANT_GM,
  PARTICIPANT_PLAYER,
} from './grantProjectionHarness';

const CAMPAIGN_ID = 'campaign-grant-public-rules';
const GM_ID = 'gm-player';
const OPENING_PILOT = 'pilot-opening';
const SECRET_PILOT = 'pilot-gm-secret';
const SECRET_BALANCE = 987_654;

const RULES_ONE: CampaignHouseRules = {
  baseId: 'mekstation',
  baseVersion: 1,
  revision: 1,
  overrides: { rangedPenaltyPerWound: 0 },
};
const RULES_TWO: CampaignHouseRules = {
  baseId: 'mekstation',
  baseVersion: 1,
  revision: 2,
  overrides: { hullDownCover: 'stack' },
};

const playerAdmits = (scope: ICampaignEvent['scope']): boolean =>
  campaignScopeAdmits(scope, {
    participantId: PARTICIPANT_PLAYER,
    isGm: false,
  });

function openingState(): ICampaignAuthoritativeState {
  return {
    ...createEmptyCampaignState(CAMPAIGN_ID),
    balance: 500_000,
    pilots: { [OPENING_PILOT]: { pilotId: OPENING_PILOT, name: 'Founder' } },
    houseRules: RULES_ONE,
  };
}

/** The whole state a GM save carries after the GM-only hire. */
function savedState(
  houseRules: unknown = RULES_TWO,
): ICampaignAuthoritativeState {
  const { houseRules: _opening, ...rest } = openingState();
  return {
    ...rest,
    balance: SECRET_BALANCE,
    pilots: {
      ...rest.pilots,
      [SECRET_PILOT]: { pilotId: SECRET_PILOT, name: 'Ghost' },
    },
    ...(houseRules === undefined
      ? {}
      : { houseRules: houseRules as CampaignHouseRules }),
  };
}

function snapshot(
  sequence: number,
  state: ICampaignAuthoritativeState,
  scope: ICampaignEvent['scope'] = 'campaign',
): ICampaignEvent {
  return {
    type: 'CampaignSnapshotPublished',
    sequence,
    campaignId: CAMPAIGN_ID,
    ts: EVENT_TS,
    authorPlayerId: GM_ID,
    scope,
    payload: { state, revision: sequence },
  };
}

function gmHire(sequence: number): ICampaignEvent {
  return {
    type: 'PilotHired',
    sequence,
    campaignId: CAMPAIGN_ID,
    ts: EVENT_TS,
    authorPlayerId: GM_ID,
    scope: 'gm',
    payload: { pilot: { pilotId: SECRET_PILOT, name: 'Ghost' }, cost: 1 },
  };
}

describe('committed battle rules on the grant arm', () => {
  let harness: Awaited<ReturnType<typeof openCampaignDeliveryHarness>>;

  beforeEach(async () => {
    harness = await openCampaignDeliveryHarness();
  });

  afterEach(async () => {
    await closeCampaignDeliveryHarness(harness);
  });

  /** Genesis with rules one, a GM-only hire, then the save with rules two. */
  async function genesisThenHiddenSave(): Promise<void> {
    await appendCampaignEvent(harness, snapshot(0, openingState()));
    await appendCampaignEvent(harness, gmHire(1));
    await appendCampaignEvent(harness, snapshot(2, savedState()));
    await appendCampaignEvent(
      harness,
      fundsEvent(CAMPAIGN_ID, 3, 'campaign', 'shared-after-save'),
    );
  }

  function playerGrant() {
    return issueTestGrant(harness, {
      campaignId: CAMPAIGN_ID,
      participantId: PARTICIPANT_PLAYER,
      scopes: ['campaign'],
    });
  }

  async function page(
    grantId: string,
    participantId = PARTICIPANT_PLAYER,
    more: Partial<Parameters<typeof projectCampaignStreamForGrant>[1]> = {},
  ): Promise<IProjectCampaignStreamPage> {
    const result = await projectCampaignStreamForGrant(harness.deps, {
      principal: mintGrantPrincipal(participantId),
      grantId,
      cursor: null,
      ...more,
    });
    if (result.kind !== 'page') throw new Error(`no page: ${result.kind}`);
    return result;
  }

  async function snapshotState(
    grantId: string,
    participantId = PARTICIPANT_PLAYER,
  ): Promise<ICampaignAuthoritativeState> {
    const built = await buildScopedCampaignSnapshot(harness.deps, {
      principal: mintGrantPrincipal(participantId),
      grantId,
      nowIso: EVENT_TS,
    });
    if (built.kind !== 'snapshot')
      throw new Error(`no snapshot: ${built.kind}`);
    expect(JSON.stringify(built)).not.toContain(SECRET_PILOT);
    return built.snapshot.state;
  }

  async function legacyView(admits = playerAdmits) {
    const events = await getCampaignEvents(
      new JournalCampaignEventStore(harness.journal),
      CAMPAIGN_ID,
    );
    return projectCampaignForViewer(CAMPAIGN_ID, events, admits);
  }

  /** The legacy session's join baseline for `participantId`, over this journal. */
  async function legacyJoinBaseline(
    participantId: string,
  ): Promise<ICampaignAuthoritativeState> {
    const host = new CampaignMatchHost({
      campaignId: CAMPAIGN_ID,
      hostPlayerId: GM_ID,
      eventStore: new JournalCampaignEventStore(harness.journal),
      initialState: createEmptyCampaignState(CAMPAIGN_ID),
    });
    const session = new CampaignSyncSession(host);
    const roomCode = await session.open();
    const seen: ICampaignEvent[] = [];
    const join = await session.joinGuest(
      roomCode,
      (event) => seen.push(event),
      participantId,
    );
    if (!join.ok) throw new Error('legacy arm refused the join');
    join.disconnect();
    const baseline = seen.find(
      (event): event is ICampaignEvent<'CampaignSnapshotPublished'> =>
        event.type === 'CampaignSnapshotPublished' && event.sequence === -1,
    );
    if (baseline === undefined) throw new Error('legacy arm sent no baseline');
    return baseline.payload.state;
  }

  it('the page carries the rules of the withheld save, and none of its state', async () => {
    await genesisThenHiddenSave();
    const grant = playerGrant();
    const projected = await page(grant.grantId);

    expect(projected.houseRules).toEqual(RULES_TWO);
    // The save is not an item and nothing stands in for it.
    expect(projected.items.map((item) => item.event.type)).toEqual([
      'CampaignSnapshotPublished',
      'FundsChanged',
    ]);
    const wire = JSON.stringify(projected.items);
    expect(wire).not.toContain(SECRET_PILOT);
    expect(wire).not.toContain(String(SECRET_BALANCE));
  });

  it('the member gets the legacy view and digest from the scoped snapshot', async () => {
    await genesisThenHiddenSave();
    const grant = playerGrant();
    const projected = await page(grant.grantId);
    const state = await snapshotState(grant.grantId);
    const legacy = await legacyView();

    expect(state.houseRules).toEqual(RULES_TWO);
    expect(state.pilots[SECRET_PILOT]).toBeUndefined();
    const factsDigest = campaignViewerFactsDigest(
      projected.items.map((item) => item.event as ICampaignEvent),
    );
    const stateDigest = campaignViewerStateDigest(state);
    expect(factsDigest).toBe(legacy.factsDigest);
    expect(stateDigest).toBe(legacy.stateDigest);
    expect(campaignViewerProjectionDigest(factsDigest, stateDigest)).toBe(
      legacy.digest,
    );
    // The legacy session's own join baseline agrees too.
    expect(
      campaignViewerStateDigest(await legacyJoinBaseline(PARTICIPANT_PLAYER)),
    ).toBe(stateDigest);
  });

  it('a reconnect from a kept position keeps the committed rules', async () => {
    await appendCampaignEvent(harness, snapshot(0, openingState()));
    await appendCampaignEvent(harness, gmHire(1));
    const grant = playerGrant();
    const first = await page(grant.grantId);
    expect(first.houseRules).toEqual(RULES_ONE);
    const cursor = {
      deliveryEpochId: first.deliveryEpochId,
      afterSequence: first.items.at(-1)?.deliverySequence ?? 0,
    };

    await appendCampaignEvent(harness, snapshot(2, savedState()));
    await appendCampaignEvent(
      harness,
      fundsEvent(CAMPAIGN_ID, 3, 'campaign', 'shared-after-save'),
    );
    const second = await page(grant.grantId, PARTICIPANT_PLAYER, {
      cursor,
      from: first.position,
    });
    expect(second.houseRules).toEqual(RULES_TWO);
    expect(second.items.map((item) => item.deliverySequence)).toEqual([2]);

    // Nothing new: the kept position alone still names the committed rules.
    const quiet = await page(grant.grantId, PARTICIPANT_PLAYER, {
      cursor: { ...cursor, afterSequence: 2 },
      from: second.position,
    });
    expect(quiet.items).toEqual([]);
    expect(quiet.houseRules).toEqual(RULES_TWO);

    // A full rejoin agrees with the legacy rejoin baseline.
    expect(campaignViewerStateDigest(await snapshotState(grant.grantId))).toBe(
      campaignViewerStateDigest(await legacyJoinBaseline(PARTICIPANT_PLAYER)),
    );
  });

  it('a later save without committed rules clears them past a kept position', async () => {
    await genesisThenHiddenSave();
    const grant = playerGrant();
    const first = await page(grant.grantId);
    expect(first.houseRules).toEqual(RULES_TWO);

    const { revision: _uncommitted, ...draft } = RULES_TWO;
    await appendCampaignEvent(harness, snapshot(4, savedState(draft)));
    const next = await page(grant.grantId, PARTICIPANT_PLAYER, {
      from: first.position,
    });
    expect('houseRules' in next).toBe(false);
    const state = await snapshotState(grant.grantId);
    expect('houseRules' in state).toBe(false);
    expect(campaignViewerStateDigest(state)).toBe(
      (await legacyView()).stateDigest,
    );
  });

  it('the scoped snapshot join frame carries the rules, first join and rejoin', async () => {
    await genesisThenHiddenSave();
    const grant = playerGrant();
    const legacy = await legacyView();

    for (let join = 0; join < 2; join += 1) {
      const sent: IServerMessage[] = [];
      const cleanup = new Set<() => void>();
      await startCampaignGrantChannelSession(
        {
          socketSend: (message) => sent.push(message),
          closeTyped: (code: IErrorCode, reason: string) => {
            throw new Error(`channel closed: ${code} ${reason}`);
          },
          matchId: 'match-grant-public-rules',
          campaignId: CAMPAIGN_ID,
          grantId: grant.grantId,
          principal: mintGrantPrincipal(PARTICIPANT_PLAYER),
          projectDeps: harness.deps,
          liveSource: { subscribe: () => () => undefined },
          cleanupFns: cleanup,
          nowIso: () => EVENT_TS,
          nullCursorBackfill: 'snapshot-plus-tail',
        },
        null,
      );
      cleanup.forEach((stop) => stop());
      const frame = sent.find(
        (
          message,
        ): message is Extract<
          IServerMessage,
          { kind: 'CampaignGrantSnapshot' }
        > => message.kind === 'CampaignGrantSnapshot',
      );
      if (frame === undefined) throw new Error('no snapshot frame');
      const state = (
        frame.event.payload as { readonly state: ICampaignAuthoritativeState }
      ).state;
      expect(state.houseRules).toEqual(RULES_TWO);
      expect(campaignViewerStateDigest(state)).toBe(legacy.stateDigest);
      expect(JSON.stringify(sent)).not.toContain(SECRET_PILOT);
    }
  });

  it('snapshot-plus-tail and the full replay agree on the view at every cut', async () => {
    await genesisThenHiddenSave();
    const grant = playerGrant();
    const proofs = await verifyScopedSnapshotEquivalenceAtEveryCut(
      harness.deps,
      {
        principal: mintGrantPrincipal(PARTICIPANT_PLAYER),
        grantId: grant.grantId,
        nowIso: EVENT_TS,
      },
    );
    expect(proofs).toHaveLength(3);
    for (const proof of proofs) {
      expect(proof.fullReplay.houseRules).toEqual(RULES_TWO);
      expect(proof.snapshotPlusTail.houseRules).toEqual(RULES_TWO);
    }
  });

  it('a gm-scoped snapshot never supplies a restricted grant its rules', async () => {
    await appendCampaignEvent(harness, snapshot(0, openingState()));
    await appendCampaignEvent(harness, gmHire(1));
    await appendCampaignEvent(harness, snapshot(2, savedState(), 'gm'));
    const grant = playerGrant();
    expect((await page(grant.grantId)).houseRules).toEqual(RULES_ONE);
    expect((await snapshotState(grant.grantId)).houseRules).toEqual(RULES_ONE);
  });

  it('the GM grant keeps its own fold, rules included', async () => {
    await genesisThenHiddenSave();
    const grant = issueTestGrant(harness, {
      campaignId: CAMPAIGN_ID,
      participantId: PARTICIPANT_GM,
      scopes: createGmGrantScopes(),
    });
    const projected = await page(grant.grantId, PARTICIPANT_GM);
    const state = await buildScopedCampaignSnapshot(harness.deps, {
      principal: mintGrantPrincipal(PARTICIPANT_GM),
      grantId: grant.grantId,
      nowIso: EVENT_TS,
    });
    if (state.kind !== 'snapshot') throw new Error('no snapshot');
    expect(state.snapshot.state).toEqual(
      foldCampaignGrantDeliveryItems(CAMPAIGN_ID, projected.items),
    );
    expect(state.snapshot.state.houseRules).toEqual(RULES_TWO);
    expect(campaignViewerStateDigest(state.snapshot.state)).toBe(
      (await legacyView(() => true)).stateDigest,
    );
  });

  it('the GM grant keeps the exact fold of a save its own view admits', async () => {
    // The authority folds the latest save itself, uncommitted value and
    // all, exactly as the legacy arm's GM view does.
    await genesisThenHiddenSave();
    const { revision: _uncommitted, ...draft } = RULES_TWO;
    await appendCampaignEvent(harness, snapshot(4, savedState(draft)));
    const grant = issueTestGrant(harness, {
      campaignId: CAMPAIGN_ID,
      participantId: PARTICIPANT_GM,
      scopes: createGmGrantScopes(),
    });
    const built = await buildScopedCampaignSnapshot(harness.deps, {
      principal: mintGrantPrincipal(PARTICIPANT_GM),
      grantId: grant.grantId,
      nowIso: EVENT_TS,
    });
    if (built.kind !== 'snapshot') throw new Error('no snapshot');
    expect(built.snapshot.state.houseRules).toEqual(draft);
    expect(campaignViewerStateDigest(built.snapshot.state)).toBe(
      (await legacyView(() => true)).stateDigest,
    );
  });

  it('a rule-free stream keeps its page and snapshot exactly as before', async () => {
    await appendCampaignEvent(
      harness,
      snapshot(0, { ...createEmptyCampaignState(CAMPAIGN_ID), balance: 1 }),
    );
    await appendCampaignEvent(harness, gmHire(1));
    await appendCampaignEvent(
      harness,
      snapshot(2, { ...createEmptyCampaignState(CAMPAIGN_ID), balance: 2 }),
    );
    const grant = playerGrant();
    const projected = await page(grant.grantId);
    expect(Object.keys(projected).sort()).toEqual([
      'baseline',
      'deliveryEpochId',
      'effectiveGeneration',
      'items',
      'kind',
      'position',
    ]);
    const state = await snapshotState(grant.grantId);
    expect(state).toEqual(
      foldCampaignGrantDeliveryItems(CAMPAIGN_ID, projected.items),
    );
    expect('houseRules' in state).toBe(false);
  });
});
