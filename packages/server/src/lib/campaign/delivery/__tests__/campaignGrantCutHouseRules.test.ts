/**
 * Committed battle rules at a scoped snapshot cut below the projected head.
 *
 * A scoped snapshot "as of" delivery sequence N encodes the items through N
 * and the public rules committed before the grant's next delivered fact
 * (N + 1). It must not carry a rule commit that lands after that fact, and the
 * empty-ledger cut (0) carries no rules committed after it. At the head the
 * cut is the whole page, so the late-join snapshot still names the current
 * rules. Snapshot-plus-tail keeps agreeing with the full replay at every cut.
 * @spec openspec/specs/coop-campaign-sync/spec.md
 * @spec openspec/specs/campaign-authority/spec.md
 */

import type {
  ICampaignAuthoritativeState,
  ICampaignEvent,
} from '@/types/campaign/CampaignSync';
import type { CampaignHouseRules } from '@/types/gameplay/HouseRules';

import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';

import { buildScopedCampaignSnapshot } from '../buildScopedCampaignSnapshot';
import { verifyScopedSnapshotEquivalenceAtEveryCut } from '../verifyScopedSnapshotEquivalence';
import {
  appendCampaignEvent,
  closeCampaignDeliveryHarness,
  EVENT_TS,
  fundsEvent,
  issueTestGrant,
  mintGrantPrincipal,
  openCampaignDeliveryHarness,
  PARTICIPANT_PLAYER,
} from './grantProjectionHarness';

const CAMPAIGN_ID = 'campaign-grant-cut-rules';
const GM_ID = 'gm-player';
const SECRET_PILOT = 'pilot-gm-cut-secret';

function rules(revision: number): CampaignHouseRules {
  return {
    baseId: 'mekstation',
    baseVersion: 1,
    revision,
    overrides: { rangedPenaltyPerWound: 0 },
  };
}

function snapshot(
  sequence: number,
  state: ICampaignAuthoritativeState,
): ICampaignEvent {
  return {
    type: 'CampaignSnapshotPublished',
    sequence,
    campaignId: CAMPAIGN_ID,
    ts: EVENT_TS,
    authorPlayerId: GM_ID,
    scope: 'campaign',
    payload: { state, revision: sequence },
  };
}

function ruledState(
  houseRules: CampaignHouseRules,
  secret = false,
): ICampaignAuthoritativeState {
  return {
    ...createEmptyCampaignState(CAMPAIGN_ID),
    balance: 1_000,
    pilots: secret
      ? { [SECRET_PILOT]: { pilotId: SECRET_PILOT, name: 'Ghost' } }
      : {},
    houseRules,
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

describe('committed battle rules at a scoped snapshot cut', () => {
  let harness: Awaited<ReturnType<typeof openCampaignDeliveryHarness>>;

  beforeEach(async () => {
    harness = await openCampaignDeliveryHarness();
  });

  afterEach(async () => {
    await closeCampaignDeliveryHarness(harness);
  });

  /**
   * Items for the player grant: 1 genesis (rules 1), 2 admitted save
   * (rules 2), then a GM-only hire and a withheld save (rules 3), then
   * 3 a shared funds change.
   */
  async function seed(): Promise<string> {
    await appendCampaignEvent(harness, snapshot(0, ruledState(rules(1))));
    await appendCampaignEvent(harness, snapshot(1, ruledState(rules(2))));
    await appendCampaignEvent(harness, gmHire(2));
    await appendCampaignEvent(harness, snapshot(3, ruledState(rules(3), true)));
    await appendCampaignEvent(
      harness,
      fundsEvent(CAMPAIGN_ID, 4, 'campaign', 'shared-after-save'),
    );
    return issueTestGrant(harness, {
      campaignId: CAMPAIGN_ID,
      participantId: PARTICIPANT_PLAYER,
      scopes: ['campaign'],
    }).grantId;
  }

  async function stateAt(
    grantId: string,
    asOfDeliverySequence?: number,
  ): Promise<ICampaignAuthoritativeState> {
    const built = await buildScopedCampaignSnapshot(harness.deps, {
      principal: mintGrantPrincipal(PARTICIPANT_PLAYER),
      grantId,
      nowIso: EVENT_TS,
      ...(asOfDeliverySequence === undefined ? {} : { asOfDeliverySequence }),
    });
    if (built.kind !== 'snapshot')
      throw new Error(`no snapshot: ${built.kind}`);
    expect(JSON.stringify(built.snapshot)).not.toContain(SECRET_PILOT);
    return built.snapshot.state;
  }

  it('the empty-ledger cut carries no rules committed after it', async () => {
    const grantId = await seed();
    expect('houseRules' in (await stateAt(grantId, 0))).toBe(false);
  });

  it('a cut keeps the rules of its own prefix, not a later save', async () => {
    const grantId = await seed();
    expect((await stateAt(grantId, 1)).houseRules).toEqual(rules(1));
  });

  it('a cut includes a withheld save committed before the next delivered fact', async () => {
    const grantId = await seed();
    expect((await stateAt(grantId, 2)).houseRules).toEqual(rules(3));
  });

  it('the head cut, explicit or implied, carries the current rules', async () => {
    const grantId = await seed();
    expect((await stateAt(grantId, 3)).houseRules).toEqual(rules(3));
    expect((await stateAt(grantId)).houseRules).toEqual(rules(3));
  });

  it('snapshot-plus-tail still equals the full replay at every cut', async () => {
    const grantId = await seed();
    const proofs = await verifyScopedSnapshotEquivalenceAtEveryCut(
      harness.deps,
      {
        principal: mintGrantPrincipal(PARTICIPANT_PLAYER),
        grantId,
        nowIso: EVENT_TS,
      },
    );
    expect(proofs.map((proof) => proof.asOfDeliverySequence)).toEqual([
      0, 1, 2, 3,
    ]);
    for (const proof of proofs) {
      expect(proof.fullReplay.houseRules).toEqual(rules(3));
      expect(proof.snapshotPlusTail).toEqual(proof.fullReplay);
    }
  });
});
