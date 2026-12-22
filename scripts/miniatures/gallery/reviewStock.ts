/**
 * Interpret the per-design diagnostics already emitted by prepare.ts.
 * This is a presentation index only. The original checks and raw issue
 * strings remain authoritative and available in the report.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IReviewRow } from './review';

export const stockCategories = [
  {
    key: 'unsupported',
    label: 'Unsupported weapons',
    summary: 'unsupported weapons',
  },
  {
    key: 'stock-data',
    label: 'Incomplete stock data',
    summary: 'incomplete data',
  },
  {
    key: 'stock-placement',
    label: 'Stock placement errors',
    summary: 'placement errors',
  },
] as const;

type StockCategory = (typeof stockCategories)[number]['key'];

interface IStockFinding {
  readonly id: string;
  readonly problems: readonly {
    readonly key: StockCategory;
    readonly label: string;
    readonly detail: string;
  }[];
}

/** Preserve each location on a spread mount such as a pair of talons.
 * Slot indexes and the exact ID remain in the raw diagnostics. */
function mountLabel(id: string): string {
  const recovered = /^mount:recovered:([^:]+):(.+)$/.exec(id);
  if (recovered) {
    const places = recovered[2].split('|').map((part) => part.split('@')[0]);
    return recovered[1].replaceAll('-', ' ') + ' (' + places.join(', ') + ')';
  }
  const placed = /^mount:([^:]+):([^:]+):\d+$/.exec(id);
  if (placed) return placed[2].replaceAll('-', ' ') + ' (' + placed[1] + ')';
  return id.replaceAll('-', ' ');
}

export function stockFindings(row: IReviewRow): readonly IStockFinding[] {
  const byDesign = new Map<string, Map<StockCategory, Set<string>>>();
  if (!row.checks || row.error !== undefined) return [];
  const designs = new Set(row.variantIds);
  for (const issue of row.issues) {
    // Only a known stock ID followed by the exact diagnostic key qualifies.
    // Unprefixed level issues also include custom probes and section checks.
    const [id, code, ...rest] = issue.split(':');
    if (!designs.has(id) || !rest.length) continue;
    const detail = rest.join(':');
    function record(category: StockCategory, message: string) {
      let findings = byDesign.get(id);
      if (!findings) byDesign.set(id, (findings = new Map()));
      let entries = findings.get(category);
      if (!entries) findings.set(category, (entries = new Set()));
      entries.add(message);
    }
    switch (code) {
      case 'missing-style':
        record('unsupported', mountLabel(detail));
        break;
      case 'unknown-facing':
        record('stock-data', 'Unknown facing for ' + mountLabel(detail));
        break;
      case 'unknown-location':
        record('stock-data', 'Unknown location for ' + mountLabel(detail));
        break;
      case 'category-style':
        record('stock-data', 'Estimated weapon type for ' + mountLabel(detail));
        break;
      case 'roster-disagreement':
        record('stock-data', 'Stock lists disagree');
        break;
      case 'studio':
      case 'board':
        record(
          'stock-placement',
          (code === 'studio' ? 'Studio' : 'Board') + ' · ' + detail,
        );
        break;
    }
  }
  return Array.from(byDesign, ([id, findings]) => ({
    id,
    problems: stockCategories.flatMap(({ key, label }) => {
      const details = findings.get(key);
      return details
        ? [{ key, label, detail: Array.from(details).join(', ') }]
        : [];
    }),
  }));
}
