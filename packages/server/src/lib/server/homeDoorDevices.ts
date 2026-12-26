/** @spec docs/OPEN-WORK.md R2, R5 — approval lasts across games, seats do not. */
import { randomBytes, randomInt, randomUUID } from 'node:crypto';

import type {
  HomeDoorDeviceAction,
  IHomeDoorAwayPlayer,
  IHomeDoorRequest,
  IHomeDoorDevice,
} from '@/lib/multiplayer/homeDoorStatus';
import type {
  HomeDeviceKind,
  IHomeGuestBook,
  IMatchMeta,
} from '@/lib/multiplayer/server/IMatchStore';

import {
  DEVICE_REQUEST_MS,
  DEVICE_PICKUP_MS,
  GUEST_LIST_FULL,
} from '@/lib/multiplayer/homeDoorDevices';
import { duplicateNumbers } from '@/lib/multiplayer/homeDoorStatus';
import { playerLabel } from '@/lib/multiplayer/playerLabel';
import { getDefaultMatchStore } from '@/lib/multiplayer/server/getDefaultMatchStore';
import { getMatchHostRegistry } from '@/lib/multiplayer/server/MatchHostRegistry';
import { isAtTheTable } from '@/lib/multiplayer/server/playerPresence';
import { MAX_SIDE_SEATS, SIDE_NAMES } from '@/types/multiplayer/Lobby';
import { logger } from '@/utils/logger';

import type { IDoorGuests } from './homeDoorGuests';
import type { IDoorGame } from './homeDoorPolicy';
import type { IHomeDoor } from './homeDoorRegistry';

const WORDS = [
  'Apple',
  'Birch',
  'Cloud',
  'Drum',
  'Earth',
  'Flame',
  'Grape',
  'Horse',
  'Island',
  'Jade',
  'Kite',
  'Lake',
  'Moon',
  'North',
  'Ocean',
  'Pine',
  'Quartz',
  'River',
  'Stone',
  'Tiger',
  'Umbrella',
  'Valley',
  'Wind',
  'Zebra',
];
const EXPIRED = 'That request has ended. Ask your friend to try again.';
const unavailable = (error = EXPIRED) => ({ ok: false as const, error });
const allowed = { ok: true as const };

interface IVisit {
  readonly kind: HomeDeviceKind;
  readonly proof: string;
  readonly displayName: string;
}
interface IRequest extends IVisit {
  readonly shown: IHomeDoorRequest;
  readonly until: number;
  readonly ticket: string;
  grant?: {
    readonly session: string;
    readonly playerId: string;
    readonly until: number;
  };
}

export type DoorAdmission =
  | { readonly kind: 'joined'; readonly session: string }
  | { readonly kind: 'waiting'; readonly ticket: string; readonly word: string }
  | { readonly kind: 'refused' | 'declined' | 'busy' | 'full' };

const secret = () => randomBytes(32).toString('base64url');

/** Only an absent human guest. Neither host, local seats nor former players qualify. */
function eligible(meta: IMatchMeta, book: IHomeGuestBook) {
  const host = getMatchHostRegistry().get(meta.matchId);
  if (
    !host ||
    meta.status !== 'active' ||
    meta.coopCampaign ||
    meta.coopMission
  )
    return [];
  const present = isAtTheTable({ isConnected: host.isPlayerConnected }, meta);
  return (meta.seats ?? []).flatMap(({ kind, occupant, side, seatNumber }) => {
    if (kind !== 'human' || !occupant) return [];
    const { playerId, displayName } = occupant;
    return playerId !== meta.hostPlayerId &&
      playerId !== meta.firstHost?.playerId &&
      book.holds(meta.matchId, playerId) &&
      !present(playerId)
      ? [{ playerId, displayName, side, seatNumber }]
      : [];
  });
}

export async function awayGuests(
  matchId: string,
): Promise<readonly IHomeDoorAwayPlayer[]> {
  const store = getDefaultMatchStore();
  if (!store.homeGuests) return [];
  const meta = await store.getMatchMeta(matchId);
  const guests = eligible(meta, store.homeGuests);
  // One choice per player, even if they command several units.
  const players = guests.filter(
    (guest, i) =>
      guests.findIndex((other) => other.playerId === guest.playerId) === i,
  );
  const names = players.map(playerLabel);
  const numbers = duplicateNumbers(names);
  return players.map(({ playerId, side, seatNumber }, i) => {
    const guest = { playerId, displayName: names[i]! };
    if (
      !numbers[i] ||
      !SIDE_NAMES.includes(side) ||
      !Number.isInteger(seatNumber) ||
      seatNumber < 1 ||
      seatNumber > MAX_SIDE_SEATS
    )
      return guest;
    return { ...guest, seat: { side, seatNumber } };
  });
}

/** All challenges and unclaimed grants die with this listener. No check word is a credential. */
export function createDeviceRequests(
  game: IDoorGame,
  guests: IDoorGuests,
  book: IHomeGuestBook,
  current: () => boolean,
): IDeviceRequests {
  const { matchId } = game;
  const requests = new Map<string, IRequest>();
  /** Kept until the request would have ended, for the device that asked. */
  const declined = new Map<string, IRequest>();
  const challenges = new Map<string, { name: string; until: number }>();
  const arrivals: { address: string; until: number }[] = [];
  let deciding: IRequest | undefined;
  function expire() {
    const now = Date.now();
    for (const [ticket, entry] of requests) {
      // The host pressed Allow in time. A poll while the write is in flight
      // must not cancel it. The original deadline still governs a failed retry.
      const until =
        entry.grant?.until ??
        (entry === deciding ? entry.until + DEVICE_PICKUP_MS : entry.until);
      if (now >= until) requests.delete(ticket);
    }
    for (const [ticket, entry] of declined)
      if (now >= entry.until) declined.delete(ticket);
    for (const [nonce, entry] of challenges)
      if (now >= entry.until) challenges.delete(nonce);
    while (arrivals.length && arrivals[0]!.until <= now) arrivals.shift();
  }

  function forget(deviceId: string) {
    if (!book.devices().some((device) => device.deviceId === deviceId))
      return unavailable('This device has already been forgotten.');
    for (const [ticket, entry] of requests)
      if (book.device(entry.kind, entry.proof)?.deviceId === deviceId)
        requests.delete(ticket);
    for (const ended of book.forget(deviceId))
      if (ended.matchId === matchId) guests.revoke(ended.playerId);
    return allowed;
  }

  function grant(entry: IRequest, session: string, playerId: string) {
    if (!current() || requests.get(entry.ticket) !== entry)
      return unavailable();
    entry.grant = { session, playerId, until: Date.now() + DEVICE_PICKUP_MS };
    return allowed;
  }

  async function approve(entry: IRequest, playerId?: string) {
    await book.prepareDevices();
    const meta = await getDefaultMatchStore().getMatchMeta(matchId);
    expire();
    if (!current() || requests.get(entry.ticket) !== entry)
      return unavailable();
    const { kind, proof, displayName } = entry;
    const known = book.device(kind, proof);
    if (playerId) {
      const host = getMatchHostRegistry().get(matchId);
      const prior = [...requests.values()].find(
        (request) => request.grant?.playerId === playerId,
      );
      const alreadyBound =
        !!known && book.ownsSession(matchId, playerId, known.deviceId);
      if (
        !host ||
        !eligible(meta, book).some((seat) => seat.playerId === playerId) ||
        (prior &&
          (!alreadyBound || prior.kind !== kind || prior.proof !== proof))
      )
        return unavailable(
          'That player is no longer away. Choose an away guest.',
        );
      const session = await guests.move(
        playerId,
        () => {
          expire();
          if (!current() || requests.get(entry.ticket) !== entry)
            throw new Error(EXPIRED);
          return (known ?? book.allow(kind, proof, displayName)).deviceId;
        },
        (commit) => host.recordDeviceChange(playerId, { alreadyBound, commit }),
      );
      if (!session) return unavailable(GUEST_LIST_FULL);
      if (prior) requests.delete(prior.ticket);
      return grant(entry, session, playerId);
    }
    if (meta.status !== 'lobby' && !game.campaignId)
      return unavailable('Choose the away guest who is changing devices.');
    if (meta.status === 'completed') return unavailable();
    const device = known ?? book.allow(kind, proof, displayName);
    let granted = false;
    try {
      const result = await guests.grant(displayName, device.deviceId, 'pickup');
      if (!result) return unavailable(GUEST_LIST_FULL);
      const decision = grant(entry, result.session, result.guest.playerId);
      granted = decision.ok;
      return decision;
    } finally {
      if (!granted && !known) forget(device.deviceId);
    }
  }

  return {
    status() {
      expire();
      return {
        requests: [...requests.values()]
          .filter((entry) => !entry.grant)
          .map((entry) => entry.shown),
        devices: book.devices(),
      };
    },
    /** Counts both browser requests and signed challenges, before verification. */
    admitRequest(address: string) {
      expire();
      if (
        arrivals.length >= 64 ||
        arrivals.filter((entry) => entry.address === address).length >= 12
      )
        return false;
      arrivals.push({ address, until: Date.now() + DEVICE_REQUEST_MS });
      return true;
    },
    challenge(name: string) {
      const nonce = secret();
      challenges.set(nonce, { name, until: Date.now() + DEVICE_REQUEST_MS });
      return { nonce, matchId };
    },
    consume(nonce: string, name: string) {
      expire();
      const pending = challenges.get(nonce);
      challenges.delete(nonce);
      return pending?.name === name;
    },
    browserDeviceId(proof: string) {
      return book.device('browser', proof)?.deviceId;
    },
    async request(visit: IVisit): Promise<DoorAdmission> {
      const meta = await getDefaultMatchStore().getMatchMeta(matchId);
      expire();
      if (!current() || meta.status === 'completed') return { kind: 'refused' };
      const known = book.device(visit.kind, visit.proof);
      if (known && (meta.status === 'lobby' || game.campaignId)) {
        const granted = await guests.grant(
          visit.displayName,
          known.deviceId,
          'direct',
        );
        return granted
          ? { kind: 'joined', session: granted.session }
          : { kind: 'full' };
      }
      if (requests.size >= 8) return { kind: 'busy' };
      const used = new Set(
        [...requests.values()].map((entry) => entry.shown.word),
      );
      const words = WORDS.filter((word) => !used.has(word));
      const word = words[randomInt(words.length)]!;
      const ticket = secret();
      const shown = {
        requestId: randomUUID(),
        kind: visit.kind,
        displayName: visit.displayName,
        word,
      };
      requests.set(ticket, {
        ...visit,
        shown,
        ticket,
        until: Date.now() + DEVICE_REQUEST_MS,
      });
      return { kind: 'waiting', ticket, word };
    },
    check(ticket: string, kind: HomeDeviceKind, proof?: string): DoorAdmission {
      expire();
      const entry = requests.get(ticket) ?? declined.get(ticket);
      if (
        !entry ||
        entry.kind !== kind ||
        (kind === 'browser' && entry.proof !== proof)
      )
        return { kind: 'refused' };
      if (declined.has(ticket)) return { kind: 'declined' };
      if (!entry.grant)
        return { kind: 'waiting', ticket, word: entry.shown.word };
      requests.delete(ticket);
      const { session, playerId } = entry.grant;
      return guests.collect(session, playerId)
        ? { kind: 'joined', session }
        : { kind: 'refused' };
    },
    async decide(
      action: HomeDoorDeviceAction,
    ): ReturnType<IHomeDoor['decide']> {
      if (deciding)
        return unavailable(
          'Another device request is being handled. Try again.',
        );
      try {
        expire();
        if (action.action === 'forget') return forget(action.deviceId);
        const entry = [...requests.values()].find(
          (r) => r.shown.requestId === action.requestId,
        );
        if (!entry || entry.grant) return unavailable();
        if (action.action === 'decline') {
          requests.delete(entry.ticket);
          declined.set(entry.ticket, entry);
          return allowed;
        }
        deciding = entry;
        return await approve(entry, action.playerId);
      } catch (error) {
        logger.error('[home-door] device decision failed', error);
        return unavailable('The device change could not be saved. Try again.');
      } finally {
        deciding = undefined;
      }
    },
  };
}

export interface IDeviceRequests {
  status(): {
    requests: readonly IHomeDoorRequest[];
    devices: readonly IHomeDoorDevice[];
  };
  admitRequest(address: string): boolean;
  challenge(name: string): { nonce: string; matchId: string };
  consume(nonce: string, name: string): boolean;
  browserDeviceId(proof: string): string | undefined;
  request(visit: IVisit): Promise<DoorAdmission>;
  check(ticket: string, kind: HomeDeviceKind, proof?: string): DoorAdmission;
  decide(action: HomeDoorDeviceAction): ReturnType<IHomeDoor['decide']>;
}
