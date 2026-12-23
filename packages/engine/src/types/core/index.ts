/**
 * Core Types barrel export
 * Central export point for all core interfaces.
 */

// Base entity interfaces
export * from './IIdentifiable';
export * from './IEntity';
export * from './ITechBaseEntity';
export * from './IPlaceableComponent';
export * from './IValuedComponent';
export * from './ITemporalEntity';

// Re-export enums for convenience
export * from '../enums';

// Legacy type aliases for backward compatibility
export type EntityId = string;
