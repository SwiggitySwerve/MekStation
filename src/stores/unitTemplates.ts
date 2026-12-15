/**
 * BattleMech presets shared by both tab stores.
 * @spec openspec/specs/multi-unit-tabs/spec.md
 */
import { TechBase } from '@/types/enums/TechBase';
import { getWalkMPRange } from '@/utils/construction/mechWalkRange';

export const MECH_DESIGN_YEAR = {
  min: 2000,
  max: 3200,
  initial: 3145,
} as const;

/**
 * Template for creating new units
 */
export interface IMechTemplate {
  readonly id: string;
  readonly name: string;
  readonly tonnage: number;
  readonly techBase: TechBase;
  readonly walkMP: number;
  readonly year?: number;
}

/**
 * Default unit templates
 */
export const UNIT_TEMPLATES: readonly IMechTemplate[] = [
  {
    id: 'light',
    name: 'Light Mech',
    tonnage: 25,
    techBase: TechBase.INNER_SPHERE,
    walkMP: 8,
  },
  {
    id: 'medium',
    name: 'Medium Mech',
    tonnage: 50,
    techBase: TechBase.INNER_SPHERE,
    walkMP: 5,
  },
  {
    id: 'heavy',
    name: 'Heavy Mech',
    tonnage: 70,
    techBase: TechBase.INNER_SPHERE,
    walkMP: 4,
  },
  {
    id: 'assault',
    name: 'Assault Mech',
    tonnage: 100,
    techBase: TechBase.INNER_SPHERE,
    walkMP: 3,
  },
];

export const DEFAULT_UNIT_TEMPLATE = UNIT_TEMPLATES[1];

export function mechTemplateFor(
  tonnage: number,
  techBase: TechBase,
  walkMP?: number,
): IMechTemplate {
  const preset = UNIT_TEMPLATES.find((item) => item.tonnage === tonnage);
  const range = getWalkMPRange(tonnage);
  const speed = walkMP ?? preset?.walkMP ?? DEFAULT_UNIT_TEMPLATE.walkMP;
  return {
    id: preset?.id ?? 'custom',
    name: preset?.name ?? `${tonnage} t Mech`,
    tonnage,
    techBase,
    walkMP: Math.max(range.min, Math.min(speed, range.max)),
  };
}
