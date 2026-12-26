/**
 * Who may come through the home door: the code the host reads out, the wrong
 * tries allowed, and the guests with their sessions. The code and passes
 * end with the listener. The book keeps the newest session digest for each
 * player of each game. A return never rotates it or extends its lifetime.
 *
 * A guest is an identity with its own key pair, made here. It is never this
 * computer's owner.
 */

import {
  createHash,
  createPrivateKey,
  generateKeyPairSync,
  randomBytes,
  randomInt,
  sign,
  timingSafeEqual,
  type KeyObject,
} from 'node:crypto';

import type {
  IHomeGuestBook,
  IKeptGuest,
} from '@/lib/multiplayer/server/IMatchStore';

import { canonicalTokenPayload } from '@/lib/multiplayer/server/auth';
import { getDefaultPlayerStore } from '@/lib/multiplayer/server/InMemoryPlayerStore';
import { derivePlayerId } from '@/lib/multiplayer/server/playerIdFromPublicKey';
import {
  encodeTokenForWire,
  type IPlayerToken,
  type IPlayerTokenScope,
} from '@/types/multiplayer/Player';

import { SESSION_AGE_MS } from './homeDoorCookies';

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 8;
const TRIES_PER_ADDRESS = 5;
const TRIES_IN_ALL = 20;
const MAX_SESSIONS = 8;
const TOKEN_TTL_MS = 6 * 60 * 60 * 1000;
/** How long a pass opens the door; it is used at once by the page that asked. */
const PASS_TTL_MS = 60 * 1000;

export interface IDoorGuest {
  readonly playerId: string;
  readonly displayName: string;
  readonly publicKey: string;
  readonly privateKey: KeyObject;
  readonly homeSession: string;
}

export type CodeVerdict = 'right' | 'wrong' | 'blocked' | 'close-door';

const digest = (value: string): Buffer =>
  createHash('sha256').update(value).digest();

export interface IDoorGuests {
  readonly code: string;
  /** Judge a typed code; spaces, hyphens and lower case are forgiven. */
  tryCode(typed: string, address: string): CodeVerdict;
  /**
   * Let a guest in under a new session secret, or null when the door is full.
   * Call only after the code was right. A kept session of this game brings
   * back its player; any other guest is new.
   */
  admit(
    displayName: string,
    returningSession?: string,
  ): Promise<{ session: string; guest: IDoorGuest } | null>;
  /** The host has approved this device, and explicitly picked any returning player. */
  grant(
    displayName: string,
    deviceId: string,
    playerId?: string,
  ): Promise<{ session: string; guest: IDoorGuest } | null>;
  revoke(playerId: string): void;
  sessionCheck(session: string, playerId: string): () => boolean;
  guestOf(session: string | undefined): IDoorGuest | undefined;
  /** The player a kept session of this game would bring back, if any. */
  returning(session: string | undefined): string | undefined;
  /** A secret that opens this session once, in the guest's own browser. */
  pass(session: string): string;
  /** The session of a pass that is fresh and was not used before. */
  redeem(pass: string): string | undefined;
  all(): readonly Pick<IDoorGuest, 'displayName' | 'playerId'>[];
  /** The wire token of this guest, bound to `scope` when one is given. */
  token(
    guest: IDoorGuest,
    scope: IPlayerTokenScope | undefined,
  ): { token: string; expiresAt: string };
}

export interface IDoorGuestsOptions {
  /** The game the door is open for. */
  readonly matchId: string;
  readonly book: IHomeGuestBook;
  readonly disconnect?: (playerId: string) => void;
}

/** The keys and player id of a guest who has not been here before. */
function newIdentity() {
  const keys = generateKeyPairSync('ed25519');
  // The raw public key is the end of its DER form.
  const raw = keys.publicKey
    .export({ type: 'spki', format: 'der' })
    .subarray(-32);
  return {
    playerId: derivePlayerId(new Uint8Array(raw)),
    publicKey: raw.toString('base64'),
    privateKey: keys.privateKey
      .export({ type: 'pkcs8', format: 'pem' })
      .toString(),
  };
}

export function createDoorGuests({
  matchId,
  book,
  disconnect,
}: IDoorGuestsOptions): IDoorGuests {
  const code = Array.from(
    { length: CODE_LENGTH },
    () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)],
  ).join('');
  const codeDigest = digest(code);
  const wrongByAddress = new Map<string, number>();
  let wrongInAll = 0;
  const sessions = new Map<string, { guest: IDoorGuest; until: number }>();
  /** One pass for each session: a newer one replaces it. */
  const passes = new Map<string, { digest: Buffer; until: number }>();
  function drop(session: string) {
    sessions.delete(session);
    passes.delete(session);
  }

  function expire() {
    const now = Date.now();
    for (const [session, { until }] of sessions)
      if (now >= until) drop(session);
  }

  function keptGuest(session: string | undefined) {
    if (!session || !/^[\w-]{43}$/.test(session)) return undefined;
    const kept = book.find(matchId, digest(session).toString('hex'));
    if (!kept) return undefined;
    const until = Date.parse(kept.lastJoinedAt) + SESSION_AGE_MS;
    return Date.now() < until ? { ...kept, until } : undefined;
  }

  function remember(
    session: string,
    identity: Omit<IKeptGuest, 'sessionDigest'>,
    until: number,
  ) {
    const { playerId, displayName, publicKey, privateKey } = identity;
    const guest = {
      playerId,
      displayName,
      publicKey,
      privateKey: createPrivateKey(privateKey),
      homeSession: digest('mekstation.home-token.v1:' + session).toString(
        'base64url',
      ),
    };
    sessions.set(session, { guest, until });
    return guest;
  }

  function revoke(playerId: string) {
    for (const [session, inside] of sessions)
      if (inside.guest.playerId === playerId) drop(session);
    disconnect?.(playerId);
  }

  async function issue(
    displayName: string,
    kept?: IKeptGuest,
    deviceId?: string,
  ) {
    expire();
    // Somebody already inside takes the place of their earlier session.
    const earlier = Array.from(sessions).find(
      ([, inside]) => inside.guest.playerId === kept?.playerId,
    )?.[0];
    if (earlier === undefined && sessions.size >= MAX_SESSIONS) return null;
    const { playerId, publicKey, privateKey } = kept ?? newIdentity();
    const session = randomBytes(32).toString('base64url');
    const identity = { playerId, displayName, publicKey, privateKey };
    const joined = book.keep(
      matchId,
      {
        ...identity,
        sessionDigest: digest(session).toString('hex'),
      },
      deviceId,
    );
    if (kept) revoke(playerId);
    const guest = remember(
      session,
      identity,
      Date.parse(joined) + SESSION_AGE_MS,
    );
    // The match host names the seat from this store, which keeps the first
    // name it was given until the profile is updated.
    const players = getDefaultPlayerStore();
    await players.getOrCreatePlayer({ playerId, publicKey, displayName });
    await players.updateProfile(playerId, { displayName });
    return { session, guest };
  }

  return {
    code,

    tryCode(typed, address) {
      const wrong = wrongByAddress.get(address) ?? 0;
      if (wrong >= TRIES_PER_ADDRESS) return 'blocked';
      const given = typed.replace(/[\s-]/g, '').toUpperCase();
      if (timingSafeEqual(digest(given), codeDigest)) return 'right';
      wrongByAddress.set(address, wrong + 1);
      wrongInAll += 1;
      return wrongInAll >= TRIES_IN_ALL ? 'close-door' : 'wrong';
    },

    admit(displayName, returningSession) {
      return issue(displayName, keptGuest(returningSession));
    },

    grant(displayName, deviceId, playerId) {
      const kept = playerId ? book.findPlayer(matchId, playerId) : undefined;
      if (playerId && !kept) return Promise.resolve(null);
      return issue(kept?.displayName ?? displayName, kept, deviceId);
    },

    revoke,

    sessionCheck(session, playerId) {
      // A connection can close while a legitimate order is still queued.
      // Only replacement, revocation or expiry invalidates that order.
      const hash = digest(session).toString('hex');
      return () => {
        const current = book.find(matchId, hash);
        return (
          current?.playerId === playerId &&
          Date.now() < Date.parse(current.lastJoinedAt) + SESSION_AGE_MS
        );
      };
    },

    guestOf(session) {
      if (!session) return undefined;
      expire();
      const current = sessions.get(session);
      if (current) return current.guest;
      if (sessions.size >= MAX_SESSIONS) return undefined;
      const kept = keptGuest(session);
      return kept && remember(session, kept, kept.until);
    },

    returning(session) {
      expire();
      return (
        (session && sessions.get(session)?.guest.playerId) ||
        keptGuest(session)?.playerId
      );
    },

    pass(session) {
      const pass = randomBytes(32).toString('base64url');
      passes.set(session, {
        digest: digest(pass),
        until: Date.now() + PASS_TTL_MS,
      });
      return pass;
    },

    redeem(pass) {
      expire();
      const given = digest(pass);
      const [session, held] =
        Array.from(passes).find(([, { digest: kept }]) =>
          timingSafeEqual(kept, given),
        ) ?? [];
      if (session === undefined || !held) return undefined;
      passes.delete(session);
      return held.until >= Date.now() ? session : undefined;
    },

    all() {
      return book.list(matchId);
    },

    token(guest, scope) {
      const nowMs = Date.now();
      const issuedAt = new Date(nowMs).toISOString();
      const expiresAt = new Date(nowMs + TOKEN_TTL_MS).toISOString();
      const { playerId, publicKey, privateKey } = guest;
      const homeSession = scope ? guest.homeSession : undefined;
      const payload = canonicalTokenPayload({
        playerId,
        issuedAt,
        expiresAt,
        homeSession,
        scope,
      });
      const token: IPlayerToken = {
        playerId,
        issuedAt,
        expiresAt,
        publicKey,
        homeSession,
        scope,
        signature: sign(null, Buffer.from(payload), privateKey).toString(
          'base64',
        ),
      };
      return { token: encodeTokenForWire(token), expiresAt };
    },
  };
}
