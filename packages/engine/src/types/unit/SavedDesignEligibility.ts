/**
 * Client-safe wire shape for a saved custom design's combat and Solo
 * enrollment eligibility (`GET /api/units/custom/:id/eligibility`).
 *
 * The verdicts are computed on the server by the real combat parser and the
 * real Solo enrollment check; this module only describes the answer. It
 * carries no construction data.
 *
 * @spec openspec/changes/enable-saved-custom-unit-combat/specs/custom-unit-combat/spec.md
 * @spec openspec/specs/campaign-authority/spec.md
 */
import { z } from 'zod';

export enum SavedDesignEligibilityReason {
  /** Combat has no construction contract for this unit type. */
  UNSUPPORTED_UNIT_TYPE = 'unsupported-unit-type',
  /** Combat supports the unit type but not this configuration. */
  UNSUPPORTED_CONFIGURATION = 'unsupported-configuration',
  /** The type is supported but the saved construction fails the combat check. */
  INVALID_CONSTRUCTION = 'invalid-construction',
  /** Solo refuses because the design cannot enter combat at all. */
  NOT_COMBAT_ELIGIBLE = 'not-combat-eligible',
  /** The design can fight, but Solo enrollment refuses its unit family. */
  FAMILY_NOT_ENROLLABLE = 'family-not-enrollable',
  /** The design cannot prove which saved revision Solo would pin. */
  NO_SAVED_VERSION = 'no-saved-version',
  /** Solo enrollment refused for another reason; the message is its own. */
  ENROLLMENT_REFUSED = 'enrollment-refused',
}

const text = z.string().min(1);

export const savedDesignVerdictSchema = z.discriminatedUnion('eligible', [
  z.strictObject({ eligible: z.literal(true), message: text }),
  z.strictObject({
    eligible: z.literal(false),
    reason: z.enum(SavedDesignEligibilityReason),
    message: text,
    nextStep: text,
  }),
]);

export const savedDesignEligibilitySchema = z.strictObject({
  designId: text,
  name: z.string(),
  unitType: z.string(),
  currentVersion: z.number(),
  combat: savedDesignVerdictSchema,
  solo: savedDesignVerdictSchema,
});

export type ISavedDesignVerdict = z.infer<typeof savedDesignVerdictSchema>;
export type ISavedDesignEligibility = z.infer<
  typeof savedDesignEligibilitySchema
>;

export function isSavedDesignEligibility(
  value: unknown,
): value is ISavedDesignEligibility {
  return savedDesignEligibilitySchema.safeParse(value).success;
}
