/** The player names one offer; the source holds its price and its person. */
import { z } from 'zod';

import { soloHeadSchema, soloRequestIdSchema } from './SoloCampaign';

export const soloHiringSchema = z.strictObject({
  kind: z.literal('Hire'),
  expected: soloHeadSchema,
  offerId: soloRequestIdSchema,
});
