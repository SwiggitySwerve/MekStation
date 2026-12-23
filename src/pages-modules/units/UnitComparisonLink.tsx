/** @spec openspec/changes/complete-designer-journey/specs/unit-comparison/spec.md */
import Link from 'next/link';

import type { UnitFamily } from '@/types/unit/UnitIndex';

import {
  buildDesignCompareHref,
  buildStockCompareHref,
} from '@/pages-modules/compare/designCompareRoute';

type ComparisonTarget =
  | {
      readonly source: 'canonical';
      readonly id: string;
      readonly family: UnitFamily;
    }
  | {
      readonly source: 'custom';
      readonly id: string;
      readonly version: number;
    };

export function UnitComparisonLink(
  target: ComparisonTarget,
): React.ReactElement {
  const stock = target.source === 'canonical';
  const href = stock
    ? buildStockCompareHref(target.id, target.family)
    : buildDesignCompareHref({ id: target.id, version: target.version });
  return (
    <Link
      href={href}
      prefetch={false}
      className="border-border-theme text-text-theme-primary hover:border-accent focus-visible:ring-accent inline-flex min-h-10 items-center justify-center rounded-md border px-3 text-sm font-medium focus-visible:ring-2"
    >
      {stock ? 'Compare with saved design' : 'Compare design'}
    </Link>
  );
}
