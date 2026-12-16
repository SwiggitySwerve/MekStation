import { formatTons } from '@/utils/formatting';
import { formatTonnage } from '@/utils/physical/tonnage';

/** The caller owns mass precision and the displayed unit (t or kg). */
export function overweightHeading(amount: string): string {
  return `Overweight by ${amount}`;
}

/** Customizer copy only; validation rules retain their original messages. */
export function formatValidationMessage(message: string): string {
  const formatted = message
    .replace(
      /\b(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)\s*(?:tons?|t)\b/gi,
      (_, used: string, max: string) =>
        `${formatTonnage(Number(used), 1)} / ${formatTons(Number(max))}`,
    )
    .replace(/\b(\d+(?:\.\d+)?)\s*(?:tons?|t)\b/gi, (_, tons: string) =>
      formatTons(Number(tons)),
    );
  return !/[.!?]$/.test(formatted.trim()) ? `${formatted.trim()}.` : formatted;
}
