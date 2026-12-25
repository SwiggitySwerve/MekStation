/**
 * Giving up a unit: a sale at the price the player saw, or the choice between
 * the employer's money and the wreck. The source works out every amount.
 */
import { z } from 'zod';

import { soloHeadSchema, soloRequestIdSchema } from './SoloCampaign';

export const soloUnitSaleSchema = z.strictObject({
  kind: z.literal('Sell'),
  expected: soloHeadSchema,
  unitId: soloRequestIdSchema,
  price: z.int().nonnegative(),
});

export const soloWreckChoiceSchema = z.strictObject({
  kind: z.literal('ChooseWreck'),
  expected: soloHeadSchema,
  unitId: soloRequestIdSchema,
  choice: z.enum(['money', 'wreck']),
});
