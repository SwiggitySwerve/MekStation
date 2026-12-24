import Link from 'next/link';

import type { UnitFamily } from '@/types/unit/UnitIndex';

import { buttonClasses } from '@/components/ui';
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
    <Link href={href} prefetch={false} className={buttonClasses()}>
      {stock ? 'Compare With Saved Design' : 'Compare Design'}
    </Link>
  );
}
