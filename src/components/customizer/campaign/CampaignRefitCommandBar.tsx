import { useRouter } from 'next/router';
import React, { useCallback, useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';

import type { CustomizerTabId } from '@/hooks/useCustomizerRouter';
import type { UnitValidationState } from '@/hooks/useUnitValidation';

import { useStarMap } from '@/components/campaign/useStarMap';
import { Badge } from '@/components/ui';
import { Button } from '@/components/ui/Button';
import { Notice } from '@/components/ui/Notice';
import { useWeightValidation } from '@/hooks/validation/useWeightValidation';
import { navigateToCampaignCustomizerReturn } from '@/lib/campaign/customizer/campaignCustomizerNavigation';
import { buildCampaignCustomizerReturnHref } from '@/lib/campaign/customizer/campaignCustomizerRoute';
import {
  describeRefitChanges,
  extractMechBuildConfigFromUnitState,
} from '@/lib/campaign/customizer/campaignCustomizerSession';
import { NO_REFIT_WORK } from '@/lib/campaign/refit/refitWork';
import {
  commitRefitOrder,
  quoteRefit,
  refitNeedsStarMap,
} from '@/stores/campaign/campaignRefitActions';
import {
  useCampaignPersistenceStore,
  type CampaignPersistenceSaveResult,
} from '@/stores/campaign/useCampaignPersistenceStore';
import { useUnitStore, useUnitStoreApi } from '@/stores/useUnitStore';
import { formatCBills } from '@/types/campaign/Money';
import { validateConstruction } from '@/utils/construction/constructionRules/validation';
import {
  getPrimaryFixTab,
  TAB_LABELS,
} from '@/utils/validation/validationNavigation';

import { useCampaignCustomizerSession } from './CampaignCustomizerSessionContext';
import { RefitClassReasons } from './RefitClassReasons';
import { refitWorkOf } from './refitWorkOf';
import { saveRefitDesign } from './saveRefitDesign';
import { usePublishedRefit } from './usePublishedRefit';

function validationTabFor(message: string): CustomizerTabId {
  const lower = message.toLowerCase();
  if (lower.includes('armor')) return 'armor';
  if (
    lower.includes('engine') ||
    lower.includes('heat') ||
    lower.includes('jump') ||
    lower.includes('tonnage') ||
    lower.includes('gyro') ||
    lower.includes('cockpit') ||
    lower.includes('structure')
  ) {
    return 'structure';
  }
  return 'overview';
}

export function CampaignRefitCommandBar({
  onTabChange,
  issues,
}: {
  /** What the editor's issue list shows, so the two always agree. */
  readonly issues: UnitValidationState['result'];
  readonly onTabChange: (tabId: CustomizerTabId) => void;
}): React.ReactElement | null {
  const session = useCampaignCustomizerSession();
  const router = useRouter();
  const store = useUnitStoreApi();
  const isModified = useUnitStore((state) => state.isModified);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [pendingOrderId, setPendingOrderId] = useState<string | null>(null);
  // The price is quoted again once the map that may lower it has loaded.
  useStarMap(refitNeedsStarMap());

  const targetConfiguration = useUnitStore(
    useShallow(extractMechBuildConfigFromUnitState),
  );
  const validation = useMemo(
    () => validateConstruction(targetConfiguration),
    [targetConfiguration],
  );
  const edited = useUnitStore((state) => state);
  const changes = useMemo(
    () =>
      session
        ? describeRefitChanges(
            session.currentConfiguration,
            targetConfiguration,
            session.openedDesign,
            edited,
          )
        : null,
    [session, targetConfiguration, edited],
  );
  const changeCount = changes?.count ?? 0;
  const unplaced = changes?.unplaced ?? [];
  // The build configuration holds no weapons, so its validation misses theirs.
  const weight = useWeightValidation();
  const isLegal = validation.isValid && weight.isValid && unplaced.length === 0;
  const work = useMemo(
    () =>
      session && isLegal && changeCount > 0
        ? refitWorkOf(session, edited)
        : null,
    [session, isLegal, changeCount, edited],
  );
  const published = usePublishedRefit(edited);
  const unpublished = work?.refitClass ? published.refusal : undefined;
  const canOrder = Boolean(work?.refitClass);
  const quote =
    work?.refitClass && pendingOrderId === null
      ? quoteRefit(work, session?.route.unitId)
      : null;
  // A part limit has its own sentence in the price line.
  const editorErrors = (issues?.results ?? [])
    .flatMap(({ errors }) => errors)
    .filter(({ message }) => !quote?.limits.includes(message));
  const isOrderable =
    isLegal &&
    editorErrors.length === 0 &&
    !quote?.limits.length &&
    !unpublished;
  const toResolve = validation.isValid
    ? isLegal
      ? editorErrors.map(({ category, message }) => ({
          tab: getPrimaryFixTab(category),
          message,
        }))
      : []
    : validation.errors.map((message) => ({
        tab: validationTabFor(message),
        message,
      }));
  const canSaveRefit =
    (pendingOrderId !== null || (canOrder && isOrderable)) &&
    !quote?.refusal &&
    !isSaving;

  // Single muted context string: campaign, plain campaign date (never raw ISO),
  // budget, rules level, and the refit constraint label. Shown truncated with a
  // title tooltip; the build-delta count is surfaced separately above it.
  const refitContextSummary = session
    ? `${session.campaignName} | ${formatCampaignDate(
        session.route.campaignDate,
      )} | Budget ${formatCBills(session.route.budget)} | ${
        session.route.rulesLevel
      } rules | ${formatRefitConstraintLabel(session.route.refitConstraints)}`
    : '';

  const handleCancel = useCallback(() => {
    if (!session) return;
    navigateToCampaignCustomizerReturn(
      router,
      buildCampaignCustomizerReturnHref(session.route, {
        status: 'cancelled',
      }),
    );
  }, [router, session]);

  const handleSave = useCallback(async () => {
    if (!session || isSaving) return;
    setSaveError(null);
    setIsSaving(true);
    try {
      let orderId = pendingOrderId;
      if (!orderId) {
        const latestTarget = extractMechBuildConfigFromUnitState(
          store.getState(),
        );
        const latestValidation = validateConstruction(latestTarget);
        if (!latestValidation.isValid) {
          setSaveError(
            'Resolve construction blockers before saving this refit.',
          );
          return;
        }
        const latest = describeRefitChanges(
          session.currentConfiguration,
          latestTarget,
          session.openedDesign,
          store.getState(),
        );
        if (latest.count === 0) {
          setSaveError('Change something on this unit before saving an order.');
          return;
        }
        if (latest.unplaced.length > 0) {
          setSaveError(unplacedMessage(latest.unplaced));
          return;
        }
        const result = await commitRefitOrder({
          campaignId: session.route.campaignId,
          unitId: session.route.unitId,
          targetConfiguration: latestTarget,
          work: refitWorkOf(session, store.getState()),
          design: store.getState(),
          saveDesign: () => saveRefitDesign(store.getState().id),
        });
        if (!result.applied || !result.order) {
          setSaveError(
            result.reason ?? 'Campaign refit order could not be saved.',
          );
          return;
        }
        orderId = result.order.id;
        setPendingOrderId(orderId);
      }
      // Retry the same recorded order after a failed save; admission must not
      // create a duplicate, and navigation requires a durable acknowledgement.
      const durableSave = await useCampaignPersistenceStore
        .getState()
        .saveCampaign();
      if (durableSave.status !== 'saved') {
        setSaveError(refitSaveFailureMessage(durableSave));
        return;
      }
      store.getState().markModified(false);
      navigateToCampaignCustomizerReturn(
        router,
        buildCampaignCustomizerReturnHref(session.route, {
          status: 'saved',
          refitOrderId: orderId,
        }),
      );
    } catch (error) {
      setSaveError(
        error instanceof Error ? error.message : 'Refit order was not saved.',
      );
    } finally {
      setIsSaving(false);
    }
  }, [router, session, store, isSaving, pendingOrderId]);

  if (!session) return null;

  return (
    <section
      className="border-border-theme bg-surface-base flex flex-wrap items-start justify-between gap-3 border-b px-3 py-3"
      data-testid="campaign-refit-command-bar"
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-text-theme-primary text-sm font-semibold">
            Campaign Refit: {session.unit.unitName}
          </h2>
          <Badge variant={isOrderable ? 'success' : 'red'} size="sm">
            {isOrderable ? 'Valid Target' : 'Blocked Target'}
          </Badge>
          {isModified ? (
            <Badge variant="warning" size="sm">
              Unsaved Editor Changes
            </Badge>
          ) : null}
        </div>
        {/* Command-bar context slim (focus doctrine, refit CONTEXT-FRAME): the
            build-delta count stays prominent; campaign / date / budget / rules /
            constraint collapse into one muted, truncated line whose full value
            is available on hover (title). The full context text stays in the DOM
            so it remains glanceable and assertable. */}
        <p
          className="text-text-theme-primary mt-1 text-xs font-medium"
          data-testid="campaign-refit-change-count"
        >
          {changeCount} change{changeCount === 1 ? '' : 's'} to this unit
        </p>
        {quote ? (
          <p
            className={`mt-0.5 text-xs ${quote.refusal ? 'text-rose-200' : 'text-text-theme-primary'}`}
            data-testid="campaign-refit-price"
          >
            {quote.refusal ??
              (quote.price === 0
                ? 'This refit is free.'
                : `This refit costs ${formatCBills(quote.price)}, paid when you order it.`)}
          </p>
        ) : null}
        {quote?.onTheWay.length ? (
          <p
            className="text-text-theme-primary mt-0.5 text-xs"
            data-testid="campaign-refit-on-the-way"
          >
            Already on the way to your stores: {partList(quote.onTheWay)}.
          </p>
        ) : null}
        {quote &&
        !quote.refusal &&
        quote.toBuy.length + quote.onTheWay.length > 0 ? (
          <p
            className="text-text-theme-primary mt-0.5 text-xs"
            data-testid="campaign-refit-delivery"
          >
            {quote.toBuy.length === 0
              ? 'Work starts when they have arrived.'
              : quote.onTheWay.length === 0
                ? 'Work starts when the parts you buy have arrived.'
                : 'Work starts when these and the parts you buy have arrived.'}
          </p>
        ) : null}
        {quote && !quote.refusal && quote.barred.length > 0 ? (
          <p
            className="mt-0.5 text-xs text-amber-200"
            data-testid="campaign-refit-barred"
          >
            This campaign finds no extinct parts, and nobody makes{' '}
            {quote.barred.join(', ')} now. Work would wait until you cancel the
            refit.
          </p>
        ) : null}
        {quote?.target !== undefined ? (
          <p
            className="text-text-theme-primary mt-0.5 text-xs"
            data-testid="campaign-refit-check"
          >
            {quote.target > 12
              ? 'This work is beyond your technicians: it has to be done twice.'
              : `At the end a technician must roll ${Math.max(3, quote.target)} or more on two dice. A failed roll means doing the work once more.`}
          </p>
        ) : null}
        {quote?.fromStores.length ? (
          <p
            className="text-text-theme-primary mt-0.5 text-xs"
            data-testid="campaign-refit-stores"
          >
            From your stores: {partList(quote.fromStores)}.
          </p>
        ) : null}
        {published.notice ? (
          <p
            className="text-text-theme-primary mt-0.5 text-xs"
            data-testid="campaign-refit-published"
          >
            {published.notice}
          </p>
        ) : null}
        {unpublished ? (
          <p
            className="mt-0.5 text-xs text-rose-200"
            data-testid="campaign-refit-unpublished"
          >
            {unpublished}
          </p>
        ) : null}
        {work?.refitClass ? <RefitClassReasons work={work} /> : null}
        {work && !work.refitClass ? (
          <p
            className="mt-0.5 text-xs text-rose-200"
            data-testid="campaign-refit-no-work"
          >
            {NO_REFIT_WORK}
          </p>
        ) : null}
        <p
          className="text-text-theme-secondary mt-0.5 max-w-full truncate text-xs"
          data-testid="campaign-refit-context"
          title={refitContextSummary}
        >
          {refitContextSummary}
        </p>

        {toResolve.length > 0 ? (
          <Notice
            className="mt-2"
            title="Resolve before saving"
            data-testid="campaign-refit-validation"
          >
            <ul className="mt-1 flex flex-wrap gap-2">
              {toResolve.slice(0, 4).map(({ tab, message }) => (
                <li key={message}>
                  <button
                    type="button"
                    onClick={() => onTabChange(tab)}
                    className="rounded border border-rose-700/70 px-2 py-1 text-left text-sm text-rose-100 hover:border-rose-400"
                  >
                    {TAB_LABELS[tab]}: {message}
                  </button>
                </li>
              ))}
            </ul>
          </Notice>
        ) : null}

        <Notice className="mt-2" data-testid="campaign-refit-save-error">
          {saveError}
        </Notice>
        {validation.isValid && changeCount === 0 ? (
          <p
            className="text-text-theme-secondary mt-2 text-xs"
            data-testid="campaign-refit-no-delta"
          >
            No refit order will be created until you change something on this
            unit.
          </p>
        ) : null}
        {validation.isValid && !weight.isValid ? (
          <p
            className="mt-2 text-xs text-rose-200"
            data-testid="campaign-refit-overweight"
          >
            This design is {-weight.remainingWeight}{' '}
            {weight.remainingWeight === -1 ? 'ton' : 'tons'} too heavy. Remove
            something before ordering.
          </p>
        ) : null}
        {unplaced.length > 0 ? (
          <p
            className="mt-2 text-xs text-rose-200"
            data-testid="campaign-refit-unplaced"
          >
            {unplacedMessage(unplaced)}
          </p>
        ) : null}
      </div>

      <div className="flex flex-wrap justify-end gap-2">
        <Button
          type="button"
          onClick={handleCancel}
          data-testid="campaign-refit-cancel"
        >
          Cancel
        </Button>
        <Button
          type="button"
          variant="primary"
          onClick={handleSave}
          disabled={!canSaveRefit}
          data-testid="campaign-refit-save"
        >
          {pendingOrderId ? 'Retry Save' : 'Save Refit Order'}
        </Button>
      </div>
    </section>
  );
}

const partList = (
  parts: readonly { readonly name: string; readonly quantity: number }[],
): string =>
  parts
    .map(({ name, quantity }) =>
      quantity > 1 ? `${quantity} × ${name}` : name,
    )
    .join(', ');

function unplacedMessage(names: readonly string[]): string {
  const items = Array.from(new Set(names)).map((name) => {
    const many = names.filter((other) => other === name).length;
    return many > 1 ? `${many} × ${name}` : name;
  });
  return `Place these items on the unit before ordering: ${items.join(', ')}.`;
}

function refitSaveFailureMessage(
  result: Exclude<CampaignPersistenceSaveResult, { readonly status: 'saved' }>,
): string {
  if (result.status === 'error') return result.errorMessage;
  if (result.status === 'conflict') {
    return 'Campaign changed on another client. Resolve the save conflict before saving this refit.';
  }
  return 'Campaign save was skipped. Retry saving this refit.';
}

function formatCampaignDate(value: string): string {
  return value.includes('T') ? value.slice(0, 10) : value;
}

function formatRefitConstraintLabel(value: string): string {
  if (value === 'campaign-owned-refit') return 'Campaign refit limits';
  return value.replace(/[-_]+/g, ' ');
}
