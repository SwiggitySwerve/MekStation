/**
 * Schema contracts.
 *
 * The Zod schemas under `./generated/*.zod.ts` are generated from the
 * canonical JSON Schemas at `public/data/equipment/_schema/*.json` via
 * `npm run schema:gen`. The catalog converters validate the same
 * JSON Schemas with `scripts/unit-conversion/schema.ts`.
 *
 * Contracts are the parse boundary; the domain interfaces (e.g. `IWeapon` in
 * `packages/engine/src/types/equipment/...`) are the in-memory shape. For
 * units, `services/units/unitLoaderService/unitContractAdapter.ts` turns one
 * into the other.
 */

import type { z } from 'zod';

import type { UnitContract } from './generated/unit.zod';

// Re-export the runtime schemas under the canonical contract names.
export { AmmunitionContract } from './generated/ammunition.zod';
export { ElectronicsContract } from './generated/electronics.zod';
export { MiscEquipmentContract } from './generated/misc-equipment.zod';
export { NameMappingsContract } from './generated/name-mappings.zod';
export { PhysicalWeaponContract } from './generated/physical-weapon.zod';
export { SourceProvenanceContract } from './generated/source-provenance.zod';
export { TechnologyAdvancementsContract } from './generated/technology-advancements.zod';
export { UnitContract } from './generated/unit.zod';
export { WeaponContract } from './generated/weapon.zod';

export type IUnitContract = z.infer<typeof UnitContract>;
