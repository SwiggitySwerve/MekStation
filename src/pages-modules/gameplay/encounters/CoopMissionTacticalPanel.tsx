/**
 * The tactical surface of a hosted co-op mission on its encounter page.
 *
 * Host and guests land on the same encounter route after a co-op launch.
 * This panel seats each of them only through `useCoopMissionEntry` (the
 * server's metadata for the public match id), mirrors the server's event
 * stream through the existing `useMultiplayerSession` and
 * `NetworkedGameSurface`, and never starts a local battle. Anything it
 * cannot verify ends in a refusal that names the way back in.
 */
import Link from 'next/link';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  type ComponentProps,
  type ReactElement,
} from 'react';

import type { CoopMissionRefusalReason } from '@/lib/campaign/coop/coopMissionEntry';

import { BattleRulesSummary } from '@/components/gameplay/campaignRules/BattleRulesSummary';
import { readSoloReviewRules } from '@/components/gameplay/soloReview/soloReviewRules';
import { DamagedMatch } from '@/components/multiplayer/DamagedMatch';
import { ModeAvailabilityNotice } from '@/components/multiplayer/ModeAvailabilityNotice';
import { NetworkedGameSurface } from '@/components/multiplayer/NetworkedGameSurfaceLoader';
import { ReplayReloadRequired } from '@/components/multiplayer/ReplayReloadRequired';
import { Button, LoadingState, Notice } from '@/components/ui';
import { useMultiplayerSession } from '@/hooks/useMultiplayerSession';
import { useHostConnection } from '@/lib/campaign/hooks/useHostConnection';
import { SIGN_IN_EXPIRED, SIGN_IN_REFUSED } from '@/lib/multiplayer/client';
import { buildWsUrl } from '@/lib/multiplayer/client/playerToken';
import { useCoopAssignedCatalogUnits } from '@/pages-modules/multiplayer/coopAssignedCatalogUnits';
import { useGmRewindProducers } from '@/pages-modules/multiplayer/useGmRewindProducers';
import { useHostedBattleRoster } from '@/pages-modules/multiplayer/useHostedMovementCapabilities';
import { GameStatus } from '@/types/gameplay/GameSessionInterfaces';

import {
  DEFAULT_COOP_MISSION_ENTRY_PORTS,
  useCoopMissionEntry,
  type ICoopMissionEntryInput,
  type ICoopMissionCredential,
} from './useCoopMissionEntry';
import { useRecordCoopMissionOutcome } from './useRecordCoopMissionOutcome';
import { useReloadFinishedEncounter } from './useReloadFinishedEncounter';

type SurfaceProps = ComponentProps<typeof NetworkedGameSurface>;

const REFUSAL_MESSAGES: Readonly<Record<CoopMissionRefusalReason, string>> = {
  'credential-required':
    'This browser holds no co-op sign-in for this campaign. Rejoin the mission from the campaign to take your seat.',
  'credential-expired':
    'Your co-op sign-in has expired. Rejoin the mission from the campaign to take your seat.',
  'credential-refused':
    'The server could not verify your co-op sign-in. Rejoin the mission from the campaign to take your seat.',
  'not-a-participant':
    'The server does not list you as a player in this mission.',
  'binding-mismatch':
    'This page could not be matched to the mission the server launched. Open the mission from its campaign.',
  unavailable:
    'The hosted mission is not available right now. Try again, or rejoin from the campaign.',
};

const panelClass =
  'border-border-theme-subtle bg-surface-raised/40 mb-6 rounded-lg border p-4';
const linkClass =
  'text-sm font-medium text-emerald-400 underline-offset-2 hover:underline';

interface IRejoinLinksProps {
  readonly campaignId: string | null;
  readonly missionId: string | null;
}

function campaignHref(campaignId: string): string {
  return `/gameplay/campaigns/${encodeURIComponent(campaignId)}`;
}

function RejoinLinks({
  campaignId,
  missionId,
}: IRejoinLinksProps): ReactElement | null {
  if (!campaignId) return null;
  return (
    <div className="mt-3 flex flex-wrap gap-4">
      {missionId && (
        <Link
          className={linkClass}
          href={`${campaignHref(campaignId)}/missions/${encodeURIComponent(
            missionId,
          )}/launch`}
        >
          Rejoin this mission
        </Link>
      )}
      <Link className={linkClass} href={campaignHref(campaignId)}>
        Open campaign
      </Link>
    </div>
  );
}

function CoopMissionRefusal({
  message,
  onRetry,
  ...links
}: IRejoinLinksProps & {
  readonly message: string;
  readonly onRetry?: () => void;
}): ReactElement {
  return (
    <Notice
      title="Cannot join the hosted mission"
      className="mb-6"
      data-testid="coop-mission-refusal"
      action={
        onRetry && (
          <Button variant="secondary" onClick={onRetry}>
            Try Again
          </Button>
        )
      }
    >
      <p>{message}</p>
      <RejoinLinks {...links} />
    </Notice>
  );
}

function CoopMissionTacticalSession({
  matchId,
  credential,
  hostPlayerId,
  localSide,
  unitOwners,
  campaignId,
  missionId,
  onRetry,
  onGone,
  fetchImpl,
}: IRejoinLinksProps & {
  readonly matchId: string;
  readonly credential: ICoopMissionCredential;
  readonly hostPlayerId: string;
  readonly localSide: SurfaceProps['verifiedLocalSide'];
  readonly unitOwners: SurfaceProps['unitOwners'];
  readonly onRetry: () => void;
  /** Called when the server says it does not run this battle. */
  readonly onGone: () => void;
  readonly fetchImpl: typeof fetch;
}): ReactElement {
  const auth = useMemo(
    () => ({ playerId: credential.playerId, token: credential.wireToken }),
    [credential.playerId, credential.wireToken],
  );
  useHostConnection(
    campaignId,
    credential.playerId === hostPlayerId ? credential.sessionId : null,
  );
  const session = useMultiplayerSession(buildWsUrl(matchId), matchId, auth);
  const rules = useMemo(
    () =>
      session.mirrorEvents.length > 0
        ? readSoloReviewRules(session.mirrorEvents)
        : undefined,
    [session.mirrorEvents],
  );
  // Built-ins bound to campaign copies are adapted from those copies, read
  // with this player's bearer; the list is fetched only once an
  // alternating mirror exists for the planner to use it.
  const assigned = useCoopAssignedCatalogUnits({
    matchId,
    wireToken: credential.wireToken,
    enabled: session.mirrorSession?.currentState.sequencedTurns === true,
    fetchImpl,
  });
  const roster = useHostedBattleRoster({
    session: session.mirrorSession,
    viewer: localSide ?? null,
    assigned,
  });
  const { rewindPoints, onPreviewRewind, onConfirmRewind } =
    useGmRewindProducers({ matchId, wireToken: credential.wireToken });
  const finished =
    session.mirrorSession?.currentState.status === GameStatus.Completed;
  useReloadFinishedEncounter(finished, matchId);
  useRecordCoopMissionOutcome({
    finished,
    campaignId,
    missionId,
    fetchImpl,
  });

  const gone = session.closedInfo?.code === 'UNKNOWN_MATCH';
  useEffect(() => {
    if (gone) onGone();
  }, [gone, onGone]);

  if (session.status === 'reload-required') return <ReplayReloadRequired />;
  if (session.closedInfo?.code === 'MATCH_QUARANTINED')
    return <DamagedMatch matchId={matchId} wireToken={credential.wireToken} />;
  if (session.closedInfo?.code === 'MATCH_SETTLING')
    return (
      <Notice
        tone="info"
        title="The Computer Is Fighting This Battle"
        className="mb-6"
        data-testid="coop-mission-settling"
      >
        <p>
          The host had it settled without playing. The result goes on the
          campaign by itself.
        </p>
        {campaignId && (
          <Link
            className={linkClass}
            href={`${campaignHref(campaignId)}/missions`}
          >
            Open missions
          </Link>
        )}
      </Notice>
    );
  const closedBy = session.closedInfo?.code;
  const signInEnded =
    closedBy === SIGN_IN_EXPIRED
      ? 'credential-expired'
      : closedBy === SIGN_IN_REFUSED
        ? 'credential-refused'
        : undefined;
  if (session.status === 'error' || signInEnded) {
    return (
      <CoopMissionRefusal
        message={REFUSAL_MESSAGES[signInEnded ?? 'unavailable']}
        campaignId={campaignId}
        missionId={missionId}
        onRetry={onRetry}
      />
    );
  }

  return (
    <section className="mb-6 space-y-4" data-testid="coop-mission-tactical">
      <ModeAvailabilityNotice mode="coop" />
      {!localSide && (
        <p className="text-text-theme-secondary text-sm">
          You are watching this battle as game master.
        </p>
      )}
      {rules && rules.kind !== 'unreadable' && (
        <BattleRulesSummary
          title="Rules Used in This Battle"
          chosen={rules.kind === 'recorded' ? rules.chosen : undefined}
          rules={rules.kind === 'recorded' ? rules.rules : undefined}
        />
      )}
      <NetworkedGameSurface
        compactAvailability
        mirrorSession={session.mirrorSession}
        mirrorEvents={session.mirrorEvents}
        seats={session.lobbyState?.seats ?? []}
        playerId={credential.playerId}
        hostPlayerId={hostPlayerId}
        verifiedLocalSide={localSide}
        spectator={!localSide}
        unitOwners={unitOwners}
        onTakeOver={(slotId) =>
          session.sendIntent({ kind: 'TakeOver', slotId })
        }
        onRevealUnit={
          localSide
            ? undefined
            : (unitId, detail, toSide) =>
                session.sendIntent({
                  kind: 'RevealUnit',
                  unitId,
                  detail,
                  toSide,
                })
        }
        // The surface offers it to a host who watches a hidden battle.
        rewindPoints={rewindPoints}
        onPreviewRewind={localSide ? undefined : onPreviewRewind}
        onConfirmRewind={localSide ? undefined : onConfirmRewind}
        status={session.status}
        pausedInfo={session.pausedInfo}
        closedInfo={session.closedInfo}
        onReconnect={session.reconnectNow}
        intentError={session.intentError}
        wentBackTo={session.wentBackTo}
        onClearIntentError={session.clearIntentError}
        onSendGameIntent={session.sendGameIntent}
        clientLifecycle={session.clientLifecycle}
        projectionSignal={session.projectionSignal}
        movementCapabilities={roster?.capabilities}
        playerAdapted={roster?.playerAdapted}
      />
      {session.clientLifecycle?.loadFailed && (
        <RejoinLinks campaignId={campaignId} missionId={null} />
      )}
    </section>
  );
}

function FinishedCoopMission({
  matchId,
  ...props
}: {
  readonly matchId: string | null | undefined;
  readonly campaignId: string | null;
  readonly missionId: string | null;
  readonly fetchImpl: typeof fetch;
}): ReactElement {
  useReloadFinishedEncounter(true, matchId);
  useRecordCoopMissionOutcome({ finished: true, ...props });
  return (
    <section className={panelClass} data-testid="coop-mission-completed">
      <p className="text-text-theme-secondary text-sm">
        This hosted mission has finished.
      </p>
    </section>
  );
}

/** Renders nothing for an encounter that is not a hosted co-op mission. */
export function CoopMissionTacticalPanel(
  props: ICoopMissionEntryInput,
): ReactElement | null {
  const { state, retry } = useCoopMissionEntry(props);
  // A battle that ended while this page was cut off is no longer run by the
  // server, but its record says how it ended. Read once for each battle, so an
  // answer that still calls it active cannot start this again.
  const reread = useRef<string | null>(null);
  const matchId = props.gameSessionId ?? null;
  const rereadOnce = useCallback(() => {
    if (reread.current === matchId) return;
    reread.current = matchId;
    retry();
  }, [matchId, retry]);
  const campaignId = props.routeCampaignId ?? props.encounterCampaignId ?? null;
  const missionId = props.routeMissionId;
  const { fetchImpl } = props.ports ?? DEFAULT_COOP_MISSION_ENTRY_PORTS;

  switch (state.kind) {
    case 'not-coop':
      return null;
    case 'checking':
      return (
        <LoadingState message="Verifying your seat in the hosted mission..." />
      );
    case 'refused':
      return (
        <CoopMissionRefusal
          message={REFUSAL_MESSAGES[state.reason]}
          campaignId={campaignId}
          missionId={missionId}
          onRetry={retry}
        />
      );
    case 'command-hq':
      return (
        <section className={panelClass} data-testid="coop-mission-command-hq">
          <p className="text-text-theme-secondary text-sm">
            You are commanding this mission from headquarters. Your teammates
            fight it on the map.
          </p>
          {campaignId && (
            <Link className={linkClass} href={campaignHref(campaignId)}>
              Open campaign command
            </Link>
          )}
        </section>
      );
    case 'completed':
      return (
        <FinishedCoopMission
          matchId={props.gameSessionId}
          campaignId={campaignId}
          missionId={missionId}
          fetchImpl={fetchImpl}
        />
      );
    case 'tactical':
      return (
        <CoopMissionTacticalSession
          matchId={state.matchId}
          credential={state.credential}
          hostPlayerId={state.hostPlayerId}
          localSide={state.localSide}
          unitOwners={state.unitOwners}
          campaignId={campaignId}
          missionId={missionId}
          onRetry={retry}
          onGone={rereadOnce}
          fetchImpl={fetchImpl}
        />
      );
  }
}
