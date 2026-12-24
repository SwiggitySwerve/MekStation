/**
 * The host's second window gets the co-op sign-in from the first. The other
 * window is the far end of a fake BroadcastChannel.
 */
import type { ICoopCampaignStoredToken } from '@/lib/campaign/coop/coopCampaignAuthTokenStore';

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
});
