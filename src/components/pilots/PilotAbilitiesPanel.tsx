/**
 * PilotAbilitiesPanel — Phase 5 Wave 2a SPA editor section.
 *
 * Mounted on the pilot detail page (and the post-creation flow) below
 * the existing skills + career stats. Lists every SPA the pilot owns
 * with category accent + designation + source, and exposes an
 * "Add Ability" button that opens `<SPAPickerModal>` configured for
 * purchase.
 *
 * Architectural notes:
 *   - All catalog lookups go through `@/lib/spa.getOwnedSPADefinition()` —
 *     never duplicate the catalog or hardcode displayName/description.
 *   - State changes (purchase + remove) flow through `usePilotStore`
 *     so the rest of the app (roster, mech assignment) sees fresh data.
 *   - The "Remove" affordance is rendered for every row but disabled
 *     outside the creation flow, with the reason in text above the list — that's
 *     less surprising than hiding it entirely (per spec task 6.3).
 *   - When a flaw is added, the panel surfaces the XP grant in a toast
 *     so the user understands why their XP pool went up.
 *   - Creation uses the browse picker so origin-only implants with no
 *     XP price remain selectable. The pilot service validates purchases.
 */

import React, { useCallback, useId, useMemo, useState } from 'react';

import type { SPADesignation } from '@/components/spa/SPAPicker/types';
import type { IPilot, IPilotAbilityRef } from '@/types/pilot';
import type { ISPADefinition } from '@/types/spa/SPADefinition';

import { useToast } from '@/components/shared/Toast';
import {
  SPA_CATEGORY_DOT_CLASSES,
  SPA_CATEGORY_LABELS,
} from '@/components/spa/SPAPicker';
import { SPAPickerModal } from '@/components/spa/SPAPickerModal';
import { Badge, Button, Card, Notice } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { getOwnedSPADefinition, spaNoEffect } from '@/lib/spa';
import { usePilotSelector, usePilotStore } from '@/stores/usePilotStore';

// =============================================================================
// Props
// =============================================================================

export interface IPilotAbilitiesPanelProps {
  /** The pilot whose abilities are being edited. */
  pilot: IPilot;
  /** True when rendered inside the pilot creation flow. Offers flaws,
   *  origin-only SPAs and per-row removal; the server decides whether the
   *  pilot may still use them (PilotRepository.isInCreation). */
  isCreationFlow?: boolean;
  /** Optional callback fired after a successful add or remove. The
   *  store refreshes pilots automatically; this hook lets parent
   *  components run side-effects (e.g. analytics, focus). */
  onPilotChange?: () => void;
  /** Inside the progression panel, which shows the XP and the error. */
  embedded?: boolean;
}

// =============================================================================
// Owned-ability row
// =============================================================================

interface OwnedRowProps {
  abilityRef: IPilotAbilityRef;
  spa: ISPADefinition | null;
  isCreationFlow: boolean;
  onRemove: () => void;
  isRemoving: boolean;
  /** The line that says why Remove is off. */
  lockedReasonId: string;
}

/**
 * One row in the owned-abilities list. Falls back to a degraded card
 * when the SPA id no longer resolves in the catalog (legacy alias drift).
 *
 * Note: the prop is `abilityRef` (not `ref`) to avoid colliding with
 * React's reserved `ref` prop name on function components.
 */
function OwnedAbilityRow({
  abilityRef,
  spa,
  isCreationFlow,
  onRemove,
  isRemoving,
  lockedReasonId,
}: OwnedRowProps): React.ReactElement {
  const removeButton = (
    <Button
      disabled={!isCreationFlow || isRemoving}
      onClick={onRemove}
      isLoading={isRemoving}
      aria-describedby={isCreationFlow ? undefined : lockedReasonId}
    >
      Remove
    </Button>
  );

  // Unresolvable id — render a minimal card so the user can still see
  // the row exists and remove it during creation.
  if (!spa) {
    return (
      <li className="border-border-theme-subtle bg-surface-raised/20 flex items-center justify-between rounded-lg border p-3">
        <span className="text-text-theme-muted text-sm">
          Unknown ability: {abilityRef.abilityId}
        </span>
        {removeButton}
      </li>
    );
  }

  const dotClass = SPA_CATEGORY_DOT_CLASSES[spa.category] ?? 'bg-slate-400';
  const categoryLabel = SPA_CATEGORY_LABELS[spa.category] ?? spa.category;
  const noEffect = spaNoEffect(abilityRef.abilityId);

  return (
    <li
      data-testid={`owned-spa-${spa.id}`}
      className="border-border-theme-subtle bg-surface-raised/40 flex flex-col gap-2 rounded-lg border p-3 transition-colors sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span
            aria-label={`Category: ${categoryLabel}`}
            className={`inline-block h-2 w-2 rounded-full ${dotClass}`}
          />
          <h4 className="text-text-theme-primary font-semibold">
            {spa.displayName}
          </h4>
          {abilityRef.designation && (
            <Badge variant="cyan" size="sm">
              {abilityRef.designation.displayLabel}
            </Badge>
          )}
          {spa.isFlaw && (
            <Badge variant="red" size="sm">
              Flaw
            </Badge>
          )}
          {spa.isOriginOnly && (
            <Badge variant="amber" size="sm">
              Origin
            </Badge>
          )}
          <Badge size="sm">{spa.source}</Badge>
        </div>
        <p className="text-text-theme-secondary mt-1 text-sm">
          {spa.description}
        </p>
        {noEffect && (
          <p className="mt-1 text-sm text-amber-300">{noEffect.note}</p>
        )}
      </div>
      <div className="flex flex-shrink-0 items-center gap-3">
        {abilityRef.xpSpent !== undefined && (
          <span className="text-text-theme-muted text-xs tabular-nums">
            {abilityRef.xpSpent >= 0
              ? `${abilityRef.xpSpent} XP`
              : `+${-abilityRef.xpSpent} XP`}
          </span>
        )}
        {removeButton}
      </div>
    </li>
  );
}

// =============================================================================
// Main panel
// =============================================================================

/**
 * The Abilities section. Encapsulates list + add button + modal so the
 * pilot detail page only has to mount one component.
 */
export function PilotAbilitiesPanel({
  pilot,
  isCreationFlow = false,
  onPilotChange,
  embedded = false,
}: IPilotAbilitiesPanelProps): React.ReactElement {
  const lockedReasonId = useId();
  const purchaseSPA = usePilotSelector((state) => state.purchaseSPA);
  const removeSPA = usePilotSelector((state) => state.removeSPA);
  const error = usePilotSelector((state) => state.error);
  const { showToast } = useToast();

  const [isModalOpen, setModalOpen] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null);

  const availableXp = pilot.career?.xp ?? 0;

  // Resolve every owned ability against the canonical catalog up-front
  // so the row renderer doesn't repeat the lookup. `null` entries surface
  // legacy ids the catalog no longer recognizes.
  const ownedRows = useMemo(
    () =>
      (pilot.abilities ?? []).map((abilityRef) => ({
        abilityRef,
        spa: getOwnedSPADefinition(abilityRef.abilityId),
      })),
    [pilot.abilities],
  );

  const ownedIds = useMemo(
    () => (pilot.abilities ?? []).map((a) => a.abilityId),
    [pilot.abilities],
  );

  const handleSelect = useCallback(
    async (
      spa: ISPADefinition,
      designation?: SPADesignation,
    ): Promise<void> => {
      // The picker only shows affordable rows in purchase mode, but the
      // service still validates — guard the toast UX here too.
      const xpCost = spa.xpCost ?? 0;
      if (xpCost > 0 && availableXp < xpCost) {
        showToast({
          message: `Insufficient XP — need ${xpCost}, have ${availableXp}`,
          variant: 'error',
        });
        return;
      }

      setPendingId(spa.id);
      const success = await purchaseSPA(pilot.id, spa.id, { designation });
      setPendingId(null);

      if (success) {
        if (spa.isFlaw && spa.xpCost !== null && spa.xpCost < 0) {
          showToast({
            message: `${spa.displayName} added — granted ${Math.abs(spa.xpCost)} XP`,
            variant: 'success',
          });
        } else {
          showToast({
            message: `${spa.displayName} added`,
            variant: 'success',
          });
        }
        onPilotChange?.();
      } else {
        showToast({
          // The store's reason for this call; `error` here is from the last render.
          message:
            usePilotStore.getState().error ||
            `Failed to add ${spa.displayName}`,
          variant: 'error',
        });
      }
    },
    [availableXp, onPilotChange, pilot.id, purchaseSPA, showToast],
  );

  const handleRemove = useCallback(
    async (abilityRef: IPilotAbilityRef): Promise<void> => {
      const spa = getOwnedSPADefinition(abilityRef.abilityId);
      const label = spa?.displayName ?? abilityRef.abilityId;

      setPendingId(abilityRef.abilityId);
      const success = await removeSPA(pilot.id, abilityRef.abilityId);
      setPendingId(null);

      if (success) {
        showToast({ message: `${label} removed`, variant: 'success' });
        onPilotChange?.();
      } else {
        showToast({
          // The store's reason for this call; `error` here is from the last render.
          message:
            usePilotStore.getState().error || `Failed to remove ${label}`,
          variant: 'error',
        });
      }
    },
    [onPilotChange, pilot.id, removeSPA, showToast],
  );

  return (
    <Card variant="dark">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-text-theme-primary text-lg font-semibold">
          Abilities
        </h3>
        {!embedded && (
          <Badge variant="amber" size="sm">
            {availableXp} XP available
          </Badge>
        )}
        {isCreationFlow && (
          <Badge variant="cyan" size="sm">
            New Pilot
          </Badge>
        )}
        <div className="flex-1" />
        <Button
          onClick={() => setModalOpen(true)}
          data-testid="add-ability-btn"
          leftIcon={<AppIcon name="add" size="inline" />}
        >
          Add Ability
        </Button>
      </div>

      {ownedRows.length === 0 ? (
        <p className="text-text-theme-secondary mt-4 text-sm">
          No abilities yet. Abilities bought with XP appear here.
        </p>
      ) : (
        <>
          {!isCreationFlow && (
            <p
              id={lockedReasonId}
              className="text-text-theme-secondary mt-2 text-xs"
            >
              Abilities cannot be removed after creation.
            </p>
          )}
          <ul className="mt-4 flex flex-col gap-2" aria-label="Owned abilities">
            {ownedRows.map(({ abilityRef, spa }) => (
              <OwnedAbilityRow
                key={abilityRef.abilityId}
                abilityRef={abilityRef}
                spa={spa}
                isCreationFlow={isCreationFlow}
                onRemove={() => handleRemove(abilityRef)}
                isRemoving={pendingId === abilityRef.abilityId}
                lockedReasonId={lockedReasonId}
              />
            ))}
          </ul>
        </>
      )}

      {!embedded && <Notice className="mt-4">{error}</Notice>}

      <SPAPickerModal
        isOpen={isModalOpen}
        onClose={() => setModalOpen(false)}
        onSelect={handleSelect}
        excludedIds={ownedIds}
        availableXP={availableXp}
        mode={isCreationFlow ? 'browse' : 'purchase'}
      />
    </Card>
  );
}
