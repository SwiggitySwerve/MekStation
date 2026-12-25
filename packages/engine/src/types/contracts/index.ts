/**
 * Schema contracts.
 *
 * The Zod schemas under `./generated/*.zod.ts` are generated from the
 * canonical JSON Schemas at `public/data/equipment/_schema/*.json` via
 * `npm run schema:gen`. The catalog converters validate the same
 * JSON Schemas with `scripts/unit-conversion/schema.ts`.
 *
 * PR-A1 shipped only the weapon shape through this barrel. PR-A2 wires
 * all 6 shapes (weapon + unit + ammunition + electronics + misc-equipment
 * + physical-weapon) so consumers can migrate boundary parses incrementally.
 *
 * Naming convention:
 *  - `WeaponContract`  — runtime Zod schema (parse/safeParse)
 *  - `IWeaponContract` — inferred TypeScript type (boundary shape)
 *
 * Rich domain interfaces (e.g. `IWeapon` in `packages/engine/src/types/equipment/...`)
 * remain the in-memory shape. Contracts are the parse boundary; an
 * adapter layer bridges contract -> domain incrementally so the existing
 * 167 `as any` / `as unknown` casts can migrate file-by-file. PR-A2
 * lands the first such adapter for the unit shape (see
 * `packages/engine/src/services/units/unitLoaderService/unitContractAdapter.ts`).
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
