/**
 * The friend's installation proves its identity once per request. Neither the
 * key nor the host ticket travels to the browser. The short local handle can
 * check only the original host, match and check word.
 */
import { randomUUID } from 'node:crypto';

import type { AwayAdmission, IAwayGame } from '@/lib/multiplayer/awayGame';
import type { IDoorAddress } from '@/lib/multiplayer/doorAddress';
import type { IVaultIdentity } from '@/types/vault';

import {
  deviceChallenge,
  DEVICE_APPROVAL_UNCONFIRMED,
  DEVICE_WAIT_MS,
} from '@/lib/multiplayer/homeDoorDevices';
import { DIFFERENT_GAME } from '@/lib/multiplayer/homeDoorGame';
import { signMessage } from '@/services/vault/IdentityService';

import type { IDoorClient } from './doorClient';

import { refuse, type AwayAnswer } from './awayAnswer';

export interface IDeviceRequests {
  request(
    form: { address: string; name: string; returnMatchId?: string },
    identity: IVaultIdentity,
  ): Promise<AwayAnswer<AwayAdmission>>;
  check(requestId: string): Promise<AwayAnswer<AwayAdmission>>;
}

export interface IDestination {
  readonly at: IDoorAddress;
  readonly door: IDoorClient;
}

interface IWaiting {
  readonly destination: IDestination;
  readonly matchId: string;
  readonly ticket: string;
  readonly word: string;
  readonly expiresAt: number;
}

export function createDeviceRequests(
  visit: (address: string, returnMatchId?: string) => AwayAnswer<IDestination>,
  keep: (
    destination: IDestination,
    session: string,
    matchId: string,
  ) => Promise<AwayAnswer<IAwayGame>>,
): IDeviceRequests & { clear(): void } {
  const waiting = new Map<string, IWaiting>();

  async function admit(
    destination: IDestination,
    session: string,
    matchId: string,
  ): Promise<AwayAnswer<AwayAdmission>> {
    const result = await keep(destination, session, matchId);
    return result.ok ? { ok: true, value: { game: result.value } } : result;
  }

  return {
    async request({ address, name, returnMatchId }, identity) {
      const visitResult = visit(address, returnMatchId);
      if (!visitResult.ok) return visitResult;
      const { at, door } = visitResult.value;
      const challenge = await door.challenge(name);
      if (challenge.kind === 'refused') return refuse(challenge.message);
      const { nonce, matchId } = challenge.value;
      if (returnMatchId !== undefined && returnMatchId !== matchId)
        return refuse(DIFFERENT_GAME);
      const message = deviceChallenge(
        nonce,
        at.host + ':' + at.port,
        matchId,
        name,
      );
      const reply = await door.request({
        nonce,
        name,
        publicKey: identity.publicKey,
        signature: await signMessage(message, identity),
      });
      if (reply.kind === 'refused') return refuse(reply.message);
      if (reply.kind === 'joined')
        return admit(visitResult.value, reply.session, matchId);

      const now = Date.now();
      for (const [key, entry] of waiting)
        if (entry.expiresAt <= now) waiting.delete(key);
      const requestId = randomUUID();
      const { ticket, word } = reply;
      waiting.set(requestId, {
        destination: visitResult.value,
        matchId,
        ticket,
        word,
        expiresAt: now + DEVICE_WAIT_MS,
      });
      return { ok: true, value: { requestId, word } };
    },

    async check(requestId) {
      const pending = waiting.get(requestId);
      if (!pending) return refuse(DEVICE_APPROVAL_UNCONFIRMED);
      // Only one poll can redeem a grant.
      waiting.delete(requestId);
      const { destination, matchId, ticket, word, expiresAt } = pending;
      if (Date.now() >= expiresAt) return refuse(DEVICE_APPROVAL_UNCONFIRMED);
      const reply = await destination.door.check(ticket);
      if (reply.kind === 'refused') return refuse(reply.message);
      if (reply.kind === 'joined')
        return admit(destination, reply.session, matchId);
      if (
        reply.ticket !== ticket ||
        reply.word !== word ||
        Date.now() >= expiresAt
      )
        return refuse(DEVICE_APPROVAL_UNCONFIRMED);
      waiting.set(requestId, pending);
      return { ok: true, value: { requestId, word } };
    },

    clear(): void {
      waiting.clear();
    },
  };
}
