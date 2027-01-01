/**
 * CampaignGrantMembershipSource contract (design D4, task 3.2).
 *
 * Pins: an active grant is membership; revoked, expired, or absent is
 * null; the session epoch is derived from the grant set so a scope
 * change or revocation cannot continue the old delivery epoch;
 * infrastructure failures are MembershipSourceUnavailableError.
 */

import {
  AuthorizedViewerError,
  AuthorizedViewerResolver,
  mintVerifiedPrincipal,
} from '@/lib/multiplayer/server/authorization/AuthorizedViewer';

import {
  CampaignGrantMembershipSource,
  MembershipSourceUnavailableError,
} from '../CampaignGrantMembershipSource';
import {
  BrokenCampaignGrantStore,
  EXPIRES_AT,
  ISSUED_AT,
  ISSUER_PUBLIC_KEY,
  PARTICIPANT_GM,
  PARTICIPANT_PLAYER,
  REVOKED_AT,
  closeCampaignDeliveryHarness,
  issueTestGrant,
  openCampaignDeliveryHarness,
} from './grantProjectionHarness';

const CAMPAIGN_ID = 'campaign-membership';

describe('CampaignGrantMembershipSource', () => {
  let harness: Awaited<ReturnType<typeof openCampaignDeliveryHarness>>;

  beforeEach(async () => {
    harness = await openCampaignDeliveryHarness();
  });

  afterEach(async () => {
    await closeCampaignDeliveryHarness(harness);
  });

  it('returns a membership row for an active grant and omits scopes', async () => {
    const grant = issueTestGrant(harness, {
      campaignId: CAMPAIGN_ID,
      participantId: PARTICIPANT_PLAYER,
      scopes: ['campaign'],
    });
    const record = await harness.membership.lookupMembership(
      PARTICIPANT_PLAYER,
      CAMPAIGN_ID,
    );
    expect(record).not.toBeNull();
    if (record === null) return;
    expect(record.principalId).toBe(PARTICIPANT_PLAYER);
    expect(record.principalKind).toBe('human');
    expect(record.campaignId).toBe(CAMPAIGN_ID);
    expect(record.campaignSessionId).toBe(CAMPAIGN_ID);
    expect(record.matchId).toBeNull();
    expect(record.participantId).toBe(grant.participantId);
    expect(record.role).toBe('player');
    expect(record.ownedForceIds).toEqual([]);
    expect(record.active).toBe(true);
    expect('scopes' in record).toBe(false);
    expect('grantId' in record).toBe(false);
  });

  it('sets gm role when the active grant includes the gm scope', async () => {
    issueTestGrant(harness, {
      campaignId: CAMPAIGN_ID,
      participantId: PARTICIPANT_GM,
      scopes: ['gm', 'campaign'],
    });
    const record = await harness.membership.lookupMembership(
      PARTICIPANT_GM,
      CAMPAIGN_ID,
    );
    expect(record?.role).toBe('gm');
  });

  it('returns null for revoked, expired, or absent grants', async () => {
    const granted = issueTestGrant(harness, {
      campaignId: CAMPAIGN_ID,
      participantId: PARTICIPANT_PLAYER,
      scopes: ['campaign'],
    });
    expect(
      await harness.membership.lookupMembership('nobody', CAMPAIGN_ID),
    ).toBeNull();

    harness.grantStore.revokeGrant(granted.grantId, REVOKED_AT);
    expect(
      await harness.membership.lookupMembership(
        PARTICIPANT_PLAYER,
        CAMPAIGN_ID,
      ),
    ).toBeNull();

    issueTestGrant(harness, {
      campaignId: CAMPAIGN_ID,
      participantId: PARTICIPANT_GM,
      scopes: ['campaign'],
    });
    harness.clock.iso = EXPIRES_AT;
    expect(
      await harness.membership.lookupMembership(PARTICIPANT_GM, CAMPAIGN_ID),
    ).toBeNull();
  });

  /** The epoch on a row that outlives the grant under test. */
  const observedEpoch = async () =>
    (await harness.membership.lookupMembership(PARTICIPANT_GM, CAMPAIGN_ID))!
      .membershipRevision;

  it('changes the session epoch on revoke and on a differently scoped grant', async () => {
    issueTestGrant(harness, {
      campaignId: CAMPAIGN_ID,
      participantId: PARTICIPANT_GM,
      scopes: ['gm'],
    });
    const first = issueTestGrant(harness, {
      campaignId: CAMPAIGN_ID,
      participantId: PARTICIPANT_PLAYER,
      scopes: ['campaign'],
    });
    const before = await observedEpoch();

    harness.grantStore.revokeGrant(first.grantId, REVOKED_AT);
    const afterRevoke = await observedEpoch();
    expect(afterRevoke).not.toBe(before);

    issueTestGrant(harness, {
      campaignId: CAMPAIGN_ID,
      participantId: PARTICIPANT_PLAYER,
      scopes: ['gm', 'campaign'],
    });
    const afterReissue = await observedEpoch();
    expect(afterReissue).not.toBe(afterRevoke);
    expect(afterReissue).not.toBe(before);
  });

  it('gives a view its own epoch only beside a different view of that player', async () => {
    const issue = (participantId: string, scopes: readonly string[]) =>
      issueTestGrant(harness, {
        campaignId: CAMPAIGN_ID,
        participantId,
        scopes,
      });
    const epochOf = async ({
      participantId,
      grantId,
    }: ReturnType<typeof issue>) =>
      (await harness.membership.lookupMembership(
        participantId,
        CAMPAIGN_ID,
        grantId,
      ))!.membershipRevision;
    issue(PARTICIPANT_GM, ['gm']);
    const one = issue(PARTICIPANT_PLAYER, ['campaign']);
    expect(await epochOf(one)).toBe(await observedEpoch());
    const equal = issue(PARTICIPANT_PLAYER, ['campaign']);
    expect(await epochOf(one)).toBe(await observedEpoch());
    expect(await epochOf(equal)).toBe(await observedEpoch());
    const wider = issue(PARTICIPANT_PLAYER, ['gm', 'campaign']);
    const session = await observedEpoch();
    expect(await epochOf(one)).toBe(await epochOf(equal));
    expect(
      new Set([session, await epochOf(one), await epochOf(wider)]).size,
    ).toBe(3);
  });

  it('changes the session epoch when the injected clock crosses expiry', async () => {
    harness.grantStore.issueGrant({
      campaignId: CAMPAIGN_ID,
      participantId: PARTICIPANT_GM,
      issuerPublicKey: ISSUER_PUBLIC_KEY,
      scopes: ['gm'],
      issuedAt: ISSUED_AT,
      expiresAt: '9999-01-01T00:00:00.000Z',
    });
    issueTestGrant(harness, {
      campaignId: CAMPAIGN_ID,
      participantId: PARTICIPANT_PLAYER,
      scopes: ['campaign'],
    });
    const before = await observedEpoch();
    harness.clock.iso = EXPIRES_AT;
    expect(await observedEpoch()).not.toBe(before);
  });

  it('lets the existing resolver mint a viewer only while the grant is active', async () => {
    const grant = issueTestGrant(harness, {
      campaignId: CAMPAIGN_ID,
      participantId: PARTICIPANT_PLAYER,
      scopes: ['campaign'],
    });
    const resolver = new AuthorizedViewerResolver(harness.membership);
    const viewer = await resolver.resolve(
      mintVerifiedPrincipal(PARTICIPANT_PLAYER),
      CAMPAIGN_ID,
    );
    expect(viewer.principalId).toBe(PARTICIPANT_PLAYER);
    expect(viewer.campaignSessionId).toBe(CAMPAIGN_ID);

    harness.grantStore.revokeGrant(grant.grantId, REVOKED_AT);
    const refusal = resolver.resolve(
      mintVerifiedPrincipal(PARTICIPANT_PLAYER),
      CAMPAIGN_ID,
    );
    await expect(refusal).rejects.toBeInstanceOf(AuthorizedViewerError);
    await expect(refusal).rejects.toMatchObject({
      code: 'no-active-membership',
    });
  });

  it('surfaces MembershipSourceUnavailableError from a broken grant store', async () => {
    const broken = new CampaignGrantMembershipSource(
      new BrokenCampaignGrantStore(),
      function () {
        return ISSUED_AT;
      },
      { keeper: async () => null },
    );
    await expect(
      broken.lookupMembership(PARTICIPANT_PLAYER, CAMPAIGN_ID),
    ).rejects.toBeInstanceOf(MembershipSourceUnavailableError);
  });

  it('does not treat a missing campaign as a thrown revocation', async () => {
    expect(
      await harness.membership.lookupMembership(PARTICIPANT_PLAYER, 'absent'),
    ).toBeNull();
  });
});
