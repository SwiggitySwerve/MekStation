/**
 * Shared pieces of the solo deployment panel: the panel frame and the offered
 * contract terms, shown exactly as the server supplied them.
 *
 * @spec openspec/specs/campaign-combat-loop/spec.md
 */
import { useId, type ReactElement, type ReactNode } from 'react';

import type { ISoloOffer } from '@/types/campaign/SoloOperations';

import { formatCostFull } from '@/utils/formatting/gameValueFormatters';

export const panelClass =
  'border-border-theme bg-surface-base rounded-xl border p-4 shadow-sm';
export const subPanelClass =
  'border-border-theme-subtle bg-surface-raised/40 rounded-lg border p-4';

export function DeploymentFrame({
  title,
  testId,
  children,
}: {
  readonly title: string;
  readonly testId: string;
  readonly children: ReactNode;
}): ReactElement {
  const headingId = useId();
  return (
    <section
      aria-labelledby={headingId}
      className={panelClass}
      data-testid={testId}
    >
      <h2 id={headingId} className="text-text-theme-primary font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

export function OfferTerms({
  offer,
}: {
  readonly offer: ISoloOffer;
}): ReactElement {
  const headingId = useId();
  const rows: readonly [string, string][] = [
    ['Employer', offer.employer],
    ['Target', offer.target],
    ['System', offer.system],
    ['Victory pays', formatCostFull(offer.victory)],
    ['Draw pays', formatCostFull(offer.draw)],
    ['Defeat pays', formatCostFull(offer.defeat)],
    ['Salvage share', `${offer.salvagePercent}%`],
  ];
  return (
    <section aria-labelledby={headingId} className={subPanelClass}>
      <h3
        id={headingId}
        className="text-text-theme-primary text-sm font-semibold"
      >
        Offered terms
      </h3>
      <p className="text-text-theme-secondary mt-1 text-sm">{offer.name}</p>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-text-theme-muted">{label}</dt>
            <dd className="text-text-theme-primary tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
