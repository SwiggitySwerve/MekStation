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
 * A reload that finds unsaved edits the server has moved past
 * (`local-edits-predate-server`) shows what each side holds - the browser's
 * campaign date and base version, the server's date and version - and offers
 * only "Use Server Version". Nothing is pushed and nothing is replaced until
 * the player chooses, so the local state is kept as long as they take.
 * DESIGN NOTE / OPEN: there is no way today to keep a copy of the local state
 * before choosing (no campaign export or download exists), so the choice is
 * one-way and the card says so rather than promising otherwise.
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
import { Badge, Button, Notice } from '@/components/ui';
import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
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
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';

type PersistenceState = ReturnType<typeof useCampaignPersistenceStore.getState>;

/** The date the dashboard header shows, for the same instant. */
function campaignDateText(value: Date | string | null | undefined): string {
  if (!value) return 'unknown';
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? 'unknown' : formatCampaignDate(date);
}

/**
 * What the browser holds against what the server holds, for a reload that
 * found unsaved edits it must not push and must not throw away. The local date
 * is read live, so it stays true if the player keeps playing before choosing.
 */
function PendingWriteConflictDetail({
  conflict,
  serverRecord,
}: {
  conflict: NonNullable<PersistenceState['saveConflict']>;
  serverRecord: PersistenceState['conflictServerRecord'];
}): React.ReactElement {
  const campaignStore = useCampaignStore();
  const localDate = useStore(campaignStore, (s) => s.campaign?.currentDate);
  return (
    <Notice data-testid="campaign-pending-write-conflict">
      <p>
        Unsaved changes from your last session were not saved, and the server
        has moved on since. Nothing was sent and nothing was replaced.
      </p>
      <p data-testid="campaign-pending-write-local">
        This browser: campaign date {campaignDateText(localDate)}, built on
        version {conflict.localBaseVersion ?? 'unknown'}.
      </p>
      <p data-testid="campaign-pending-write-server">
        The server: campaign date{' '}
        {campaignDateText(serverRecord?.body.currentDate)}, at version{' '}
        {conflict.currentVersion}.
      </p>
      <p>
        Your changes stay in this window until you choose. Using the
        server&apos;s version discards them for good.
      </p>
    </Notice>
  );
}

/** Warn before the existing take-server action discards local battle results. */
function BattleOutcomeDiscardWarning(): React.ReactElement | null {
  const campaignStore = useCampaignStore();
  const pendingCount = useStore(
    campaignStore,
    (s) => s.pendingBattleOutcomes.length,
  );
  if (pendingCount === 0) return null;
  return (
    <Notice data-testid="campaign-conflict-battle-warning">
      This browser has pending battle results. Nothing is changed until you
      choose. Use Server Version discards these battle results along with your
      other local changes.
    </Notice>
  );
}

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

export function CampaignSaveStatusCard({
  reloadPage = () => window.location.reload(),
  onResynced,
}: {
  /** Reloads the page to pick up a newer build; injectable for tests. */
  readonly reloadPage?: () => void;
  /** Runs once a resync loaded the server's campaign. */
  readonly onResynced?: () => void;
} = {}): React.ReactElement {
  const saveState = useCampaignPersistenceStore((s) => s.saveState);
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

  const handleSaveNow = useCallback(() => {
    void saveCampaign();
  }, [saveCampaign]);

  const handleTakeServer = useCallback(() => {
    void resolveConflictTakeServer();
  }, [resolveConflictTakeServer]);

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

  const status = describeSaveState({
    saveState,
    dirty,
    recoveredPendingWrite,
    saveConflict,
  });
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
      actions={
        <div className="flex flex-1 flex-wrap items-center justify-between gap-2">
          <Badge variant={status.variant} size="sm">
            {status.label}
          </Badge>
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
              <Button
                onClick={handleSaveNow}
                disabled={saveState === 'saving'}
                data-testid="campaign-save-now-btn"
              >
                {saveState === 'saving' ? 'Saving…' : 'Save Now'}
              </Button>
            )}
          </div>
        </div>
      }
    >
      <div className="space-y-2">
        <p
          className="text-text-theme-secondary text-sm"
          data-testid="campaign-last-saved"
        >
          Last saved: {formatLastSaved(metadata.lastSavedAt)}
        </p>
        {dirty && saveState === 'idle' && (
          <p
            className="text-text-theme-secondary text-sm"
            data-testid="campaign-save-pending-detail"
          >
            {recoveredPendingWrite
              ? 'Found changes from your last session that the server does not have. Saving now.'
              : 'Saving automatically in a moment.'}
          </p>
        )}
        {dirty &&
          saveState !== 'saving' &&
          !pendingWriteConflict &&
          flushSkip && (
            <Notice tone="warning" data-testid="campaign-flush-skipped">
              Too large to save when closing. Use Save Now.
            </Notice>
          )}
        {saveState === 'error' && errorMessage && !saveRefusal && (
          <Notice tone="warning">
            {errorMessage} — playing offline; changes are kept locally.
            {retriesFailedSave && dirty && ' Saving tries again by itself.'}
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
            Save refused ({saveRefusal.code}): {saveRefusal.message}. Your
            unsaved changes are kept in this window.
          </Notice>
        )}
        {status.unsentDetail && (
          <p role="status" className="text-text-theme-secondary text-sm">
            {status.unsentDetail}
          </p>
        )}
        {pendingWriteConflict && saveConflict && (
          <PendingWriteConflictDetail
            conflict={saveConflict}
            serverRecord={conflictServerRecord}
          />
        )}
        {saveState === 'conflict' && !pendingWriteConflict && (
          <Notice data-testid="campaign-save-conflict">
            Save refused
            {saveConflict ? ` (${saveConflict.reason})` : ''}: this campaign was
            changed elsewhere
            {saveConflict
              ? ` and is now at version ${saveConflict.currentVersion}`
              : ''}
            . Your unsaved edits cannot be applied on top of it - take the
            server version and redo them.
          </Notice>
        )}
        {saveState === 'conflict' && <BattleOutcomeDiscardWarning />}
        {launchConflict && (
          <Notice data-testid="campaign-launch-conflict">
            Launch refused ({launchConflict.code}): the campaign has moved on to
            revision {launchConflict.activeHead.revision}. Resync to launch from
            the current state.
          </Notice>
        )}
        {/* A save conflict or refusal has its own block that says why. */}
        {launchConflict &&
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
