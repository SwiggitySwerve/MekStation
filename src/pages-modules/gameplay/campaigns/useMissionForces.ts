import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { IMissionForceChosenPayload } from '@/types/campaign/CampaignSync';
import type { MissionHostChoices } from '@/types/multiplayer/Protocol';

import { bindHostCampaignMirror } from '@/components/campaign/coop/hostCampaignMirror';
import { promptsBattlesRead } from '@/components/campaign/coop/useCoopBattles';
import { promptsRulesRead } from '@/components/campaign/coop/useSharedBattleRules';
import {
  connectStoredCampaignSyncTransport,
  getActiveCampaignSyncTransport,
} from '@/lib/campaign/coop/campaignSyncTransport';
import {
  boundCampaignSyncTransport,
  followCampaignSyncSeat,
  type ICampaignSyncSeat,
} from '@/lib/campaign/coop/campaignSyncTransportSeat';
import { readCoopCampaignToken } from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import {
  dropCoopParticipation,
  getCoopMatchId,
  type ICoopParticipationRecord,
  publishCoopParticipation,
  subscribeCoopParticipation,
} from '@/lib/campaign/coop/coopRuntimeSession';
import { whyCampaignUnitStaysHome } from '@/lib/campaign/coop/missionForces';
import { useHostsCoopSession } from '@/lib/campaign/hooks/useHostsCoopSession';
import { bindGuestCampaignViews } from '@/stores/campaign/guestCampaignView';
import { ForceRole } from '@/types/campaign/enums';

import {
  participationRefusalMessage,
  participationRefusalReason,
} from './missionLaunchPage.participationRefusal';

/** Whether a player deploys, and with which force. */
export type MissionForcePick = Pick<
  IMissionForceChosenPayload,
  'choice' | 'forceId'
>;

const COMMAND_HQ: MissionForcePick = { choice: 'command-hq' };
const keyOf = ({
  ground,
  climate,
  hidden,
  battleId,
  later,
}: MissionHostChoices) =>
  JSON.stringify([ground, climate, hidden, battleId, later]);
/** The key of the choices when the host has made none. */
const NO_CHOICES = keyOf({});

/**
 * The host starts with the main force, or the first that has units and none
 * that stays home.
 */
function openingPick(campaign: ICampaign | null): MissionForcePick {
  if (campaign?.coopSession?.mode !== 'host') return COMMAND_HQ;
  const root = campaign.forces.get(campaign.rootForceId);
  const force = [root, ...Array.from(campaign.forces.values())].find(
    (candidate) =>
      candidate &&
      candidate.unitIds.length > 0 &&
      candidate.forceType !== ForceRole.SECURITY &&
      !candidate.unitIds.some((id) => whyCampaignUnitStaysHome(campaign, id)),
  );
  return force ? { choice: 'deploy', forceId: force.id } : COMMAND_HQ;
}

/**
 * Who brings which force to this mission. The server's record decides: this
 * holds what it last said about every player, sends this player's picks (and
 * the game master's for others), and puts back what stands after a refusal.
 */
export function useMissionForces(
  campaign: ICampaign | null,
  missionId: string | null,
  /** What the host chose for the battle; a guest has nothing to send. */
  choices: MissionHostChoices = {},
): {
  readonly matchId: string | null;
  readonly localPlayerId: string;
  readonly localPick: MissionForcePick;
  readonly records: readonly ICoopParticipationRecord[];
  readonly refusal: string | null;
  /** True while the server has not answered a pick made on this page. */
  readonly unconfirmed: boolean;
  /** Counts the frames after which the shared rules are read again. */
  readonly rulesPrompts: number;
  /** Counts the frames after which the session's battles are read again. */
  readonly battlePrompts: number;
  readonly choose: (playerId: string, pick: MissionForcePick) => void;
} {
  const session = campaign?.coopSession;
  const matchId = getCoopMatchId(session) ?? null;
  const campaignId = campaign?.id;
  const role = session?.mode;
  const hosts = useHostsCoopSession(session);
  const roomCode = session?.roomCode;
  const seatPlayerId = matchId
    ? readCoopCampaignToken(matchId)?.playerId
    : undefined;
  const localPlayerId = seatPlayerId ?? session?.mode ?? 'host';
  const seat = useMemo<ICampaignSyncSeat | null>(
    () =>
      matchId && campaignId && role && seatPlayerId
        ? { matchId, campaignId, playerId: seatPlayerId, role }
        : null,
    [campaignId, matchId, role, seatPlayerId],
  );

  const [records, setRecords] = useState<readonly ICoopParticipationRecord[]>(
    [],
  );
  const [localPick, setLocalPick] = useState(() => openingPick(campaign));
  const localPickRef = useRef(localPick);
  // A pick this player made that the server has not answered yet.
  const askedRef = useRef(false);
  const confirmedRef = useRef<MissionForcePick | null>(null);
  // The game master's picks for others that the server has not answered yet.
  const askedForOthersRef = useRef<ReadonlyMap<string, MissionForcePick>>(
    new Map(),
  );
  const choicesRef = useRef(choices);
  choicesRef.current = choices;
  const choicesKey = keyOf(choices);
  const choicesKeyRef = useRef(choicesKey);
  choicesKeyRef.current = choicesKey;
  const sentChoicesRef = useRef(NO_CHOICES);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [othersUnconfirmed, setOthersUnconfirmed] = useState(false);
  const [rulesPrompts, setRulesPrompts] = useState(0);
  const [battlePrompts, setBattlePrompts] = useState(0);
  // Host: counts the connections closed to be sent a baseline again.
  const [baselinesAsked, setBaselinesAsked] = useState(0);

  const showLocalPick = useCallback((pick: MissionForcePick): void => {
    localPickRef.current = pick;
    setLocalPick(pick);
  }, []);

  /** Notes the pick asked for another player, or that nothing is asked now. */
  const noteAskedForOther = useCallback(
    (playerId: string, pick?: MissionForcePick): void => {
      const asked = new Map(askedForOthersRef.current);
      if (pick) asked.set(playerId, pick);
      else asked.delete(playerId);
      askedForOthersRef.current = asked;
      setOthersUnconfirmed(asked.size > 0);
    },
    [],
  );
  const forgetAskedForOthers = useCallback((): void => {
    askedForOthersRef.current = new Map();
    setOthersUnconfirmed(false);
  }, []);

  // The campaign can load after the first render.
  const openingRef = useRef<string | null>(null);
  const opening = campaignId && missionId ? `${campaignId}:${missionId}` : null;
  if (opening !== null && openingRef.current !== opening) {
    openingRef.current = opening;
    askedRef.current = false;
    confirmedRef.current = null;
    localPickRef.current = openingPick(campaign);
  }
  useEffect(() => {
    setLocalPick(localPickRef.current);
    setRefusal(null);
    setUnconfirmed(false);
    forgetAskedForOthers();
  }, [forgetAskedForOthers, matchId, opening]);

  useEffect(() => {
    if (!matchId || !missionId || !role) return;
    publishCoopParticipation({
      matchId,
      missionId,
      playerId: localPlayerId,
      role,
      ...localPick,
    });
  }, [localPick, localPlayerId, matchId, missionId, role]);

  useEffect(() => {
    if (!matchId || !missionId || !role || !campaignId) {
      setRecords([]);
      return undefined;
    }
    const stopRecords = subscribeCoopParticipation(
      matchId,
      missionId,
      setRecords,
    );
    const live = getActiveCampaignSyncTransport(matchId);
    const connection = connectStoredCampaignSyncTransport({
      expectedCampaignId: campaignId,
      matchId,
      role,
      roomCode,
    });
    // The connection stays open for the pages after this one, so the game
    // master's mirror starts with it. One opened before the server said that
    // this browser hosts has none, and connects again for a new baseline.
    const askForBaseline = (): void => {
      connection?.close();
      setBaselinesAsked((count) => count + 1);
    };
    const mirror =
      hosts && connection
        ? bindHostCampaignMirror({
            campaignId,
            matchId,
            transport: connection,
            reused: connection === live,
            onNeedsBaseline: askForBaseline,
          })
        : undefined;
    if (mirror?.behind) askForBaseline();
    // G2-RESEAT-1: A's listener is detached before B's is attached, so a
    // late A frame publishes nothing; B is told the current pick once.
    const stopFollowing = seat
      ? followCampaignSyncSeat(seat, (transport) => {
          if (seat.role === 'guest') bindGuestCampaignViews(transport);
          const sendAskedForOthers = (): void =>
            askedForOthersRef.current.forEach((pick, forPlayerId) =>
              transport.sendParticipation(
                { missionId, ...pick },
                { forPlayerId },
              ),
            );
          // A pick the player did not ask for leaves the one that stands.
          const sendOwnPick = (): void =>
            transport.sendParticipation(
              { missionId, ...localPickRef.current },
              {
                ...(askedRef.current ? {} : { asDefault: true }),
                ...choicesRef.current,
              },
            );
          sentChoicesRef.current = choicesKeyRef.current;
          sendOwnPick();
          sendAskedForOthers();
          // The answer to a pick sent before the connection dropped may be lost,
          // and a server that restarted has forgotten the choices. Sent now, it
          // waits and goes out right behind the rejoin. A guest asks in any case:
          // the host can have chosen something else meanwhile.
          const offReconnecting = transport.onReconnecting?.((dropped) => {
            if (!dropped) return;
            if (
              seat.role === 'guest' ||
              askedRef.current ||
              choicesKeyRef.current !== NO_CHOICES
            )
              sendOwnPick();
            sendAskedForOthers();
          });
          const offFrame = transport.onFrame((message) => {
            if (promptsRulesRead(message, matchId))
              setRulesPrompts((count) => count + 1);
            if (promptsBattlesRead(message))
              setBattlePrompts((count) => count + 1);
            const reason =
              message.kind === 'Error'
                ? participationRefusalReason(message, matchId)
                : null;
            if (reason) {
              const confirmed = confirmedRef.current;
              askedRef.current = false;
              setRefusal(
                participationRefusalMessage(reason, confirmed?.choice ?? null),
              );
              setUnconfirmed(confirmed === null);
              if (confirmed) showLocalPick(confirmed);
              // A refusal names no player; the records say what stands.
              forgetAskedForOthers();
              return;
            }
            if (
              message.kind === 'CampaignEvent' &&
              message.matchId === matchId
            ) {
              const event = message.event as {
                readonly type?: unknown;
                readonly payload?: { readonly participantId?: unknown };
              } | null;
              const removed = event?.payload?.participantId;
              if (
                event?.type === 'ParticipantRemoved' &&
                typeof removed === 'string'
              ) {
                dropCoopParticipation(matchId, removed);
                noteAskedForOther(removed);
              }
              return;
            }
            if (
              message.kind !== 'CampaignParticipation' ||
              message.matchId !== matchId ||
              message.participation.missionId !== missionId
            )
              return;
            const { choice, forceId } = message.participation;
            const pick = { choice, ...(forceId ? { forceId } : {}) };
            // An older record can still arrive ahead of the answer.
            if (message.playerId === seat.playerId) {
              confirmedRef.current = pick;
              const { current: own } = localPickRef;
              if (
                askedRef.current &&
                (own.choice !== choice || own.forceId !== forceId)
              )
                return;
              askedRef.current = false;
              setUnconfirmed(false);
              showLocalPick(pick);
            }
            const asked = askedForOthersRef.current.get(message.playerId);
            if (asked?.choice === choice && asked.forceId === forceId)
              noteAskedForOther(message.playerId);
            publishCoopParticipation({
              matchId,
              missionId,
              playerId: message.playerId,
              role: message.role,
              ground: message.ground,
              climate: message.climate,
              hidden: message.hidden,
              battleId: message.battleId,
              later: message.later,
              ...pick,
            });
          });
          return () => {
            offReconnecting?.();
            offFrame();
          };
        })
      : () => undefined;
    return () => {
      stopRecords();
      stopFollowing();
      mirror?.release();
    };
  }, [
    baselinesAsked,
    campaignId,
    forgetAskedForOthers,
    hosts,
    matchId,
    missionId,
    noteAskedForOther,
    role,
    roomCode,
    seat,
    showLocalPick,
  ]);

  // Tell the others when the host chooses something else. Sent as a default, so
  // the pick that stands stays; a page not connected yet says it on connecting.
  useEffect(() => {
    if (!missionId || !seat || sentChoicesRef.current === choicesKey) return;
    const transport = boundCampaignSyncTransport(seat);
    if (!transport) return;
    sentChoicesRef.current = choicesKey;
    transport.sendParticipation(
      { missionId, ...localPickRef.current },
      { asDefault: true, ...choicesRef.current },
    );
  }, [choicesKey, missionId, seat]);

  const choose = useCallback(
    (playerId: string, pick: MissionForcePick): void => {
      if (!missionId) return;
      setRefusal(null);
      const local = playerId === localPlayerId;
      if (local) {
        askedRef.current = true;
        // Without a seat nobody answers, so there is nothing to wait for.
        setUnconfirmed(seat !== null);
        showLocalPick(pick);
      } else if (seat) noteAskedForOther(playerId, pick);
      (seat && boundCampaignSyncTransport(seat))?.sendParticipation(
        { missionId, ...pick },
        local ? choicesRef.current : { forPlayerId: playerId },
      );
    },
    [localPlayerId, missionId, noteAskedForOther, seat, showLocalPick],
  );

  return {
    matchId,
    localPlayerId,
    localPick,
    records,
    refusal,
    unconfirmed: unconfirmed || othersUnconfirmed,
    rulesPrompts,
    battlePrompts,
    choose,
  };
}
