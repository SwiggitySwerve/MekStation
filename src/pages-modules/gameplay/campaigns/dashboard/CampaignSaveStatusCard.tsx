import React, {
  useCallback,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { useStore } from 'zustand';

import {
  CAMPAIGN_SAVE_CARD_ID,
  describeSaveState,
} from '@/components/campaign/campaignSaveStatus';
import { isElectron } from '@/components/settings/useElectron';
import { AppIcon, Button, Notice } from '@/components/ui';
import {
  isLifecycleRefusalCode,
  LIFECYCLE_UNSUPPORTED_CODE,
} from '@/lib/campaign/persistence/lifecycleReaderGate';
import {
  dismissOutdatedTabNotice,
  getOutdatedTabNotices,
  subscribeOutdatedTabNotices,
} from '@/lib/campaign/persistence/lifecycleStorage';
import { editOnlyHere } from '@/stores/campaign/campaignOnlyHere';
import {
  areChangesUndone,
  isPendingWriteConflict,
} from '@/stores/campaign/campaignSaveState';
import { whileOpen } from '@/stores/campaign/campaignVisit';
import { holdsForeignEdits } from '@/stores/campaign/campaignWindowCopies';
import {
  CAMPAIGN_BLOCKED,
  useCampaignPersistenceStore,
} from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';

import { pendingSaveAction } from './CampaignDashboardPage.utils';
import { CampaignSaveBar, LastSaved, SaveNowButton } from './CampaignSaveBar';
import {
  ConflictResolution,
  PendingWriteConflictDetail,
} from './SaveConflictDetail';

/** Other windows write and settle their copies in the browser storage. */
function subscribeOtherWindows(changed: () => void): () => void {
  window.addEventListener('storage', changed);
  return () => window.removeEventListener('storage', changed);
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
}: {
  readonly readOnly?: boolean;
  /** Reloads the page to pick up a newer build; injectable for tests. */
  readonly reloadPage?: () => void;
} = {}): React.ReactElement {
  const saveState = useCampaignPersistenceStore((s) => s.saveState);
  const coop = useStore(
    useCampaignStore(),
    (s) => s.campaign?.coopSession?.mode,
  );
  const campaignId = useStore(useCampaignStore(), (s) => s.campaign?.id);
  const onlyOnPage = useStore(
    editOnlyHere,
    (s) => s.campaignId !== null && s.campaignId === campaignId,
  );
  const loadCampaign = useCampaignPersistenceStore((s) => s.loadCampaign);
  const dirty = useCampaignPersistenceStore((s) => s.dirty);
  const undone = useCampaignPersistenceStore(areChangesUndone) && !readOnly;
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
        // A refusal shown since is of another launch, perhaps in another campaign.
        if (
          useCampaignPersistenceStore.getState().launchConflict ===
          launchConflict
        )
          clearLaunchConflict();
      })
      .finally(() => setResyncing(false));
  }, [clearLaunchConflict, launchConflict, resyncToServer]);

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
  // Read with each change of the save state, and when another window writes.
  const otherEdits = useSyncExternalStore(
    subscribeOtherWindows,
    () =>
      !readOnly &&
      coop !== 'guest' &&
      saveState === 'saved' &&
      !!campaignId &&
      holdsForeignEdits(campaignId),
    () => false,
  );
  const nextSave = !readOnly && pendingSaveAction(coop, { dirty, saveState });
  const hostNeedsSave = nextSave === 'manual';
  const saving = saveState === 'saving';
  const failed = saveState === 'error' && !saveRefusal;
  const retrySave = failed && !!errorMessage && !readOnly && !coop;
  const clean = !readOnly && status.variant === 'success';
  const restored = clean && serverSaveLoaded === metadata;
  // Nothing to do and nothing to check: one short statement, a quiet button.
  const settled = clean && !restored && !launchConflict;
  // A save can wait for a load or a trade before the state reads Saving. Until
  // it ends, a press in the same visit without a new edit would only repeat it.
  const pressed = useRef<{ editSeq: number; isOpen: () => boolean }>(undefined);
  const saveNow = () => {
    const { editSeq } = useCampaignPersistenceStore.getState();
    if (pressed.current?.editSeq === editSeq && pressed.current.isOpen())
      return;
    const press = { editSeq, isOpen: whileOpen() };
    pressed.current = press;
    void saveCampaign().finally(() => {
      if (pressed.current === press) pressed.current = undefined;
    });
  };
  const saveButtonRef = useRef<HTMLButtonElement>(null);
  const [covered, setCovered] = useState(false);
  // Only while the button is the host's next step: a conflict or a failed save
  // needs its reason read first, so the header keeps the link to it.
  const headerSave =
    !readOnly && coop === 'host'
      ? {
          due: hostNeedsSave || saving,
          busy: saving,
          label: saving ? status.label : 'Save Now',
          onPress: saveNow,
          inPage: saveButtonRef,
          onCovered: setCovered,
        }
      : undefined;
  const saveButton = (
    <SaveNowButton
      needed={hostNeedsSave || (retrySave && !retriesFailedSave)}
      quiet={settled}
      retry={retrySave}
      saving={saving}
      inHeader={covered && !!headerSave?.due}
      ref={saveButtonRef}
      onSave={saveNow}
    />
  );
  const coopEditsHeld = !readOnly && !!coop && failed && dirty;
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

  const lastSaved = (
    <LastSaved
      heldEdits={!!heldEdits}
      restored={restored}
      failed={failed}
      inHeading={settled}
    />
  );
  const description = heldEdits ? (
    <>{heldEdits} Autosave is off while this campaign is read only.</>
  ) : undone ? (
    `Changes since the last save were undone.${failed ? ' Check the shared campaign before repeating them.' : ''}`
  ) : hostNeedsSave || coopEditsHeld ? (
    onlyOnPage ? (
      'Edits are only on this page. Keep it open until they are saved.'
    ) : (
      'Edits are local to this browser.'
    )
  ) : nextSave === 'automatic' ? (
    recoveredPendingWrite ? (
      'Found changes from your last session that the server does not have. Saving now.'
    ) : (
      'Saving automatically in a moment.'
    )
  ) : restored ? (
    'Server save loaded.'
  ) : status.variant === 'success' ? (
    // Not everyone's progress in a co-op session is in this save.
    coop ? (
      'The server has your version.'
    ) : (
      'Synced with the server.'
    )
  ) : null;

  return (
    <section
      className={settled ? 'mb-4' : ''}
      data-testid="campaign-save-status-card"
      aria-labelledby={CAMPAIGN_SAVE_CARD_ID}
    >
      {pendingWriteConflict && saveConflict ? (
        <PendingWriteConflictDetail
          status={status}
          readOnly={readOnly}
          conflict={saveConflict}
          serverRecord={conflictServerRecord}
          onlyOnPage={onlyOnPage}
          onServerLoaded={acknowledgeServerSave}
        />
      ) : (
        <CampaignSaveBar
          status={status}
          title={heldEdits ? 'Edits from Your Last Session' : undefined}
          layout={readOnly ? 'plain' : settled ? 'saved' : 'single'}
          savedAt={settled && lastSaved}
          description={description}
          testId={nextSave ? 'campaign-save-pending-detail' : undefined}
          headerAction={headerSave}
        >
          {!settled && lastSaved}
          {!readOnly && (
            <div
              className={`grid w-full max-w-[184px] gap-2 justify-self-end max-[640px]:col-start-2 max-[640px]:row-start-1 ${settled ? '' : 'md:pointer-fine:-mt-1'}`}
            >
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
                <Button
                  onClick={handleTakeServer}
                  disabled={!conflictServerRecord}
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
                !undone && saveButton
              )}
            </div>
          )}
        </CampaignSaveBar>
      )}
      <div
        className={`space-y-2 text-sm empty:hidden ${settled ? 'pt-3' : 'pb-4'}`}
      >
        {dirty &&
          saveState !== 'saving' &&
          !pendingWriteConflict &&
          flushSkip && (
            <Notice tone="warning" data-testid="campaign-flush-skipped">
              Too large to save when closing.
              {!readOnly && (retrySave ? ' Use Retry Save.' : ' Use Save Now.')}
            </Notice>
          )}
        {failed && errorMessage && (
          <Notice tone={coop && !readOnly ? 'error' : 'warning'}>
            {retrySave ? (
              <>
                {errorMessage.replace(/\.$/, '')}. You’re playing offline.{' '}
                {onlyOnPage
                  ? 'Keep this page open: this browser could not store your changes.'
                  : 'Changes are kept locally.'}
                {retriesFailedSave && dirty
                  ? ' MekStation will retry automatically.'
                  : ' Reconnect and retry.'}
              </>
            ) : (
              errorMessage
            )}
          </Notice>
        )}
        {otherEdits && campaignId && (
          <Notice
            tone="warning"
            data-testid="campaign-other-edits"
            action={
              <Button onClick={() => void loadCampaign(campaignId)}>
                Review Changes
              </Button>
            }
          >
            Unsaved changes from another window are still in this browser. They
            are not in this save.{' '}
            {coop
              ? 'Reviewing them does not change the save.'
              : 'Reviewing them saves them unless this save is newer.'}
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
        {saveState === 'conflict' && !pendingWriteConflict && (
          <Notice data-testid="campaign-save-conflict">
            Not saved: this campaign was changed in another window or on another
            device.{' '}
            {undone
              ? 'Use Server Version, then make your changes again.'
              : 'Your latest changes cannot be added to that version.'}
            {!readOnly &&
              !undone &&
              ' Use Server Version opens it and drops them; then make them again.'}
          </Notice>
        )}
        {saveState === 'conflict' &&
          !pendingWriteConflict &&
          conflictServerRecord && (
            <ConflictResolution
              readOnly={readOnly}
              serverRecord={conflictServerRecord}
            />
          )}
        {heldEdits && (
          <div className="max-w-2xl space-y-2">
            <LocalCampaignName />
            <p>
              Repair leaves out edits held only in this browser. There’s no
              complete list of edits. Check the campaign sections you changed
              and note what to repeat before opening the copy.
            </p>
            <a
              href="#campaign-repair"
              className="text-text-theme-secondary hover:text-text-theme-primary rounded-control inline-flex min-h-11 items-center gap-2 focus-visible:ring-2 md:pointer-fine:min-h-8"
            >
              <AppIcon name="arrow-left" size="inline" />
              Back to Recovery Options
            </a>
          </div>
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
    </section>
  );
}
