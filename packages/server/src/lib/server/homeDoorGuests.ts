/**
 * Who may come through the home door: the code the host reads out, the wrong
 * tries allowed, and the guest players with their sessions. All of it lives in
 * memory and is gone when the door closes.
 *
 * A guest is a new identity with its own key pair, made here. It is never this
 * computer's owner, and its token is scoped to the one battle.
 */

import {
  createHash,
  generateKeyPairSync,
  randomBytes,
  randomInt,
  sign,
  timingSafeEqual,
  type KeyObject,
} from 'node:crypto';

import { canonicalTokenPayload } from '@/lib/multiplayer/server/auth';
import { getDefaultPlayerStore } from '@/lib/multiplayer/server/InMemoryPlayerStore';
import { derivePlayerId } from '@/lib/multiplayer/server/playerIdFromPublicKey';
import {
  encodeTokenForWire,
  type IPlayerToken,
} from '@/types/multiplayer/Player';

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 8;
const TRIES_PER_ADDRESS = 5;
const TRIES_IN_ALL = 20;
const MAX_SESSIONS = 8;
const TOKEN_TTL_MS = 6 * 60 * 60 * 1000;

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
  /** A new guest and its session secret, or null when the door is full. */
  admit(
    displayName: string,
  ): Promise<{ session: string; guest: IDoorGuest } | null>;
  guestOf(session: string | undefined): IDoorGuest | undefined;
  all(): IDoorGuest[];
  /** The wire token the socket takes, for this guest and battle only. */
  token(
    guest: IDoorGuest,
    matchId: string,
  ): { token: string; expiresAt: string };
}

export function createDoorGuests(): IDoorGuests {
  const code = Array.from(
    { length: CODE_LENGTH },
    () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)],
  ).join('');
  const codeDigest = digest(code);
  const wrongByAddress = new Map<string, number>();
  let wrongInAll = 0;
  const sessions = new Map<string, IDoorGuest>();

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

    async admit(displayName) {
      if (sessions.size >= MAX_SESSIONS) return null;
      const keys = generateKeyPairSync('ed25519');
      // The raw public key is the end of its DER form.
      const raw = keys.publicKey
        .export({ type: 'spki', format: 'der' })
        .subarray(-32);
      const guest: IDoorGuest = {
        playerId: derivePlayerId(new Uint8Array(raw)),
        displayName,
        publicKey: raw.toString('base64'),
        privateKey: keys.privateKey,
      };
      const session = randomBytes(32).toString('base64url');
      sessions.set(session, guest);
      // The match host names the seat from this store.
      await getDefaultPlayerStore().getOrCreatePlayer({
        playerId: guest.playerId,
        publicKey: guest.publicKey,
        displayName,
      });
      return { session, guest };
    },

    guestOf(session) {
      return session === undefined ? undefined : sessions.get(session);
    },

    all() {
      return Array.from(sessions.values());
    },

    token(guest, matchId) {
      const nowMs = Date.now();
      const issuedAt = new Date(nowMs).toISOString();
      const expiresAt = new Date(nowMs + TOKEN_TTL_MS).toISOString();
      const scope = { kind: 'match', id: matchId } as const;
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
