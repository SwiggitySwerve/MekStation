/**
 * Shared presentation classes for the attack planning band. Colours come from
 * the tactical HUD's semantic tokens in `src/styles/globals.css` (steel
 * surfaces, pale type, fine dividers, amber for the primary choice); the
 * consequence tones reuse its cyan (risk) and soft coral (certain) hues.
 */

import type { AppIconName } from '@/components/ui/AppIcon';

import type { IThresholdChip } from './composer.types';

/** Section heading: small, tracked, muted. */
export const SECTION_LABEL =
  'text-[10px] font-semibold tracking-[0.12em] text-tactical-text-muted uppercase';

/** Keyboard focus ring shared by every control in the band. */
export const FOCUS_RING =
  'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-tactical-primary focus:outline-none';

/** Text colour per threshold consequence (paired with glyphs, never alone). */
export const CONSEQUENCE_TEXT: Record<IThresholdChip['state'], string> = {
  safe: 'text-tactical-text',
  risk: 'text-tactical-allied',
  auto: 'text-tactical-opposing',
};

/** Non-color-only state glyphs so consequence states survive CVD / grayscale. */
export const CONSEQUENCE_GLYPH: Record<IThresholdChip['state'], AppIconName> = {
  safe: 'info',
  risk: 'warning',
  auto: 'close',
};

/** Spoken consequence, for places that show the colour and glyph alone. */
export const CONSEQUENCE_LABEL: Record<IThresholdChip['state'], string> = {
  safe: 'below thresholds',
  risk: 'threshold roll',
  auto: 'automatic threshold effect',
};

const CONSEQUENCE_RANK: Record<IThresholdChip['state'], number> = {
  safe: 0,
  risk: 1,
  auto: 2,
};

/** The most severe consequence among the threshold chips. */
export function worstChipState(
  chips: readonly IThresholdChip[],
): IThresholdChip['state'] {
  return chips.reduce<IThresholdChip['state']>(
    (worst, chip) =>
      CONSEQUENCE_RANK[chip.state] > CONSEQUENCE_RANK[worst]
        ? chip.state
        : worst,
    'safe',
  );
}
