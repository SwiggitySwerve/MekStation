import { UNOFFICIAL_RULES_LEVEL } from '@/utils/construction/unitTechnologyDecoder';
import {
  isStillUnofficial,
  type IRulesLevelSource,
} from '@/utils/serialization/unofficialRulesLevel';

export interface RecordSheetUnitIdentityInput {
  id: string;
  name: string;
  chassis: string;
  model: string;
  techBase: string;
  rulesLevel: string;
  year: number;
}

export interface RecordSheetUnitIdentityWithTonnageInput extends RecordSheetUnitIdentityInput {
  tonnage: number;
}

function buildRecordSheetNameParts(
  input: Pick<RecordSheetUnitIdentityInput, 'name' | 'chassis' | 'model'>,
): { chassis: string; model: string } {
  // Only legacy name-only inputs need splitting. A supplied chassis can
  // contain spaces and an empty model is a legitimate design identity.
  if (input.chassis) return { chassis: input.chassis, model: input.model };
  const [chassis, ...model] = input.name.split(' ');
  return {
    chassis: chassis || 'Unknown',
    model: input.model || model.join(' ') || 'Custom',
  };
}

export function buildRecordSheetUnitIdentity(
  input: RecordSheetUnitIdentityWithTonnageInput &
    Omit<IRulesLevelSource, 'rulesLevel'> & {
      /** The editor state, where a builder gets it whole. */
      readonly source?: object;
    },
): {
  id: string;
  name: string;
  chassis: string;
  model: string;
  tonnage: number;
  techBase: string;
  rulesLevel: string;
  era: string;
} {
  const { chassis, model } = buildRecordSheetNameParts(input);
  const stored = (input.source ?? input) as IRulesLevelSource;
  return {
    id: input.id,
    name: input.name,
    chassis,
    model,
    tonnage: input.tonnage,
    techBase: String(input.techBase),
    rulesLevel: isStillUnofficial(stored)
      ? UNOFFICIAL_RULES_LEVEL
      : String(input.rulesLevel),
    era: `Year ${input.year}`,
  };
}
