import type { IVaultIdentity } from '@/types/vault';

import {
  issuePlayerToken,
  type IIssueTokenOptions,
} from '@/lib/multiplayer/client/issuePlayerToken';
import { generateKeyPair } from '@/services/vault/IdentityService';
import { encodeTokenForWire } from '@/types/multiplayer/Player';

/** One self-issued bearer token plus the principal it names. */
export interface IHolder {
  readonly playerId: string;
  readonly wire: string;
}

/** A fresh self-issued identity named `label`. */
export async function mintIdentity(label: string): Promise<IVaultIdentity> {
  const keys = await generateKeyPair();
  return {
    id: `identity-${label}`,
    displayName: label,
    publicKey: Buffer.from(keys.publicKey).toString('base64'),
    privateKey: Buffer.from(keys.privateKey).toString('base64'),
    friendCode: 'AAAA-BBBB-CCCC-DDDD',
    createdAt: '2026-09-23T00:00:00.000Z',
  };
}

/**
 * One bearer of `identity` and the principal it names. Each call is a new
 * token of the same identity - what a second window of one profile holds.
 */
export async function bearerOf(
  identity: IVaultIdentity,
  options?: IIssueTokenOptions,
): Promise<IHolder> {
  const token = await issuePlayerToken(identity, options);
  return { playerId: token.playerId, wire: encodeTokenForWire(token) };
}

/** A bearer of a new identity. */
export async function mintHolder(
  label: string,
  options?: IIssueTokenOptions,
): Promise<IHolder> {
  return bearerOf(await mintIdentity(label), options);
}

/** A bearer of a new identity whose token is bound to the match `matchId`. */
export async function mintMatchHolder(
  label: string,
  matchId: string,
): Promise<IHolder> {
  return mintHolder(label, { scope: { kind: 'match', id: matchId } });
}
