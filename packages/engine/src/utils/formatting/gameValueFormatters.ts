/**
 * Game Value Formatters
 *
 * Formats tonnage for display.
 *
 * @module utils/formatting/gameValueFormatters
 */

import { formatTonnage } from '@/utils/physical/tonnage';

/** Keep the requested minimum decimals, showing hundredths when significant. */
export function formatTons(tons: number, precision = 1): string {
  const formatted = formatTonnage(
    tons,
    precision <= 0 ? 0 : precision >= 2 ? 2 : 1,
  );
  return formatted === '—' ? formatted : `${formatted} t`;
}
