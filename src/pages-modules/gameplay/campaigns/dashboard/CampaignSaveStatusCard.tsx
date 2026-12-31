/**
 * Campaign save-status card
 *
 * Surfaces campaign persistence metadata on the dashboard — the
 * last-saved timestamp, the save-state, and a manual "Save Now" action
 * that issues an immediate `PUT` bypassing the auto-save debounce
 * (tasks 5.2). When the save-state is `conflict` it reports the server's
 * typed refusal and offers the one safe recovery: take the server's
 * version. Keep-local was removed with umbrella 8.3 - it re-sent the
 * same stale envelope at the server's version, which is an overwrite of
 * whoever committed in between, not a resolution.
 *
 * A write the server REFUSES for want of the host's co-op sign-in (a window
 * without the session token, or an expired one) is not a conflict and not
 * an offline failure: the server's reason is shown and the unsaved changes
 * are kept, so it never reads "playing offline; changes are kept locally".
 *
 * The badge is ONE derived state (`describeSaveState`): unsaved edits outrank
 * `saved`, a failed or refused save reads "Save failed", and a copy recovered
 * from an earlier document reads "Recovered unsaved changes".
 *
 * A held conflict can be a newer record or mismatched payment histories at
 * the same revision. Keep the edits visible until the player chooses. They
 * can download the local data before confirming replacement. A launch resync
 * must never bypass that choice. Read-only campaigns cannot take the record.
 *
 * It also surfaces a LAUNCH conflict (umbrella 10.3): a launch the
 * authority refused because the campaign moved under this client. It
 * shares this card because it is the same question - "your view is
 * stale" - but it is deliberately a separate block with a separate
 * action. A save conflict has two versions and the user must choose;
 * a stale head has one action, "Resync to Current" (`resyncToServer`),
 * which saves unsaved edits and then reloads the server's record.
 * Offering "Keep My Version" for a branch head would invite insisting
 * on a world that no longer exists.
 */

import React, { useCallback, useState, useSyncExternalStore } from 'react';
import { useStore } from 'zustand';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import {
  CAMPAIGN_SAVE_CARD_ID,
  describeSaveState,
} from '@/components/campaign/campaignSaveStatus';
import { isElectron } from '@/components/settings/useElectron';
import { AppIcon, Badge, Button, Notice } from '@/components/ui';
import {
  isLifecycleRefusalCode,
  LIFECYCLE_UNSUPPORTED_CODE,
} from '@/lib/campaign/persistence/lifecycleReaderGate';
import {
  dismissOutdatedTabNotice,
  getOutdatedTabNotices,
  subscribeOutdatedTabNotices,
} from '@/lib/campaign/persistence/lifecycleStorage';
import { isPendingWriteConflict } from '@/stores/campaign/campaignSaveState';
import {
  CAMPAIGN_BLOCKED,
  useCampaignPersistenceStore,
} from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';

import { pendingSaveAction } from './CampaignDashboardPage.utils';
import {
  ConflictResolution,
  PendingWriteConflictDetail,
} from './SaveConflictDetail';

/** Format an ISO timestamp for display, or a fallback when never saved. */
function formatLastSaved(lastSavedAt: string | null): string {
  if (!lastSavedAt) {
    return 'Never saved';
  }
  const date = new Date(lastSavedAt);
  if (Number.isNaN(date.getTime())) {
    return 'Never saved';
  }
  return date.toLocaleString();
}

function LocalCampaignName() {
  const name = useStore(useCampaignStore(), (s) => s.campaign?.name);
  return (
    <span className="[overflow-wrap:anywhere]">
      Name in this browser · {name}
    </span>
  );
}

export function CampaignSaveStatusCard({
  readOnly = false,
  reloadPage = () => window.location.reload(),
  onResynced,
}: {
  readonly readOnly?: boolean;
  /** Reloads the page to pick up a newer build; injectable for tests. */
  readonly reloadPage?: () => void;
  /** Runs once a resync loaded the server's campaign. */
  readonly onResynced?: () => void;
} = {}): React.ReactElement {
  const saveState = useCampaignPersistenceStore((s) => s.saveState);
  const coop = useStore(
    useCampaignStore(),
    (s) => s.campaign?.coopSession?.mode,
  );
  const dirty = useCampaignPersistenceStore((s) => s.dirty);
  const recoveredPendingWrite = useCampaignPersistenceStore(
    (s) => s.recoveredPendingWrite,
  );
  const flushSkip = useCampaignPersistenceStore((s) => s.flushSkip);
  const conflictServerRecord = useCampaignPersistenceStore(
    (s) => s.conflictServerRecord,
  );
  const metadata = useCampaignPersistenceStore((s) => s.metadata);
  const errorMessage = useCampaignPersistenceStore((s) => s.errorMessage);
  const saveCampaign = useCampaignPersistenceStore((s) => s.saveCampaign);
  const saveConflict = useCampaignPersistenceStore((s) => s.saveConflict);
  const saveRefusal = useCampaignPersistenceStore((s) => s.saveRefusal);
  const retriesFailedSave = useCampaignPersistenceStore(
    (s) => s.retriesFailedSave,
  );
  const resolveConflictTakeServer = useCampaignPersistenceStore(
    (s) => s.resolveConflictTakeServer,
  );
  const resyncToServer = useCampaignPersistenceStore((s) => s.resyncToServer);
  const launchConflict = useCampaignPersistenceStore((s) => s.launchConflict);
  const clearLaunchConflict = useCampaignPersistenceStore(
    (s) => s.clearLaunchConflict,
  );

  const handleTakeServer = useCallback(() => {
    void resolveConflictTakeServer();
  }, [resolveConflictTakeServer]);

  // A new load or save has different metadata, even at the same version.
  const [serverSaveLoaded, setServerSaveLoaded] = useState<
    typeof metadata | null
  >(null);
  const acknowledgeServerSave = () =>
    setServerSaveLoaded(useCampaignPersistenceStore.getState().metadata);
  const [resyncing, setResyncing] = useState(false);
  // The refusal the last resync failed for; a later refusal starts clean.
  const [failedFor, setFailedFor] = useState<typeof launchConflict>(null);

  // The launch banner is cleared only when the resync reports success. The
  // button is disabled while it runs, so a second click starts nothing.
  const handleResyncLaunch = useCallback(() => {
    setResyncing(true);
    setFailedFor(null);
    void resyncToServer()
      .then((adopted) => {
        if (!adopted) {
          setFailedFor(launchConflict);
          return;
        }
        clearLaunchConflict();
        onResynced?.();
      })
      .finally(() => setResyncing(false));
  }, [clearLaunchConflict, launchConflict, onResynced, resyncToServer]);

  const status = describeSaveState(
    {
      saveState,
      dirty,
      recoveredPendingWrite,
      saveConflict,
    },
    readOnly,
  );
  const heldEdits = readOnly ? status.unsentDetail : undefined;
  const nextSave = !readOnly && pendingSaveAction(coop, { dirty, saveState });
  const hostNeedsSave = nextSave === 'manual';
  const saveButton = (
    <Button
      variant={hostNeedsSave ? 'primary' : 'secondary'}
      className={hostNeedsSave ? 'max-sm:ml-auto' : undefined}
      onClick={() => void saveCampaign()}
      disabled={saveState === 'saving'}
      data-testid="campaign-save-now-btn"
    >
      {saveState === 'saving' ? 'Saving…' : 'Save Now'}
    </Button>
  );
  const pendingWriteConflict = isPendingWriteConflict({
    saveState,
    saveConflict,
  });
  // The contract-rules reader gate (S1b): this copy of MekStation cannot take
  // the campaign. Neither Save Now nor a retry can succeed, so neither shows.
  const rulesRefusal =
    saveState === 'error' &&
    saveRefusal !== null &&
    isLifecycleRefusalCode(saveRefusal.code)
      ? saveRefusal
      : null;
  // A reload in the desktop shell serves the same embedded build, so it
  // updates nothing there: the sentence says to update the app, no button.
  const canReload =
    rulesRefusal?.code === LIFECYCLE_UNSUPPORTED_CODE && !isElectron();
  const outdatedTabNotices = useSyncExternalStore(
    subscribeOutdatedTabNotices,
    getOutdatedTabNotices,
    getOutdatedTabNotices,
  );

  return (
    <CampaignPanel
      className="mb-6"
      data-testid="campaign-save-status-card"
      title="Campaign Save"
      headingId={CAMPAIGN_SAVE_CARD_ID}
      note={heldEdits && <LocalCampaignName />}
      footer={
        heldEdits && (
          <a
            href="#campaign-repair"
            className="text-text-theme-secondary hover:text-text-theme-primary rounded-control inline-flex min-h-11 items-center gap-2 focus-visible:ring-2 md:pointer-fine:min-h-8"
          >
            <AppIcon name="arrow-left" size="inline" />
            Back to Recovery Options
          </a>
        )
      }
      actions={
        !heldEdits && (
          <div className="flex flex-1 flex-wrap items-center justify-between gap-2">
            <Badge variant={status.variant} size="sm">
              {status.label}
            </Badge>
            {!readOnly && !pendingWriteConflict && (
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                {launchConflict && (
                  <Button
                    onClick={handleResyncLaunch}
                    disabled={resyncing}
                    data-testid="campaign-launch-resync-btn"
                  >
                    Resync to Current
                  </Button>
                )}
                {saveState === 'conflict' ? (
                  // One action, because there is one honest move. The removed
                  // "Keep My Version" re-sent the stale envelope at the server's
                  // version, which silently discarded the other writer's change.
                  <Button
                    onClick={handleTakeServer}
                    data-testid="campaign-conflict-take-server-btn"
                  >
                    Use Server Version
                  </Button>
                ) : rulesRefusal ? (
                  canReload && (
                    <Button
                      onClick={reloadPage}
                      data-testid="campaign-lifecycle-reload-btn"
                    >
                      Reload
                    </Button>
                  )
                ) : (
                  !hostNeedsSave && saveButton
                )}
              </div>
            )}
          </div>
        )
      }
    >
      <div
        className={
          heldEdits
            ? 'max-w-2xl space-y-2'
            : pendingWriteConflict
              ? 'max-w-md space-y-2'
              : 'space-y-2'
        }
      >
        {heldEdits && (
          <>
            <div role="status" className="space-y-1 text-sm">
              <p className="flex items-center gap-2 font-semibold text-amber-400">
                <AppIcon name="warning" />
                {pendingWriteConflict
                  ? 'Save Conflict'
                  : 'Edits from Your Last Session'}
              </p>
              <p>
                {heldEdits} {pendingWriteConflict && 'Nothing was replaced.'}{' '}
                Autosave is off while this campaign is read only.
              </p>
            </div>
            {!pendingWriteConflict && metadata.lastSavedAt && (
              <p
                className="text-text-theme-secondary text-sm"
                data-testid="campaign-last-saved"
              >
                Last server save ·{' '}
                <strong className="whitespace-nowrap">
                  version {metadata.version}
                </strong>{' '}
                <time className="block" dateTime={metadata.lastSavedAt}>
                  {formatLastSaved(metadata.lastSavedAt)}
                </time>
              </p>
            )}
          </>
        )}
        {!heldEdits && !pendingWriteConflict && (
          <p
            className="text-text-theme-secondary text-sm"
            data-testid="campaign-last-saved"
          >
            Last saved: {formatLastSaved(metadata.lastSavedAt)}
          </p>
        )}
        {!readOnly &&
          saveState === 'saved' &&
          serverSaveLoaded === metadata && (
            <p className="text-text-theme-primary text-sm" role="status">
              Server save loaded.
            </p>
          )}
        {hostNeedsSave ? (
          <div
            className="flex flex-wrap items-center gap-2"
            data-testid="campaign-save-pending-detail"
          >
            <div className="text-sm">
              <p>Send your campaign edits to the server.</p>
              <p className="text-text-theme-secondary">
                Co-op mission results can still be lost after saving.
              </p>
            </div>
            {saveButton}
          </div>
        ) : (
          nextSave === 'automatic' && (
            <p
              className="text-text-theme-secondary text-sm"
              data-testid="campaign-save-pending-detail"
            >
              {recoveredPendingWrite
                ? 'Found changes from your last session that the server does not have. Saving now.'
                : 'Saving automatically in a moment.'}
            </p>
          )
        )}
        {dirty &&
          saveState !== 'saving' &&
          !pendingWriteConflict &&
          flushSkip && (
            <Notice tone="warning" data-testid="campaign-flush-skipped">
              Too large to save when closing.{!readOnly && ' Use Save Now.'}
            </Notice>
          )}
        {saveState === 'error' && errorMessage && !saveRefusal && (
          <Notice tone="warning">
            {errorMessage}
            {!readOnly &&
              // A co-op change that is not saved is taken back at once.
              (coop
                ? ' — playing offline; co-op changes are not kept until they can be saved.'
                : ' — playing offline; changes are kept locally.')}
            {!readOnly &&
              retriesFailedSave &&
              dirty &&
              ' Saving tries again by itself.'}
          </Notice>
        )}
        {rulesRefusal && (
          <Notice data-testid="campaign-lifecycle-refused">
            {rulesRefusal.message}
          </Notice>
        )}
        {outdatedTabNotices.map((notice) => (
          <Notice
            tone="warning"
            key={notice.campaignId}
            data-testid={`campaign-outdated-tab-${notice.campaignId}`}
            action={
              <Button
                onClick={() => dismissOutdatedTabNotice(notice.campaignId)}
              >
                Dismiss
              </Button>
            }
          >
            Changes made to{' '}
            {notice.campaignName === null
              ? 'this campaign'
              : `“${notice.campaignName}”`}{' '}
            in an outdated tab were not kept. You are looking at the newer
            version.
          </Notice>
        ))}
        {saveState === 'error' && saveRefusal && !rulesRefusal && (
          <Notice data-testid="campaign-save-refused">
            {saveRefusal.code === CAMPAIGN_BLOCKED
              ? saveRefusal.message
              : `Save refused (${saveRefusal.code}): ${saveRefusal.message}.`}{' '}
            Your unsaved changes are kept in this window.
          </Notice>
        )}
        {pendingWriteConflict && saveConflict && (
          <PendingWriteConflictDetail
            readOnly={readOnly}
            conflict={saveConflict}
            serverRecord={conflictServerRecord}
          />
        )}
        {saveState === 'conflict' && !pendingWriteConflict && (
          <Notice data-testid="campaign-save-conflict">
            Not saved: this campaign was changed in another window or on another
            device. Your latest changes cannot be added to that version.
            {!readOnly &&
              ' Use Server Version opens it and drops them; then make them again.'}
          </Notice>
        )}
        {saveState === 'conflict' && conflictServerRecord && (
          <ConflictResolution
            readOnly={readOnly}
            serverRecord={conflictServerRecord}
            onServerLoaded={
              pendingWriteConflict && !readOnly
                ? acknowledgeServerSave
                : undefined
            }
          />
        )}
        {heldEdits && (
          <p className="text-text-theme-primary text-sm">
            Repair leaves out edits held only in this browser. There’s no
            complete list of edits. Check the campaign sections you changed and
            note what to repeat before opening the copy.
          </p>
        )}
        {launchConflict && (
          <Notice data-testid="campaign-launch-conflict">
            Launch refused ({launchConflict.code}): the campaign has moved on to
            revision {launchConflict.activeHead.revision}.
            {!readOnly &&
              !pendingWriteConflict &&
              ' Resync to launch from the current state.'}
          </Notice>
        )}
        {/* A save conflict or refusal has its own block that says why. */}
        {launchConflict &&
          !readOnly &&
          failedFor === launchConflict &&
          saveState !== 'conflict' &&
          !saveRefusal && (
            <Notice data-testid="campaign-launch-resync-failed">
              The campaign could not be resynced. Try again.
            </Notice>
          )}
      </div>
    </CampaignPanel>
  );
}
