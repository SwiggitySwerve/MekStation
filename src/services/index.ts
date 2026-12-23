/**
 * Service Layer Registry
 *
 * Central access point for all application services.
 * Services are instantiated as singletons.
 *
 * @spec openspec/specs/unit-services/spec.md
 * @spec openspec/specs/equipment-services/spec.md
 * @spec openspec/specs/construction-services/spec.md
 * @spec openspec/specs/persistence-services/spec.md
 */

// Re-export common types and errors
export * from '@/services/common';

// Re-export persistence services
export * from '@/services/persistence';

// Re-export equipment services
export * from '@/services/equipment';

// Re-export unit services
export * from '@/services/units';

// Re-export construction services
export * from '@/services/construction';

// Re-export conversion services
export * from '@/services/conversion';

// Re-export asset services
export * from './assets';

// Re-export pilot services
export * from '@/services/pilots';

// Re-export game resolution services
export * from '@/services/game-resolution';

export {
  initializeServices,
  services,
  shutdownServices,
} from '@/services/serviceRegistry';
