/**
 * Barrel export for the SPAPicker module.
 *
 * Phase 5 consumers import via `@/components/spa/SPAPicker`. Internals
 * (subcomponents, stub designation registry) are exported too so Wave
 * 2a/2b can compose alternate layouts on top of the same primitives.
 */

export { SPAPicker } from './SPAPicker';

export { SPA_CATEGORY_DOT_CLASSES, SPA_CATEGORY_LABELS } from './types';
