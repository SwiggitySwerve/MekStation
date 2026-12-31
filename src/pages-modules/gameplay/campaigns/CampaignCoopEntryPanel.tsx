import Link from 'next/link';
import { useRouter } from 'next/router';
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { CampaignStartField } from '@/components/campaign/CampaignStartField';
import { ModeAvailabilityNotice } from '@/components/multiplayer/ModeAvailabilityNotice';
import { toast } from '@/components/shared/Toast';
import { Button, Dialog, Input, Notice } from '@/components/ui';
import { DeviceName } from '@/components/vault/DeviceName';
import { storeCoopCampaignToken } from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { createCoopCampaignMatch } from '@/lib/campaign/coop/createCoopCampaignMatch';
import {
  type CoopCredentialChoice,
  type IMintedCoopCredential,
  LocalSeatRequestError,
  readCoopCredentialChoice,
  rememberCoopCredential,
} from '@/lib/campaign/coop/localSeatCredentialStore';
import { campaignRecordTag } from '@/lib/campaign/persistence/campaignRecordTag';
import { applyPreset } from '@/lib/campaign/presetService';
import { parseRoomCode } from '@/lib/p2p/roomCodes';
import { whileOpen } from '@/stores/campaign/campaignVisit';
import {
  canUndoCampaignCreation,
  forgetUnsavedCopy,
} from '@/stores/campaign/campaignWindowCopies';
import {
  checkRoomAttachment,
  endUnattachedCoopSession,
  signInToCoop,
} from '@/stores/campaign/coopSessionActions';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import { useAsksPassword } from '@/stores/useIdentityStore';
import { CampaignPreset } from '@/types/campaign/CampaignPreset';
import {
  campaignDateFrom,
  campaignStartProblem,
  DEFAULT_CAMPAIGN_START,
} from '@/types/campaign/campaignStart';
import { createHostCoopSession } from '@/types/campaign/CoopSession';

import { LocalSeatCredentialPanel } from '../../../components/campaign/coop/LocalSeatCredentialPanel';
import {
  type CoopCreationEvent,
  nextCoopCreation,
  NO_COOP_CREATION,
} from './coopCreation';
import { CoopPreviewLimits } from './CoopPreviewLimits';
import {
  DEFAULT_COOP_FACTION_ID,
  defaultCoopCampaignName,
  joinCoopCampaign,
} from './joinCoopCampaign';
import { LocalSeatOperatorPanel } from './LocalSeatOperatorPanel';

const DEFAULT_COOP_PRESET = CampaignPreset.STANDARD;

type CoopErrorKind = 'vault-identity' | 'generic';

/** The save succeeded, but the player moved on before the room was attached. */
function tellCampaignSaved(): void {
  toast({
    variant: 'warning',
    message: 'Your new campaign was saved. Open it to start a co-op session.',
  });
}

function isVaultIdentityRequired(error: unknown): boolean {
  return (
    error instanceof LocalSeatRequestError &&
    error.code === 'OPERATOR_IDENTITY_REQUIRED'
  );
}

export function CampaignCoopEntryPanel(): React.ReactElement {
  const router = useRouter();
  const store = useCampaignStore();

  const asksPassword = useAsksPassword() === true;
  const [joinChoice, setJoinChoice] = useState<CoopCredentialChoice>('primary');
  const [startDate, setStartDate] = useState(DEFAULT_CAMPAIGN_START);
  const [joinOpen, setJoinOpen] = useState(false);
  const [joinCode, setJoinCode] = useState('');
  const joinPasswordRef = useRef<HTMLInputElement>(null);
  const joinCodeRef = useRef<HTMLInputElement>(null);
  const [joinBusy, setJoinBusy] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [joinErrorKind, setJoinErrorKind] = useState<CoopErrorKind | null>(
    null,
  );
  const createPasswordRef = useRef<HTMLInputElement>(null);
  const [creation, tellCreation] = useReducer(
    nextCoopCreation,
    NO_COOP_CREATION,
  );
  const createCoopBusy =
    creation.step === 'creating' || creation.step === 'cleaning';
  const cleansUp =
    creation.step === 'cleanup-owed' || creation.step === 'cleaning';
  const [coopTokenState, setCoopTokenState] =
    useState<IMintedCoopCredential | null>(null);
  const joinAttempt = useRef<AbortController | null>(null);
  useEffect(() => () => joinAttempt.current?.abort(), []);

  const handleCreateCoopCampaign = useCallback(async () => {
    if (nextCoopCreation(creation, { type: 'submit' }) === creation) return;
    const owedCleanup =
      creation.step === 'cleanup-owed' ? creation.cleanup : undefined;
    const password = createPasswordRef.current?.value ?? '';
    if (createPasswordRef.current) createPasswordRef.current.value = '';
    tellCreation({ type: 'submit' });
    let outcome: CoopCreationEvent = { type: 'settled' };
    let cleanupAttempt: (() => Promise<void>) | null = null;
    let createdCampaignId: string | null = null;
    let savedTag: string | null = null;
    let changedElsewhere = false;
    let roomAcknowledged = false;
    try {
      if (owedCleanup) return await owedCleanup();
      let auth = coopTokenState;
      if (!auth) {
        const stillHere = whileOpen();
        auth = await signInToCoop(
          'primary',
          password,
          'Enter your vault password to host co-op.',
        );
        if (!stillHere()) return;
        setCoopTokenState(auth);
      }

      const previousCampaignState = store.getState();
      const previousPersistenceState = useCampaignPersistenceStore.getState();
      const campaignId = previousCampaignState.createCampaign(
        'Co-op Campaign',
        DEFAULT_COOP_FACTION_ID,
        applyPreset(DEFAULT_COOP_PRESET, DEFAULT_COOP_FACTION_ID),
        {
          preset: DEFAULT_COOP_PRESET,
          startDate: campaignDateFrom(startDate),
        },
      );
      createdCampaignId = campaignId;
      const isOpen = whileOpen();
      const { editSeq } = useCampaignPersistenceStore.getState();
      const canUndoCreation = () =>
        !changedElsewhere &&
        isOpen() &&
        store.getState().getCampaign()?.id === campaignId &&
        useCampaignPersistenceStore.getState().editSeq === editSeq &&
        canUndoCampaignCreation(campaignId);
      cleanupAttempt = async () => {
        // A later visit owns its changes, even if it opened this very campaign,
        // and so does another device that saved it since.
        if (!canUndoCreation()) {
          if (savedTag !== null) tellCampaignSaved();
          return;
        }
        if (savedTag !== null) {
          const response = await fetch(
            `/api/campaigns/${encodeURIComponent(campaignId)}`,
            { method: 'DELETE', headers: { 'If-Match': savedTag } },
          );
          if (response.status === 412) return tellCampaignSaved();
          if (!response.ok && response.status !== 404) {
            throw new Error(
              `MekStation answered with error ${response.status}`,
            );
          }
          savedTag = null;
          if (!canUndoCreation()) return;
        }
        useCampaignPersistenceStore.getState().reset();
        store.setState(previousCampaignState);
        useCampaignPersistenceStore
          .getState()
          .restoreAfterFailedCreation(previousPersistenceState);
        // Taken back, not left: no copy of it is to come back.
        forgetUnsavedCopy(campaignId);
      };
      const createdCampaign = store.getState().getCampaign();
      if (!createdCampaign) {
        throw new Error('Failed to create the host campaign snapshot');
      }
      // Per campaign-authority "Creation lands in the server store
      // immediately": the host campaign must exist server-side before the
      // match references it and before the lobby acknowledges creation -
      // the debounced autosave is not a creation guarantee.
      const persisted = await useCampaignPersistenceStore
        .getState()
        .saveCampaign();
      if (persisted.status !== 'saved') {
        throw new Error(
          persisted.status === 'error'
            ? persisted.errorMessage
            : 'Failed to persist the host campaign to the server',
        );
      }
      if (
        persisted.record.campaignId !== campaignId ||
        persisted.record.campaignId === previousCampaignState.campaign?.id
      ) {
        throw new Error(
          'The save acknowledgement did not identify the new campaign',
        );
      }
      savedTag = campaignRecordTag(JSON.stringify(persisted.record));
      // This save wrote version one. When its answer was lost, the record can
      // be a later one, which is not this attempt's to delete.
      changedElsewhere = persisted.record.version > 1;
      if (!isOpen()) return tellCampaignSaved();
      const roster = useCampaignRosterStore.getState();
      const { matchId, roomCode } = await createCoopCampaignMatch(
        createdCampaign,
        roster.campaignId === campaignId ? roster.units : [],
        auth,
      );
      roomAcknowledged = typeof matchId === 'string' && matchId.length > 0;
      if (!roomCode) {
        throw new Error("Server didn't return a co-op room code");
      }
      if (!isOpen()) {
        await endUnattachedCoopSession(matchId, auth.wireToken);
        return tellCampaignSaved();
      }
      storeCoopCampaignToken({
        matchId,
        playerId: auth.token.playerId,
        wireToken: auth.wireToken,
        displayName: auth.displayName,
      });
      rememberCoopCredential(matchId, 'primary', auth.token.playerId);
      // The room names a campaign that still has the name it was created with.
      // Another device can have chosen one since the first save.
      const unnamed =
        store.getState().getCampaign()?.name === createdCampaign.name;
      const attached = await store.getState().updateCampaign({
        ...(unnamed && { name: defaultCoopCampaignName(roomCode) }),
        coopSession: createHostCoopSession(roomCode, matchId),
      });
      if (attached?.unconfirmed) await checkRoomAttachment(campaignId, matchId);
      // Any other failure can hide a stored save, so the room stays. After a
      // refusal the server ends it, unless it is in use or the campaign names it.
      if (attached?.isConflict || attached?.refusalCode !== undefined) {
        await endUnattachedCoopSession(matchId, auth.wireToken);
        if (!isOpen()) return tellCampaignSaved();
        throw new Error(
          'The campaign could not be saved with its new session.',
        );
      }
      if (!isOpen()) return;
      const navigated = await router.push(`/gameplay/campaigns/${campaignId}`);
      if (navigated === false)
        throw new Error('Could not open the created co-op campaign');
    } catch (e) {
      let message = e instanceof Error ? e.message : 'Unknown error';
      let cleanup: (() => Promise<void>) | undefined;
      if (owedCleanup) {
        message = `Cleanup failed: ${message}. Retry cleanup before creating another campaign.`;
      } else if (cleanupAttempt && !roomAcknowledged) {
        try {
          await cleanupAttempt();
        } catch (cleanupError: unknown) {
          cleanup = cleanupAttempt;
          message += ` Cleanup failed: ${cleanupError instanceof Error ? cleanupError.message : 'Unknown error'}. Retry cleanup before creating another campaign.`;
        }
      }
      outcome = {
        type: 'failed',
        problem: { message, needsIdentity: isVaultIdentityRequired(e) },
        cleanup,
        campaignId: (roomAcknowledged && createdCampaignId) || undefined,
      };
    } finally {
      tellCreation(outcome);
    }
  }, [coopTokenState, creation, router, startDate, store]);

  const handleCloseJoinCoop = useCallback(() => {
    setJoinOpen(false);
    setJoinCode('');
    if (joinPasswordRef.current) joinPasswordRef.current.value = '';
    setJoinError(null);
    setJoinErrorKind(null);
  }, []);

  const handleCloseCreateCoop = () => tellCreation({ type: 'close' });

  const handleOpenJoinCoop = useCallback(() => {
    // Opens on the same empty form that closing leaves behind.
    handleCloseJoinCoop();
    setJoinOpen(true);
  }, [handleCloseJoinCoop]);

  // After the dialog frame has put focus on its first control.
  useEffect(() => {
    if (joinOpen) joinCodeRef.current?.focus();
  }, [joinOpen]);

  const handleSubmitJoinCoop = useCallback(async () => {
    const password = joinPasswordRef.current?.value ?? '';
    if (joinPasswordRef.current) joinPasswordRef.current.value = '';
    const parsed = parseRoomCode(joinCode);
    if (!parsed) {
      setJoinError(
        'Enter a 6-character room code (letters and numbers, no I/O/0/1)',
      );
      setJoinErrorKind('generic');
      return;
    }
    setJoinBusy(true);
    setJoinError(null);
    setJoinErrorKind(null);
    const attempt = (joinAttempt.current = new AbortController());
    const roomCode = parsed;
    try {
      const choice = readCoopCredentialChoice();
      const auth = await signInToCoop(
        choice,
        password,
        'Enter the password for your selected credential to join co-op.',
      );
      const id = await joinCoopCampaign({
        store,
        roomCode,
        auth,
        signal: attempt.signal,
        onSeated: (matchId) =>
          rememberCoopCredential(matchId, choice, auth.token.playerId),
      });
      // Somebody who left the page meanwhile stays where they went.
      if (attempt.signal.aborted) return;
      setJoinOpen(false);
      router.push(`/gameplay/campaigns/${id}`);
    } catch (e) {
      if (attempt.signal.aborted) return;
      setJoinError(e instanceof Error ? e.message : 'Unknown error');
      setJoinErrorKind(
        isVaultIdentityRequired(e) ? 'vault-identity' : 'generic',
      );
    } finally {
      setJoinBusy(false);
    }
  }, [joinCode, router, store]);

  const vaultSetupLink = (
    <>
      {' '}
      <Link
        prefetch={false}
        href="/settings#vault"
        className="font-normal underline underline-offset-2"
      >
        Set up your vault identity in Settings
      </Link>
    </>
  );

  // In the dialog while it is open; what is left to do stays on the page after it.
  const createProblem = 'problem' in creation ? creation.problem : undefined;
  const createOutcome = createProblem && (
    <>
      <Notice tone="warning" data-testid="create-coop-unavailable">
        {createProblem.message}
        {createProblem.needsIdentity && vaultSetupLink}
      </Notice>
      {creation.step === 'created' && (
        <Link
          prefetch={false}
          href={`/gameplay/campaigns/${creation.campaignId}`}
          className="inline-block text-sm font-normal text-sky-300 underline underline-offset-2"
        >
          Open created co-op campaign
        </Link>
      )}
    </>
  );

  return (
    <>
      <CampaignPanel
        title="Play Together"
        actions={<ModeAvailabilityNotice mode="coop" compact />}
      >
        {/* Not named like a campaign: the list beside it has some called that. */}
        <CoopPreviewLimits title="While Playing Co-op" quiet />
        {/* Two choices of one size. What each needs is in its dialog. */}
        <div className="mt-4 grid grid-cols-2 gap-2 sm:max-w-80">
          <Button
            variant="secondary"
            onClick={() => {
              if (cleansUp) void handleCreateCoopCampaign();
              else tellCreation({ type: 'open' });
            }}
            data-testid="create-coop-campaign-btn"
            disabled={createCoopBusy || creation.step === 'created'}
          >
            {cleansUp ? 'Retry Cleanup' : 'Create Co-op'}
          </Button>
          <Button
            variant="secondary"
            onClick={handleOpenJoinCoop}
            data-testid="join-coop-campaign-btn"
          >
            Join Co-op
          </Button>
        </div>
        {!creation.open && createOutcome && (
          <div className="mt-3 space-y-3">{createOutcome}</div>
        )}

        {!asksPassword && (
          <DeviceName
            className="mt-3"
            onRenamed={() => setCoopTokenState(null)}
          />
        )}
        <LocalSeatOperatorPanel />
      </CampaignPanel>

      <Dialog
        isOpen={creation.open}
        onClose={handleCloseCreateCoop}
        title="Create Co-op Campaign"
        preventClose={createCoopBusy}
        className="max-w-md"
        data-testid="create-coop-dialog"
        footer={
          <>
            <Button
              variant="ghost"
              onClick={handleCloseCreateCoop}
              data-testid="create-coop-cancel-btn"
              disabled={createCoopBusy}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                void handleCreateCoopCampaign();
              }}
              data-testid="create-coop-submit-btn"
              disabled={
                createCoopBusy ||
                creation.step === 'created' ||
                campaignStartProblem(startDate, DEFAULT_COOP_FACTION_ID) !==
                  null
              }
            >
              {creation.step === 'creating'
                ? 'Creating Co-op...'
                : cleansUp
                  ? 'Retry Cleanup'
                  : 'Create Campaign'}
            </Button>
          </>
        }
      >
        <CoopPreviewLimits />
        <div className="space-y-2">
          <CampaignStartField
            value={startDate}
            onChange={setStartDate}
            asList
          />
          <p className="text-text-theme-secondary text-sm">
            Starts with the Mercenary faction, standard campaign options, and an
            empty roster. You can change the options later.
          </p>
        </div>
        {asksPassword && !coopTokenState && (
          <Input
            label="Vault Password"
            // As large as the explanation above it. No way out while creating.
            description={
              <span className="text-sm">
                Signs you in as the host. You set it in{' '}
                {createCoopBusy ? (
                  'Settings'
                ) : (
                  <Link
                    prefetch={false}
                    href="/settings#vault"
                    className="text-sky-400 underline underline-offset-2"
                  >
                    Settings
                  </Link>
                )}
                .
              </span>
            }
            variant="compact"
            id="create-coop-password"
            data-testid="create-coop-password-input"
            type="password"
            ref={createPasswordRef}
            autoComplete="current-password"
            disabled={createCoopBusy}
          />
        )}
        {createOutcome}
      </Dialog>

      <Dialog
        isOpen={joinOpen}
        onClose={handleCloseJoinCoop}
        title="Join Co-op Campaign"
        preventClose={joinBusy}
        className="max-w-md"
        data-testid="join-coop-dialog"
        footer={
          <>
            <Button
              variant="ghost"
              onClick={handleCloseJoinCoop}
              data-testid="join-coop-cancel-btn"
              disabled={joinBusy}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                void handleSubmitJoinCoop();
              }}
              data-testid="join-coop-submit-btn"
              disabled={joinBusy || joinCode.length === 0}
              aria-describedby="join-coop-room-code-hint"
            >
              {joinBusy ? 'Joining...' : 'Join'}
            </Button>
          </>
        }
      >
        <CoopPreviewLimits />
        <p
          id="join-coop-room-code-hint"
          className="text-text-theme-secondary text-sm"
        >
          Enter the 6-character room code of a campaign hosted on this computer.
          For one on a friend’s computer, use Join a Friend at Home on the
          Multiplayer page.
        </p>
        <Input
          label="Room Code"
          id="join-coop-room-code"
          data-testid="join-coop-room-code-input"
          type="text"
          ref={joinCodeRef}
          value={joinCode}
          onChange={(e) => setJoinCode(e.target.value)}
          placeholder="ABC-DEF"
          disabled={joinBusy}
          className="text-card font-mono tracking-widest uppercase"
        />
        <LocalSeatCredentialPanel onChoice={setJoinChoice} />
        {(asksPassword || joinChoice !== 'primary') && (
          <Input
            label="Selected Co-op Credential Password"
            id="join-coop-password"
            data-testid="join-coop-password-input"
            type="password"
            ref={joinPasswordRef}
            autoComplete="current-password"
            disabled={joinBusy}
          />
        )}
        {joinError && (
          <Notice data-testid="join-coop-error">
            {joinError}
            {joinErrorKind === 'vault-identity' && vaultSetupLink}
          </Notice>
        )}
      </Dialog>
    </>
  );
}
