/** @spec docs/OWNER-DECISIONS.md#shared-history-and-repair */
import { useRouter } from 'next/router';
import React, { useEffect, useRef, useState } from 'react';

import type { ICampaignRepairInfo } from '@/types/campaign/CampaignRepair';

import {
  Button,
  IconButton,
  ConfirmDialog,
  LoadingState,
  Notice,
  PageLayout,
} from '@/components/ui';
import { useLeaveSignal } from '@/hooks/useLeaveSignal';
import {
  loadCampaignRepair,
  repairCampaign,
  useCampaignDamageStore,
} from '@/stores/campaign/campaignRepair';
import { forgetUnsavedCopy } from '@/stores/campaign/campaignWindowCopies';
import { clearLiveCampaign } from '@/stores/campaign/coopSessionActions';
import { forgetOpenedRoster } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignStore as getCampaignStore } from '@/stores/campaign/useCampaignStore';

import { showDeletedOriginal } from './CampaignDeletionNotice';
import { RecoveryAction, RecoveryHelp } from './CampaignRecoveryHelp';
import {
  RepairFacts,
  RepairSummary,
  recoveryReason,
} from './CampaignRepairFacts';
import { RepairSaveSummary } from './CampaignSaveIndicator';

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

const pathOf = (campaignId: string): string =>
  `/gameplay/campaigns/${encodeURIComponent(campaignId)}`;

interface IRecoveryProps {
  readonly campaignId: string;
  readonly page?: boolean;
  /** The live dashboard supplies co-op credentials. */
  readonly deleteOriginal?: () => Promise<void>;
}

// A failed read or an unsaved change can leave the original in the browser. Once
// the server confirms the deletion every copy of it goes, also when the player
// has left: the campaign list would offer it again.
export function forgetDeletedCampaign(campaignId: string): void {
  if (getCampaignStore().getState().campaign?.id === campaignId)
    clearLiveCampaign();
  forgetUnsavedCopy(campaignId);
  forgetOpenedRoster(campaignId);
}

async function removeUnreadable(campaignId: string) {
  const response = await fetch(
    `/api/campaigns/${encodeURIComponent(campaignId)}`,
    { method: 'DELETE' },
  );
  if (!response.ok) {
    const answer = await response.json().catch(() => null);
    throw new Error(answer?.error ?? 'The campaign could not be deleted.');
  }
}

/** Keyed by the original so a late answer cannot become another campaign's review. */
function CampaignRecovery({
  campaignId,
  page,
  deleteOriginal,
}: IRecoveryProps) {
  const router = useRouter();
  const untilLeft = useLeaveSignal(campaignId);
  const [info, setInfo] = useState<ICampaignRepairInfo | null>();
  const [checkError, setCheckError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [dialog, setDialog] = useState<'repair' | 'delete'>();
  const [deleted, setDeleted] = useState(false);
  const [managing, setManaging] = useState(false);
  const manageButton = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const close = () => {
    setDialog(undefined);
    setError(null);
  };
  useEffect(() => {
    let current = true;
    loadCampaignRepair(campaignId).then(
      (found) => {
        if (current) setInfo(found ?? null);
      },
      (failure) => {
        if (current) setCheckError(messageOf(failure));
      },
    );
    return () => {
      current = false;
    };
  }, [campaignId, attempt]);

  const checkAgain = () => {
    setInfo(undefined);
    setCheckError(null);
    setAttempt((value) => value + 1);
  };

  const open = async (id: string) => {
    if ((await router.push(pathOf(id))) === false)
      throw new Error('The copy could not be opened. Try again.');
  };

  const create = async () => {
    if (!info?.save || busy) return;
    const left = untilLeft();
    setBusy(true);
    setError(null);
    try {
      const id = await repairCampaign(campaignId, info.save);
      if (left.aborted) return;
      if (typeof id !== 'string' || !id.trim() || id === campaignId)
        throw new Error('No copy was identified.');
      await open(id);
      close();
    } catch (failure) {
      if (left.aborted) return;
      // The server may have created the copy before the reply was lost.
      // Never offer another POST until a fresh check has found no copy.
      const message = messageOf(failure);
      try {
        const latest = await loadCampaignRepair(campaignId);
        if (left.aborted) return;
        setInfo(latest ?? null);
        if (latest?.save && !latest.repaired && latest.damage !== 'newer') {
          const changed =
            latest.save.source !== info.save.source ||
            latest.save.version !== info.save.version;
          setError(
            changed
              ? `${message} The save changed. Review it before retrying.`
              : message,
          );
        } else close();
      } catch {
        if (left.aborted) return;
        close();
        setCheckError(`Could not confirm the copy. ${message}`);
      }
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!deleteOriginal || !info || busy || deleted) return;
    const left = untilLeft();
    setBusy(true);
    setError(null);
    try {
      await deleteOriginal();
      forgetDeletedCampaign(campaignId);
      if (left.aborted) return;
      setDeleted(true);
      close();
      await showDeletedOriginal(info, () => router.push('/gameplay/campaigns'));
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy(false);
    }
  };

  const newer = info?.damage === 'newer';
  const copy = info?.repaired;
  const save = info?.save;
  const content =
    checkError || info === null ? (
      <Notice
        title="Read Only"
        action={<Button onClick={checkAgain}>Check Again</Button>}
      >
        {checkError ??
          'Recovery information is unavailable. Reopen the campaign or check again.'}
      </Notice>
    ) : !info ? (
      <div className="[&_p]:text-text-theme-primary [&_p]:text-sm [&_p]:font-normal">
        <LoadingState
          inline
          message={
            page
              ? 'Checking for a usable save…'
              : 'Read only. Checking for a usable save…'
          }
        />
      </div>
    ) : (
      <Notice
        tone={copy && !newer ? 'info' : 'warning'}
        className={`mb-4 max-w-2xl [&>svg]:self-start ${!newer && deleteOriginal ? '[&>svg]:mt-4 md:pointer-fine:[&>svg]:mt-2' : '[&>svg]:mt-1'}`}
        data-testid="campaign-repair-notice"
      >
        <div className="flex flex-wrap items-center justify-between gap-x-2">
          <h2
            id="campaign-repair"
            tabIndex={-1}
            className="text-card min-w-0 flex-1"
          >
            {newer
              ? page
                ? 'Read Only · Update Required to Open'
                : 'Read Only · Update Required'
              : copy
                ? page
                  ? 'Original Cannot Open'
                  : 'Read Only · Original Campaign'
                : save
                  ? 'Read Only'
                  : 'Read Only · No Usable Save'}
          </h2>
          {!newer && deleteOriginal && (
            <IconButton
              ref={manageButton}
              icon="more"
              label="Manage Original"
              aria-expanded={managing}
              className="aria-expanded:bg-surface-raised aria-expanded:ring-edge-press aria-expanded:ring-1"
              onClick={() => setManaging(!managing)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') setManaging(false);
              }}
            />
          )}
        </div>
        {copy && !newer && (
          <p>
            <strong>{copy.name}</strong> is the playable copy from the last good
            save.
          </p>
        )}
        <p
          className={
            copy && !newer ? 'text-text-theme-secondary mt-2' : undefined
          }
        >
          {recoveryReason(info, page)}
          {!page && !newer && ' Changes won’t be saved here.'}
        </p>
        {newer ? (
          <RecoveryHelp update />
        ) : copy ? (
          <RecoveryAction
            onClick={() =>
              void open(copy.campaignId).catch((failure) =>
                setError(messageOf(failure)),
              )
            }
          >
            Open Repaired Campaign
          </RecoveryAction>
        ) : save ? (
          <>
            <RepairSummary save={save} />
            {!page && (
              <RepairSaveSummary
                campaignId={campaignId}
                saveVersion={save.version}
                serverName={info.name}
              />
            )}
            <RecoveryAction
              onClick={() => {
                setManaging(false);
                setDialog('repair');
              }}
            >
              Review Repair
            </RecoveryAction>
          </>
        ) : (
          <RecoveryHelp update={false} />
        )}
        {managing && !newer && deleteOriginal && (
          <div
            className="border-edge-box mt-3 flex flex-wrap items-center justify-between gap-2 border-t pt-3"
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                setManaging(false);
                manageButton.current?.focus();
              }
            }}
          >
            <span>Deleting the original also deletes its saves.</span>
            <Button
              variant="danger"
              className="enabled:text-text-theme-primary"
              onClick={() => {
                setManaging(false);
                manageButton.current?.focus();
                setError(null);
                setDialog('delete');
              }}
            >
              Delete Original
            </Button>
          </div>
        )}
      </Notice>
    );

  const body = deleted ? (
    error ? (
      <Notice>{error}</Notice>
    ) : (
      <LoadingState inline message="Original deleted. Opening Campaigns…" />
    )
  ) : (
    <>
      {content}
      {!page && (!save || newer || copy || checkError) && (
        <RepairSaveSummary campaignId={campaignId} />
      )}
      {!dialog && error && <Notice>{error}</Notice>}
      {info && !newer && !checkError && (
        <>
          {save && !copy && (
            <ConfirmDialog
              isOpen={dialog === 'repair'}
              tone="primary"
              title={error ? 'Copy Not Confirmed' : 'Create a Repaired Copy?'}
              confirmTestId="campaign-repair-confirm"
              confirmLabel={
                busy
                  ? 'Creating Copy…'
                  : error
                    ? 'Retry Repair'
                    : 'Create Repaired Copy'
              }
              onConfirm={() => void create()}
              onCancel={close}
              busy={busy}
              error={error}
            >
              <p className="mb-3">
                {error ? (
                  <>
                    We checked again and found no copy of{' '}
                    <strong>{info.name}</strong>.
                  </>
                ) : (
                  <>
                    A playable copy of <strong>{info.name}</strong> will open.
                  </>
                )}{' '}
                The original stays unchanged.
              </p>
              <RepairFacts save={save} />
            </ConfirmDialog>
          )}
          {deleteOriginal && (
            <ConfirmDialog
              isOpen={dialog === 'delete'}
              title="Delete Original?"
              confirmLabel={busy ? 'Deleting Original…' : 'Delete Original'}
              onConfirm={() => void remove()}
              onCancel={close}
              busy={busy}
              error={error}
            >
              <p>
                {info.name} and its saves will be gone for good.{' '}
                {copy ? (
                  <span className="text-text-theme-primary mt-2 block">
                    <strong>{copy.name}</strong> stays.
                  </span>
                ) : (
                  'You cannot undo this.'
                )}
              </p>
            </ConfirmDialog>
          )}
        </>
      )}
    </>
  );
  return page ? (
    <PageLayout
      title={
        info?.name ||
        (info === undefined && !checkError ? 'Campaign Recovery' : 'Campaign')
      }
      backLink="/gameplay/campaigns"
      backLabel="Back to Campaigns"
      maxWidth="narrow"
      data-testid="damaged-campaign"
    >
      <div className="max-w-xl">{body}</div>
    </PageLayout>
  ) : (
    body
  );
}

export function CampaignRepairNotice({
  campaignId,
  deleteOriginal,
}: IRecoveryProps): React.ReactElement | null {
  const readOnly = useCampaignDamageStore(
    ({ damaged }) => damaged[campaignId] ?? false,
  );
  return readOnly ? (
    <CampaignRecovery
      key={campaignId}
      campaignId={campaignId}
      deleteOriginal={deleteOriginal}
    />
  ) : null;
}

export function DamagedCampaignPage({
  campaignId,
}: {
  readonly campaignId: string;
}): React.ReactElement {
  return (
    <CampaignRecovery
      key={campaignId}
      page
      campaignId={campaignId}
      deleteOriginal={() => removeUnreadable(campaignId)}
    />
  );
}
