/**
 * The shapes of the door's JSON answers. The host is another computer, so
 * nothing from it is used before it has passed one of these.
 */

import { z } from 'zod';

import type { IMatchRecordRefusal } from '@/lib/multiplayer/server/matchRecordTypes';
import type { IGameEvent } from '@/types/gameplay/GameSessionInterfaces';

import { DOOR_RECORD_PAGE } from '@/lib/multiplayer/homeDoorGame';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

import { WELCOME_PASS } from '../homeDoorWelcome';

const text = z.string();
const nullable = text.nullable();

export const identitySchema = z.object({
  token: text,
  expiresAt: text,
  playerId: text,
  displayName: text,
  publicKey: text,
  matchId: text,
});

export type IDoorIdentity = z.infer<typeof identitySchema>;

export const gameSchema = z.object({
  kind: z.enum(['battle', 'campaign']),
  matchId: text,
  roomCode: text,
  campaignId: text.regex(/^[\w-]+$/).nullable(),
  build: z.object({
    // Shown to the player, so kept short.
    appVersion: text.max(64),
    rulesFingerprint: nullable,
    catalogFingerprint: nullable,
  }),
  recordKey: nullable,
  battles: z.array(text.regex(/^[\w-]+$/)).max(1000),
});

const secret = text.regex(WELCOME_PASS);
export const passSchema = z.object({ pass: secret });

export const challengeSchema = z.object({
  nonce: secret,
  matchId: text.min(1).max(200),
});
export const waitingSchema = z.object({
  ticket: secret,
  word: text.regex(/^[a-zA-Z]{1,32}$/),
});

/** With a 403: the host pressed Decline, for the ticket that was sent. */
export const declinedSchema = z.object({ declined: z.literal(true) });

export type IDoorChallenge = z.infer<typeof challengeSchema>;
export type IDoorWaiting = z.infer<typeof waitingSchema>;

// Loose: the header's digest covers every field, a newer build's included.
const headerSchema = z.looseObject({
  formatVersion: z.literal(1),
  matchId: text,
  startedAt: text,
  appVersion: text,
  rulesFingerprint: nullable,
  catalogFingerprint: nullable,
  gmPlayerId: text,
  players: z.array(
    z.looseObject({
      playerId: text,
      displayName: text.optional(),
      side: z.enum(GameSide).optional(),
      unitIds: z.array(text).optional(),
    }),
  ),
});

const entrySchema = z.object({
  sequence: z.int(),
  // Handed on as it came: the store proves it against the digest later.
  event: z.custom<IGameEvent>(
    (value) =>
      typeof value === 'object' && value !== null && !Array.isArray(value),
  ),
  digest: nullable,
  stateDigest: nullable,
  signer: nullable,
  signature: nullable,
});

const REFUSALS: Record<IMatchRecordRefusal['reason'], true> = {
  'not-held': true,
  'own-copy': true,
  'hidden-information': true,
  'other-record': true,
  split: true,
  missing: true,
  moved: true,
  changed: true,
  signature: true,
  'foreign-key': true,
};

export const recordSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('copy'),
    header: headerSchema,
    headerDigest: text,
    entries: z.array(entrySchema).max(DOOR_RECORD_PAGE),
    more: z.boolean(),
    lastSequence: z.int(),
    lastDigest: nullable.optional(),
    finished: z.boolean(),
  }),
  z.object({
    kind: z.literal('refused'),
    reason: z.custom<IMatchRecordRefusal['reason']>(
      (value) => typeof value === 'string' && Object.hasOwn(REFUSALS, value),
    ),
    sequence: z.int().nullable(),
    message: text,
  }),
]);
