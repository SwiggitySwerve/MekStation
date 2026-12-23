import type {
  ISavedDesignEligibility,
  ISavedDesignVerdict,
} from '@/types/unit/SavedDesignEligibility';

/**
 * Combat and Solo campaign eligibility of one saved custom design, with the
 * reason and next step for each refusal.
 *
 * The verdicts are the server's (see `useSavedDesignEligibility`); this
 * component only presents them. It renders nothing for an id that is not a
 * plain saved-design id, so a catalog unit page can mount it unconditionally.
 *
 * @spec openspec/changes/enable-saved-custom-unit-combat/specs/custom-unit-combat/spec.md
 * @spec openspec/changes/complete-designer-journey/specs/custom-unit-combat/spec.md
 */
import { Badge, Button } from '@/components/ui';
import {
  useSavedDesignEligibility,
  type SavedDesignEligibilityLoader,
} from '@/hooks/units/useSavedDesignEligibility';
import { isCustomCombatReference } from '@/types/contracts/CustomCombatSnapshot';
import { parseUnitReference } from '@/types/unit/UnitIndex';

export interface ISavedDesignEligibilityProps {
  /** Saved library id (`custom-…`). Any other id renders nothing. */
  readonly designId: string;
  /** Saved version the page shows; a different checked version is stale. */
  readonly version?: number;
  /** Offered as Reload when the page shows an older saved version. */
  readonly onReload?: () => void;
  /** Request override; keep it stable across renders. */
  readonly load?: SavedDesignEligibilityLoader;
  readonly className?: string;
}

function isSavedDesignId(designId: string): boolean {
  try {
    return (
      isCustomCombatReference(designId) &&
      parseUnitReference(designId).family === undefined
    );
  } catch {
    return false;
  }
}

function VerdictRow({
  label,
  verdict,
}: {
  readonly label: string;
  readonly verdict: ISavedDesignVerdict;
}): React.ReactElement {
  return (
    <li
      aria-label={label}
      data-reason={verdict.eligible ? undefined : verdict.reason}
      className="border-border-theme-subtle flex min-w-0 flex-col gap-1 rounded-md border px-3 py-2 [overflow-wrap:anywhere]"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <span className="text-text-theme-primary text-sm font-medium">
          {label}
        </span>
        <Badge variant={verdict.eligible ? 'success' : 'red'} size="sm">
          {verdict.eligible ? 'Eligible' : 'Not Eligible'}
        </Badge>
      </div>
      <p className="text-text-theme-secondary text-xs">{verdict.message}</p>
      {verdict.eligible ? null : (
        <p data-next-step className="text-text-theme-secondary text-xs">
          {verdict.nextStep}
        </p>
      )}
    </li>
  );
}

function StaleNotice({
  eligibility,
  version,
  onReload,
}: {
  readonly eligibility: ISavedDesignEligibility;
  readonly version?: number;
  readonly onReload?: () => void;
}): React.ReactElement | null {
  const checked = eligibility.currentVersion;
  if (version === undefined || version === checked) return null;
  return (
    <div
      data-testid="saved-design-eligibility-stale"
      className="text-warning flex flex-wrap items-center gap-2 text-xs"
    >
      <p className="min-w-0 flex-1">
        Results are for version {checked}. This page shows version {version}.
      </p>
      {onReload ? (
        <Button variant="secondary" size="sm" onClick={onReload}>
          Reload
        </Button>
      ) : null}
    </div>
  );
}

export function SavedDesignEligibility({
  designId,
  version,
  onReload,
  load,
  className = '',
}: ISavedDesignEligibilityProps): React.ReactElement | null {
  const savedId = isSavedDesignId(designId) ? designId : null;
  const { state, retry } = useSavedDesignEligibility(savedId, version, load);
  if (!savedId || state.status === 'idle') return null;
  return (
    <section
      aria-labelledby="saved-design-eligibility-heading"
      data-testid="saved-design-eligibility"
      className={`flex flex-col gap-2 ${className}`}
    >
      <h3
        id="saved-design-eligibility-heading"
        className="text-text-theme-primary text-sm font-medium"
      >
        Battle Eligibility
      </h3>
      {state.status === 'error' ? (
        <div className="flex flex-wrap items-center gap-2">
          <p
            role="alert"
            className="min-w-0 flex-1 text-xs [overflow-wrap:anywhere] text-red-400"
          >
            {`Check failed: ${state.message}`}
          </p>
          <Button
            variant="secondary"
            size="sm"
            aria-label="Retry Eligibility Check"
            onClick={retry}
          >
            Retry
          </Button>
        </div>
      ) : (
        <p role="status" className="text-text-theme-muted text-xs">
          {state.status === 'loading'
            ? 'Checking…'
            : state.status === 'not-found'
              ? 'Not in the library. Save to check.'
              : `Saved version ${state.eligibility.currentVersion} · Unsaved edits excluded`}
        </p>
      )}
      {state.status === 'ready' ? (
        <>
          <StaleNotice
            eligibility={state.eligibility}
            version={version}
            onReload={onReload}
          />
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-1 lg:grid-cols-2">
            <VerdictRow label="Combat" verdict={state.eligibility.combat} />
            <VerdictRow
              label="Solo Campaign"
              verdict={state.eligibility.solo}
            />
          </ul>
        </>
      ) : null}
    </section>
  );
}
