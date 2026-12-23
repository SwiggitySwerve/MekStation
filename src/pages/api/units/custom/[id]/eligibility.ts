/**
 * GET /api/units/custom/:id/eligibility
 *
 * Combat and Solo enrollment eligibility of one saved custom design.
 *
 * @spec openspec/changes/enable-saved-custom-unit-combat/specs/custom-unit-combat/spec.md
 */
import { handleCustomDesignEligibility } from '@/pages-modules/api/customDesignEligibilityRoute';

export default handleCustomDesignEligibility;
