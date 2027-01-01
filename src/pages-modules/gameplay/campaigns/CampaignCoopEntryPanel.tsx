import Link from 'next/link';
import { useRouter } from 'next/router';
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { CampaignStartField } from '@/components/campaign/CampaignStartField';
import { ModeAvailabilityNotice } from '@/components/multiplayer/ModeAvailabilityNotice';
import { toast } from '@/components/shared/Toast';
import { Button, Dialog, Input } from '@/components/ui';
import { DeviceName } from '@/components/vault/DeviceName';
import { storeCoopCampaignToken } from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { createCoopCampaignMatch } from '@/lib/campaign/coop/createCoopCampaignMatch';
import {
  type IMintedCoopCredential,
  rememberCoopCredential,
} from '@/lib/campaign/coop/localSeatCredentialStore';
import { campaignRecordTag } from '@/lib/campaign/persistence/campaignRecordTag';
import { applyPreset } from '@/lib/campaign/presetService';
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
import { brokenRequest } from '@/utils/loadJson';
import { logger } from '@/utils/logger';

import {
  type CoopCreationEvent,
  nextCoopCreation,
  NO_COOP_CREATION,
} from './coopCreation';
import { CoopCreationNotice } from './CoopCreationNotice';
import { CoopPreviewLimits } from './CoopPreviewLimits';
import {
  DEFAULT_COOP_FACTION_ID,
  defaultCoopCampaignName,
} from './joinCoopCampaign';
import { JoinCoopDialog } from './JoinCoopDialog';
import { LocalSeatOperatorPanel } from './LocalSeatOperatorPanel';
import { useNextStepFocus } from './useNextStepFocus';
import { isVaultIdentityRequired, VaultSetupLink } from './VaultSetupLink';

const DEFAULT_COOP_PRESET = CampaignPreset.STANDARD;

/** The save succeeded, but the player moved on before the room was attached. */
function tellCampaignSaved(): void {
  toast({
    variant: 'warning',
    message: 'Your new campaign was saved. Open it to start a co-op session.',
  });
}

/** The reason of a failed creation. A browser's own words go to the log only. */
function creationFailure(error: unknown, created: boolean): string {
  if (
    error instanceof Error &&
    !(error instanceof TypeError || error instanceof SyntaxError)
  )
    return error.message;
  return created
    ? 'The co-op campaign was created, but its session could not be confirmed.'
    : brokenRequest('The co-op campaign could not be created');
}

export function CampaignCoopEntryPanel({
  onCleanupOwed,
}: {
  /** Whether removing an unfinished campaign is the page's next step. */
  readonly onCleanupOwed?: (owed: boolean) => void;
}): React.ReactElement {
  const router = useRouter();
  const store = useCampaignStore();

  const asksPassword = useAsksPassword() === true;
  const [startDate, setStartDate] = useState(DEFAULT_CAMPAIGN_START);
  const [joinOpen, setJoinOpen] = useState(false);
  const createPasswordRef = useRef<HTMLInputElement>(null);
  const [creation, tellCreation] = useReducer(
    nextCoopCreation,
    NO_COOP_CREATION,
  );
  const createCoopBusy =
    creation.step === 'creating' || creation.step === 'cleaning';
  const cleansUp =
    creation.step === 'cleanup-owed' || creation.step === 'cleaning';
  const nextStepRef = useNextStepFocus(`${creation.step} ${creation.open}`);
  useEffect(() => onCleanupOwed?.(cleansUp), [cleansUp, onCleanupOwed]);
  const [coopTokenState, setCoopTokenState] =
    useState<IMintedCoopCredential | null>(null);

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
        throw new Error('The new campaign could not be prepared.');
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
          persisted.status === 'error' && !persisted.temporary
            ? persisted.errorMessage
            : brokenRequest('The new campaign could not be saved'),
        );
      }
      if (
        persisted.record.campaignId !== campaignId ||
        persisted.record.campaignId === previousCampaignState.campaign?.id
      ) {
        throw new Error(
          'The server confirmed another campaign instead of the new one.',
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
        throw new Error('The server gave no room code for the new campaign.');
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
      const navigated = await router
        .push(`/gameplay/campaigns/${campaignId}`)
        .catch((error: unknown) => {
          logger.warn('The created co-op campaign was not opened', { error });
          return false;
        });
      if (navigated === false)
        throw new Error('The co-op campaign was created, but did not open.');
    } catch (e) {
      logger.warn(
        owedCleanup
          ? 'An unfinished co-op campaign was not removed'
          : 'A co-op campaign was not created',
        { campaignId: createdCampaignId, error: e },
      );
      let cleanup: (() => Promise<void>) | undefined;
      if (cleanupAttempt && !roomAcknowledged) {
        try {
          await cleanupAttempt();
        } catch (error: unknown) {
          cleanup = cleanupAttempt;
          logger.warn('An unfinished co-op campaign was not removed', {
            campaignId: createdCampaignId,
            error,
          });
        }
      }
      outcome = {
        type: 'failed',
        problem: {
          message: creationFailure(e, roomAcknowledged),
          needsIdentity: isVaultIdentityRequired(e),
        },
        cleanup,
        campaignId: (roomAcknowledged && createdCampaignId) || undefined,
      };
    } finally {
      tellCreation(outcome);
    }
  }, [coopTokenState, creation, router, startDate, store]);

  const handleCloseCreateCoop = () => tellCreation({ type: 'close' });

  const removeLabel =
    creation.step === 'cleaning' ? 'Removing…' : 'Remove Unfinished Campaign';
  const created = creation.step === 'created';
  // In the dialog while it is open; what is left to do stays on the page after it.
  const createOutcome = (
    <CoopCreationNotice
      creation={creation}
      identityHelp={<VaultSetupLink />}
      openRef={nextStepRef}
      removeButton={
        !creation.open && (
          <Button
            ref={nextStepRef}
            variant="primary"
            className="w-full"
            onClick={() => void handleCreateCoopCampaign()}
            data-testid="create-coop-cleanup-btn"
            disabled={createCoopBusy}
          >
            {removeLabel}
          </Button>
        )
      }
    />
  );

  return (
    <>
      <CampaignPanel
        title="Play Together"
        actions={<ModeAvailabilityNotice mode="coop" compact />}
      >
        {/* What is left to do comes first, and says why Create Co-op is off. */}
        {!creation.open && creation.step !== 'idle' && (
          <div id="create-coop-outcome" className="mb-4 space-y-3">
            {createOutcome}
          </div>
        )}
        {/* Not named like a campaign: the list beside it has some called that. */}
        <CoopPreviewLimits title="While Playing Co-op" quiet />
        {/* Two choices of one size. What each needs is in its dialog. */}
        <div className="mt-4 grid grid-cols-2 gap-2 sm:max-w-80">
          <Button
            variant="secondary"
            ref={
              creation.step === 'idle' && !creation.open
                ? nextStepRef
                : undefined
            }
            onClick={() => tellCreation({ type: 'open' })}
            data-testid="create-coop-campaign-btn"
            disabled={creation.step !== 'idle'}
            aria-describedby={
              creation.step === 'idle' ? undefined : 'create-coop-outcome'
            }
          >
            Create Co-op
          </Button>
          <Button
            variant="secondary"
            onClick={() => setJoinOpen(true)}
            data-testid="join-coop-campaign-btn"
          >
            Join Co-op
          </Button>
        </div>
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
              ref={creation.open && !created ? nextStepRef : undefined}
              variant="primary"
              onClick={() => {
                void handleCreateCoopCampaign();
              }}
              data-testid="create-coop-submit-btn"
              disabled={
                createCoopBusy ||
                created ||
                // The date is not on the screen while a campaign is to be removed.
                (!cleansUp &&
                  campaignStartProblem(startDate, DEFAULT_COOP_FACTION_ID) !==
                    null)
              }
            >
              {cleansUp
                ? removeLabel
                : creation.step === 'creating'
                  ? 'Creating Co-op...'
                  : 'Create Campaign'}
            </Button>
          </>
        }
      >
        {/* Nothing here helps to remove a campaign; it returns afterwards. */}
        {!cleansUp && (
          <>
            <CoopPreviewLimits />
            <div className="space-y-2">
              <CampaignStartField
                value={startDate}
                onChange={setStartDate}
                asList
              />
              <p className="text-text-theme-secondary text-sm">
                Starts with the Mercenary faction, standard campaign options,
                and an empty roster. You can change the options later.
              </p>
            </div>
          </>
        )}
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
        {creation.open && createOutcome}
      </Dialog>

      {joinOpen && <JoinCoopDialog onClose={() => setJoinOpen(false)} />}
    </>
  );
}
