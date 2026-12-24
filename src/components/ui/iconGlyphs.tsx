import { battleGlyphs } from './iconGlyphs.battle';
import { campaignGlyphs } from './iconGlyphs.campaign';
import { generalGlyphs } from './iconGlyphs.general';

/** Every named drawing of the app, on a 24-unit grid with 2-unit strokes. AppIcon.RULES.md says what each name stands for. */
export const iconGlyphs = {
  ...generalGlyphs,
  ...campaignGlyphs,
  ...battleGlyphs,
};
