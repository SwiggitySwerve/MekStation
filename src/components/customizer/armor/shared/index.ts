/**
 * Shared Armor Diagram Components
 */

// Re-export from canonical location (src/components/armor/shared/)
export {
  ArmorStatusLegend,
  ArmorDiagramInstructions,
} from '@/components/armor/shared/ArmorStatusLegend';

// Re-export existing shared modules
export * from './MechSilhouette';
export * from './ArmorFills';
export * from './VariantStyles';
export * from './VariantLocationRenderer';
export * from './VariantConstants';
