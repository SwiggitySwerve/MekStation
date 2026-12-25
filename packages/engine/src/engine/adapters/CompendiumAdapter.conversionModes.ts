import type { MovementConversionMode } from '@/types/gameplay/HexGridInterfaces';

import {
  normalizedKey,
  normalizedStringFields,
  numberField,
  recordField,
  stringField,
} from './CompendiumAdapter.fields';

const CONVERSION_MODE_FIELDS = [
  'conversionMode',
  'currentConversionMode',
  'entityConversionMode',
  'megamekConversionMode',
  'convertedMode',
  'mode',
] as const;

type LamConversionMode = 'mek' | 'airmek' | 'fighter';

/**
 * A LAM's mode, else the one its movement mode belongs to
 * (LandAirMek.java:567-575).
 */
export function lamConversionModeFromUnitData(
  unitData: Record<string, unknown>,
): LamConversionMode {
  const explicit = explicitModeFromUnitData(unitData, lamModeFromKey);
  if (explicit) return explicit;

  switch (movementModeKeyFromUnitData(unitData)) {
    case 'aerodyne':
    case 'aerospace':
    case 'fighter':
    case 'wheeled':
      return 'fighter';
    case 'wige':
    case 'airmek':
      return 'airmek';
    default:
      return 'mek';
  }
}

/**
 * A QuadVee's mode, else the one its movement mode belongs to
 * (QuadVee.java:367-374).
 */
export function quadVeeConversionModeFromUnitData(
  unitData: Record<string, unknown>,
): MovementConversionMode {
  const explicit = explicitModeFromUnitData(unitData, quadVeeModeFromKey);
  if (explicit) return explicit;

  const movementMode = movementModeKeyFromUnitData(unitData);
  return movementMode === 'tracked' || movementMode === 'wheeled'
    ? movementMode
    : 'mek';
}

/**
 * The first recorded mode the unit has. A mode it lacks is skipped, as
 * setConversionMode does (LandAirMek.java:601-615, QuadVee.java:378-391).
 */
function explicitModeFromUnitData<Mode>(
  unitData: Record<string, unknown>,
  modeFromKey: (key: string) => Mode | undefined,
): Mode | undefined {
  const movement = recordField(unitData.movement);
  const numericMode =
    numberField(unitData, ...CONVERSION_MODE_FIELDS) ??
    numberField(movement, ...CONVERSION_MODE_FIELDS);
  if (numericMode !== undefined) return modeFromKey(String(numericMode));

  for (const key of [
    ...normalizedStringFields(unitData, ...CONVERSION_MODE_FIELDS),
    ...normalizedStringFields(movement, ...CONVERSION_MODE_FIELDS),
  ]) {
    const mode = modeFromKey(key);
    if (mode !== undefined) return mode;
  }
  return undefined;
}

function lamModeFromKey(key: string): LamConversionMode | undefined {
  if (key === '0' || key === 'mek' || key === 'mech') return 'mek';
  if (key === '1' || key.includes('airmek') || key.includes('airmech')) {
    return 'airmek';
  }
  if (key === '2' || key.includes('fighter') || key.includes('aerodyne')) {
    return 'fighter';
  }
  return undefined;
}

function quadVeeModeFromKey(key: string): MovementConversionMode | undefined {
  if (key === '0' || key === 'mek' || key === 'mech') return 'mek';
  if (key === 'tracked' || key === 'wheeled') return key;
  if (key === '1' || key.includes('vehicle')) return 'vehicle';
  return undefined;
}

function movementModeKeyFromUnitData(
  unitData: Record<string, unknown>,
): string {
  const movement = recordField(unitData.movement);
  return (
    normalizedKey(
      stringField(unitData, 'motionType', 'motiveType', 'movementType'),
    ) ||
    normalizedKey(
      stringField(movement, 'motionType', 'motiveType', 'movementType'),
    )
  );
}
