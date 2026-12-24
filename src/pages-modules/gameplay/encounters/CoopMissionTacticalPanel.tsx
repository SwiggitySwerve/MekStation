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
import { useMemo, type ReactElement } from 'react';

import type { CoopMissionRefusalReason } from '@/lib/campaign/coop/coopMissionEntry';

import { BattleRulesSummary } from '@/components/gameplay/campaignRules/BattleRulesSummary';
import { readSoloReviewRules } from '@/components/gameplay/soloReview/soloReviewRules';
import { ModeAvailabilityNotice } from '@/components/multiplayer/ModeAvailabilityNotice';
import { NetworkedGameSurface } from '@/components/multiplayer/NetworkedGameSurface';
import { ReplayReloadRequired } from '@/components/multiplayer/ReplayReloadRequired';
import { Button } from '@/components/ui/Button';
import { useMultiplayerSession } from '@/hooks/useMultiplayerSession';
import { buildWsUrl } from '@/lib/multiplayer/client/playerToken';
import { useCoopAssignedCatalogUnits } from '@/pages-modules/multiplayer/coopAssignedCatalogUnits';
import { useHostedBattleRoster } from '@/pages-modules/multiplayer/useHostedMovementCapabilities';
import { GameStatus } from '@/types/gameplay/GameSessionInterfaces';

import {
  DEFAULT_COOP_MISSION_ENTRY_PORTS,
  useCoopMissionEntry,
  type ICoopMissionEntryInput,
  type ICoopMissionCredential,
} from './useCoopMissionEntry';
import { useRecordCoopMissionOutcome } from './useRecordCoopMissionOutcome';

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
    <section
      className={panelClass}
      data-testid="coop-mission-refusal"
      role="alert"
    >
      <h2 className="text-text-theme-primary text-sm font-semibold">
        Cannot join the hosted mission
      </h2>
      <p className="text-text-theme-secondary mt-2 text-sm">{message}</p>
      <RejoinLinks {...links} />
      {onRetry && (
        <Button className="mt-3" variant="secondary" onClick={onRetry}>
          Try again
        </Button>
      )}
    </section>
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
  fetchImpl,
}: IRejoinLinksProps & {
  readonly matchId: string;
  readonly credential: ICoopMissionCredential;
  readonly hostPlayerId: string;
  readonly localSide: Parameters<
    typeof NetworkedGameSurface
  >[0]['verifiedLocalSide'];
  readonly unitOwners: Parameters<typeof NetworkedGameSurface>[0]['unitOwners'];
  readonly onRetry: () => void;
  readonly fetchImpl: typeof fetch;
}): ReactElement {
  const auth = useMemo(
    () => ({ playerId: credential.playerId, token: credential.wireToken }),
    [credential.playerId, credential.wireToken],
  );
  const session = useMultiplayerSession(buildWsUrl(matchId), matchId, auth, {
    maxReconnectAttempts: 2,
  });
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
  useRecordCoopMissionOutcome({
    finished:
      session.mirrorSession?.currentState.status === GameStatus.Completed,
    campaignId,
    missionId,
    fetchImpl,
  });

  if (session.status === 'reload-required') return <ReplayReloadRequired />;
  if (
    session.status === 'error' ||
    session.closedInfo?.code === 'RECONNECT_LIMIT'
  ) {
    return (
      <CoopMissionRefusal
        message={REFUSAL_MESSAGES.unavailable}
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
          title="Rules used in this battle"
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
        status={session.status}
        pausedInfo={session.pausedInfo}
        closedInfo={session.closedInfo}
        intentError={session.intentError}
        onClearIntentError={session.clearIntentError}
        onSendGameIntent={session.sendGameIntent}
        clientLifecycle={session.clientLifecycle}
        projectionSignal={session.projectionSignal}
        movementCapabilities={roster?.capabilities}
        playerAdapted={roster?.playerAdapted}
      />
    </section>
  );
}

function FinishedCoopMission(props: {
  readonly campaignId: string | null;
  readonly missionId: string | null;
  readonly fetchImpl: typeof fetch;
}): ReactElement {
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
  const campaignId = props.routeCampaignId ?? props.encounterCampaignId ?? null;
  const missionId = props.routeMissionId;
  const { fetchImpl } = props.ports ?? DEFAULT_COOP_MISSION_ENTRY_PORTS;

  switch (state.kind) {
    case 'not-coop':
      return null;
    case 'checking':
      return (
        <section className={panelClass} role="status">
          <p className="text-text-theme-secondary text-sm">
            Verifying your seat in the hosted mission...
          </p>
        </section>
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
          fetchImpl={fetchImpl}
        />
      );
  }
}
