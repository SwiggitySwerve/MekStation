/**
 * Who may come through the home door: the code the host reads out, the wrong
 * tries allowed, and the guest players with their sessions. These live in
 * memory and are gone when the door closes. The guest identities are kept in
 * the guest book of the game, so a friend who shows their old session with the
 * new code is the same player again.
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

import type { IHomeGuestBook } from '@/lib/multiplayer/server/IMatchStore';

import { canonicalTokenPayload } from '@/lib/multiplayer/server/auth';
import { getDefaultPlayerStore } from '@/lib/multiplayer/server/InMemoryPlayerStore';
import { derivePlayerId } from '@/lib/multiplayer/server/playerIdFromPublicKey';
import {
  encodeTokenForWire,
  type IPlayerToken,
  type IPlayerTokenScope,
} from '@/types/multiplayer/Player';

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
  guestOf(session: string | undefined): IDoorGuest | undefined;
  /** The player a kept session of this game would bring back, if any. */
  returning(session: string | undefined): string | undefined;
  /** A secret that opens this session once, in the guest's own browser. */
  pass(session: string): string;
  /** The session of a pass that is fresh and was not used before. */
  redeem(pass: string): string | undefined;
  /** Whether a MekStation of the guest's own opened the game for them. */
  hasMekStation(playerId: string): boolean;
  all(): IDoorGuest[];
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
}: IDoorGuestsOptions): IDoorGuests {
  const code = Array.from(
    { length: CODE_LENGTH },
    () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)],
  ).join('');
  const codeDigest = digest(code);
  const wrongByAddress = new Map<string, number>();
  let wrongInAll = 0;
  const sessions = new Map<string, IDoorGuest>();
  /** Only a MekStation asks for a pass. */
  const withMekStation = new Set<string>();
  /** One pass for each session: a newer one replaces it. */
  const passes = new Map<string, { digest: Buffer; until: number }>();
  /** What the guest book holds for this session. */
  const keptGuest = (session: string | undefined) =>
    session === undefined
      ? undefined
      : book.find(matchId, digest(session).toString('hex'));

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

    async admit(displayName, returningSession) {
      const kept = keptGuest(returningSession);
      // Somebody already inside takes the place of their earlier session.
      const earlier = Array.from(sessions).find(
        ([, inside]) => inside.playerId === kept?.playerId,
      )?.[0];
      if (earlier === undefined && sessions.size >= MAX_SESSIONS) return null;
      const { playerId, publicKey, privateKey } = kept ?? newIdentity();
      // They may be back with a browser alone.
      withMekStation.delete(playerId);
      const session = randomBytes(32).toString('base64url');
      book.keep(matchId, {
        playerId,
        displayName,
        publicKey,
        privateKey,
        sessionDigest: digest(session).toString('hex'),
      });
      const guest: IDoorGuest = {
        playerId,
        displayName,
        publicKey,
        privateKey: createPrivateKey(privateKey),
      };
      if (earlier !== undefined) {
        sessions.delete(earlier);
        passes.delete(earlier);
      }
      sessions.set(session, guest);
      // The match host names the seat from this store, which keeps the first
      // name it was given until the profile is updated.
      const players = getDefaultPlayerStore();
      await players.getOrCreatePlayer({ playerId, publicKey, displayName });
      await players.updateProfile(playerId, { displayName });
      return { session, guest };
    },

    guestOf(session) {
      return session === undefined ? undefined : sessions.get(session);
    },

    returning(session) {
      return keptGuest(session)?.playerId;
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
      const given = digest(pass);
      const [session, held] =
        Array.from(passes).find(([, { digest: kept }]) =>
          timingSafeEqual(kept, given),
        ) ?? [];
      if (session === undefined || !held) return undefined;
      passes.delete(session);
      if (held.until < Date.now()) return undefined;
      const guest = sessions.get(session);
      if (guest) withMekStation.add(guest.playerId);
      return session;
    },

    hasMekStation(playerId) {
      return withMekStation.has(playerId);
    },

    all() {
      return Array.from(sessions.values());
    },

    token(guest, scope) {
      const nowMs = Date.now();
      const issuedAt = new Date(nowMs).toISOString();
      const expiresAt = new Date(nowMs + TOKEN_TTL_MS).toISOString();
      const { playerId, publicKey, privateKey } = guest;
      const payload = canonicalTokenPayload({
        playerId,
        issuedAt,
        expiresAt,
        scope,
      });
      const token: IPlayerToken = {
        playerId,
        issuedAt,
        expiresAt,
        publicKey,
        scope,
        signature: sign(null, Buffer.from(payload), privateKey).toString(
          'base64',
        ),
      };
      return { token: encodeTokenForWire(token), expiresAt };
    },
  };
}
