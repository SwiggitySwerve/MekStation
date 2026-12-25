/**
 * The host's second window gets the co-op sign-in from the first. The other
 * window is the far end of a fake BroadcastChannel.
 */
import type { ICoopCampaignStoredToken } from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import type { IPlayerToken } from '@/types/multiplayer/Player';

import { createCampaign } from '@/types/campaign/Campaign';
import { createHostCoopSession } from '@/types/campaign/CoopSession';

const HOST = 'pid_abcdefghijkmnopqrstuvwx';
const OTHER = 'pid_ABCDEFGHJKLMNPQRSTUVWXY';
const MATCH = 'match-1';

const sent: unknown[] = [];
let deliver: (data: unknown) => void;
let respond: ((data: unknown) => void) | null;

class FakeChannel {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  constructor() {
    deliver = (data) => this.onmessage?.({ data });
  }
  postMessage(data: unknown): void {
    sent.push(data);
    respond?.(data);
  }
}

function signIn(
  playerId = HOST,
  expiresAt = Date.now() + 60_000,
): ICoopCampaignStoredToken {
  const wire = {
    playerId,
    issuedAt: new Date(expiresAt - 120_000).toISOString(),
    expiresAt: new Date(expiresAt).toISOString(),
    publicKey: 'key',
    signature: 'signature',
  };
  return {
    matchId: MATCH,
    playerId,
    wireToken: Buffer.from(JSON.stringify(wire)).toString('base64'),
    displayName: 'Host',
  };
}

/** The server's answer to a password: a new sign-in for `playerId`. */
function mintAnswers(wireToken: string): void {
  const token = JSON.parse(Buffer.from(wireToken, 'base64').toString()) as {
    playerId: string;
    expiresAt: string;
  };
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({
      token: wireToken,
      playerId: token.playerId,
      expiresAt: token.expiresAt,
      displayName: 'Host',
    }),
  });
}

function openWindow() {
  let handover!: typeof import('../hostSessionHandover');
  let tokens!: typeof import('@/lib/campaign/coop/coopCampaignAuthTokenStore');
  let bindings!: typeof import('../localSeatCredentialStore');
  jest.isolateModules(() => {
    handover = require('../hostSessionHandover');
    tokens = require('@/lib/campaign/coop/coopCampaignAuthTokenStore');
    bindings = require('../localSeatCredentialStore');
  });
  return { ...handover, ...tokens, ...bindings };
}

describe('host session handover', () => {
  beforeEach(() => {
    sent.length = 0;
    respond = null;
    window.localStorage.clear();
    window.sessionStorage.clear();
    Object.assign(globalThis, { BroadcastChannel: FakeChannel });
  });

  afterEach(() => {
    delete (globalThis as { BroadcastChannel?: unknown }).BroadcastChannel;
  });

  it('stores the sign-in another window answers with', async () => {
    const second = openWindow();
    second.rememberHostedCoopMatch(MATCH, HOST);
    respond = (data) => {
      expect(data).toEqual({ ask: MATCH });
      deliver({ answer: signIn() });
    };
    expect(second.lacksHostSession(MATCH)).toBe(true);

    await second.requestHostSession(MATCH);

    expect(second.readCoopCampaignToken(MATCH)?.playerId).toBe(HOST);
    expect(second.readRememberedCoopCredential(MATCH).choice).toBe('primary');
    expect(second.lacksHostSession(MATCH)).toBe(false);
    // The sign-in never reaches disk.
    expect(JSON.stringify({ ...window.localStorage })).not.toContain(
      signIn().wireToken.slice(0, 20),
    );
  });

  it('goes on without a sign-in when no window answers, and asks once', async () => {
    const second = openWindow();
    second.rememberHostedCoopMatch(MATCH, HOST);
    await second.requestHostSession(MATCH);
    await second.requestHostSession(MATCH);
    expect(second.readCoopCampaignToken(MATCH)).toBeNull();
    expect(sent).toEqual([{ ask: MATCH }]);
  });

  it.each([
    ['another player', () => signIn(OTHER)],
    ['an expired sign-in', () => signIn(HOST, Date.now() - 1000)],
  ])('does not take %s', async (_name, answer) => {
    const second = openWindow();
    second.rememberHostedCoopMatch(MATCH, HOST);
    respond = () => deliver({ answer: answer() });
    await second.requestHostSession(MATCH);
    expect(second.readCoopCampaignToken(MATCH)).toBeNull();
  });

  it('ignores an answer it did not ask for', () => {
    const bystander = openWindow();
    bystander.rememberHostedCoopMatch(MATCH, HOST);
    bystander.answerHostSessionRequests();
    deliver({ answer: signIn() });
    expect(bystander.readCoopCampaignToken(MATCH)).toBeNull();
  });

  it('answers only with the sign-in of the remembered host', () => {
    const first = openWindow();
    first.answerHostSessionRequests();
    first.rememberHostedCoopMatch(MATCH, HOST);
    deliver({ ask: MATCH });
    first.storeCoopCampaignToken(signIn(OTHER));
    deliver({ ask: MATCH });
    first.storeCoopCampaignToken(signIn(HOST, Date.now() - 1000));
    deliver({ ask: MATCH });
    expect(sent).toEqual([]);

    first.storeCoopCampaignToken(signIn());
    deliver({ ask: 'another-match' });
    expect(sent).toEqual([]);
    deliver({ ask: MATCH });
    expect(sent).toEqual([{ answer: first.readCoopCampaignToken(MATCH) }]);
  });

  describe('a renewed host sign-in', () => {
    const older = () => signIn(HOST, Date.now() + 60_000);
    const newer = () => signIn(HOST, Date.now() + 600_000);

    /** A window of the remembered host that holds `held`. */
    function hostWindow(held = older()) {
      const open = openWindow();
      open.rememberHostedCoopMatch(MATCH, HOST);
      open.storeCoopCampaignToken(held);
      open.rememberCoopCredential(MATCH, 'primary', held.playerId);
      open.answerHostSessionRequests();
      return open;
    }

    function renew(
      open: ReturnType<typeof openWindow>,
      stored: ICoopCampaignStoredToken,
    ): void {
      open.replaceCoopCredential(open.readRememberedCoopCredential(MATCH), {
        wireToken: stored.wireToken,
        token: JSON.parse(
          Buffer.from(stored.wireToken, 'base64').toString(),
        ) as IPlayerToken,
        displayName: stored.displayName,
      });
    }

    it('is sent to the other windows by the window that renewed it', () => {
      const first = hostWindow();
      const renewed = newer();
      renew(first, renewed);
      expect(sent).toEqual([{ renewed }]);
    });

    it('is sent after the host signs in again', async () => {
      let actions!: typeof import('@/stores/campaign/coopSessionActions');
      let campaigns!: typeof import('@/stores/campaign/useCampaignStore');
      let tokens!: typeof import('@/lib/campaign/coop/coopCampaignAuthTokenStore');
      jest.isolateModules(() => {
        actions = require('@/stores/campaign/coopSessionActions');
        campaigns = require('@/stores/campaign/useCampaignStore');
        tokens = require('@/lib/campaign/coop/coopCampaignAuthTokenStore');
      });
      tokens.rememberHostedCoopMatch(MATCH, HOST);
      campaigns.useCampaignStore().setState({
        campaign: {
          ...createCampaign('Co-op', 'mercenary'),
          coopSession: createHostCoopSession('ABC234', MATCH),
        },
      });
      const renewed = newer();
      mintAnswers(renewed.wireToken);

      await actions.signInAsHost('password');

      expect(sent).toEqual([{ renewed }]);
    });

    it('is not sent for a guest seat', () => {
      const guest = hostWindow(signIn(OTHER));
      renew(guest, signIn(OTHER, Date.now() + 600_000));
      expect(sent).toEqual([]);
    });

    it('replaces the older one of a window that holds it, and goes no further', () => {
      const second = hostWindow();
      const renewed = newer();
      deliver({ renewed });
      expect(second.readCoopCampaignToken(MATCH)).toEqual(renewed);
      expect(second.readCoopCredentialStatus(MATCH).choice).toBe('primary');
      expect(sent).toEqual([]);
      expect(JSON.stringify({ ...window.localStorage })).not.toContain(
        renewed.wireToken,
      );
    });

    it("is taken by the remembered host's window that holds none", () => {
      const second = openWindow();
      second.rememberHostedCoopMatch(MATCH, HOST);
      second.answerHostSessionRequests();
      const renewed = newer();
      deliver({ renewed });
      expect(second.readCoopCampaignToken(MATCH)).toEqual(renewed);
      expect(second.readRememberedCoopCredential(MATCH).choice).toBe('primary');
    });

    it.each([
      ['for another player', () => signIn(OTHER, Date.now() + 600_000)],
      ['when expired', () => signIn(HOST, Date.now() - 1000)],
      ['when it expires no later', () => signIn(HOST, Date.now() + 30_000)],
    ])('is not taken %s', (_name, renewed) => {
      const held = older();
      const second = hostWindow(held);
      deliver({ renewed: renewed() });
      expect(second.readCoopCampaignToken(MATCH)).toEqual(held);
    });

    it('is not taken by a window that does not host the match', () => {
      const bystander = openWindow();
      bystander.answerHostSessionRequests();
      deliver({ renewed: newer() });
      expect(bystander.readCoopCampaignToken(MATCH)).toBeNull();
    });

    it('does not replace the sign-in of a guest seat', () => {
      const held = signIn(OTHER);
      const guest = hostWindow(held);
      deliver({ renewed: newer() });
      expect(guest.readCoopCampaignToken(MATCH)).toEqual(held);
    });
  });
});
