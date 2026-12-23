/**
 * Unit Loader Service
 *
 * Main entry point for the UnitLoaderService module.
 * This file barrel-exports all functionality from the modularized implementation.
 */

// Type definitions
export type { IRawSerializedUnit, FamilyEditorState } from './types';

// Main service class
export { UnitLoaderService, unitLoaderService } from './unitLoader';

// Schema-bridge contract adapter (PR-A2). Use `parseUnit` / `safeParseUnit`
// at any new JSON-parse boundary instead of casting `as IRawSerializedUnit`
// — drift fails loudly with a Zod issue path.
export { parseUnit } from './unitContractAdapter';
