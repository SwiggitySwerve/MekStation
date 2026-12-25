/** The player names one offer; the source holds its price and its design. */
import { z } from 'zod';

import { soloHeadSchema, soloRequestIdSchema } from './SoloCampaign';

export const soloUnitPurchaseSchema = z.strictObject({
  kind: z.literal('Buy'),
  expected: soloHeadSchema,
  offerId: soloRequestIdSchema,
});
