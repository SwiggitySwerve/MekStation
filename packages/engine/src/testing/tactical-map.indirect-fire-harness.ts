import {
  tacticalMapForwardObserverIndirectFireCombatState,
  tacticalMapINarcBeaconIndirectFireCombatState,
  tacticalMapIndirectFireCombatState,
  tacticalMapIndirectFireHexTerrain,
  tacticalMapIndirectFireSelectedWeaponIds,
  tacticalMapIndirectFireTargetId,
  tacticalMapIndirectFireTokens,
  tacticalMapNarcBeaconIndirectFireCombatState,
  tacticalMapNarcBeaconIndirectFireTokens,
  tacticalMapSemiGuidedTagIndirectFireCombatState,
  tacticalMapSemiGuidedTagIndirectFireSelectedWeaponIds,
} from './tactical-map.indirect-fire-scenario';
import {
  tacticalMapSpotterSkillIndirectFireCombatState,
  tacticalMapSpotterSkillIndirectFireHexTerrain,
  tacticalMapSpotterSkillIndirectFireSelectedWeaponIds,
  tacticalMapSpotterSkillIndirectFireTargetId,
  tacticalMapSpotterSkillIndirectFireTokens,
} from './tactical-map.indirect-fire-spotter-skill-scenario';

const selectedHex = { q: 0, r: 0 } as const;

export const tacticalMapIndirectFireHarnessScenarios = {
  'forward-observer-indirect-fire': {
    selectedWeaponIds: tacticalMapIndirectFireSelectedWeaponIds,
    targetUnitId: tacticalMapIndirectFireTargetId,
    tokens: tacticalMapIndirectFireTokens,
    combatState: tacticalMapForwardObserverIndirectFireCombatState,
    selectedHex,
    hexTerrain: tacticalMapIndirectFireHexTerrain,
  },
  'inarc-beacon-indirect-fire': {
    selectedWeaponIds: tacticalMapIndirectFireSelectedWeaponIds,
    targetUnitId: tacticalMapIndirectFireTargetId,
    tokens: tacticalMapNarcBeaconIndirectFireTokens,
    combatState: tacticalMapINarcBeaconIndirectFireCombatState,
    selectedHex,
    hexTerrain: tacticalMapIndirectFireHexTerrain,
  },
  'indirect-fire-spotter': {
    selectedWeaponIds: tacticalMapIndirectFireSelectedWeaponIds,
    targetUnitId: tacticalMapIndirectFireTargetId,
    tokens: tacticalMapIndirectFireTokens,
    combatState: tacticalMapIndirectFireCombatState,
    selectedHex,
    hexTerrain: tacticalMapIndirectFireHexTerrain,
  },
  'indirect-fire-spotter-skill': {
    selectedWeaponIds: tacticalMapSpotterSkillIndirectFireSelectedWeaponIds,
    targetUnitId: tacticalMapSpotterSkillIndirectFireTargetId,
    tokens: tacticalMapSpotterSkillIndirectFireTokens,
    combatState: tacticalMapSpotterSkillIndirectFireCombatState,
    selectedHex,
    hexTerrain: tacticalMapSpotterSkillIndirectFireHexTerrain,
  },
  'narc-beacon-indirect-fire': {
    selectedWeaponIds: tacticalMapIndirectFireSelectedWeaponIds,
    targetUnitId: tacticalMapIndirectFireTargetId,
    tokens: tacticalMapNarcBeaconIndirectFireTokens,
    combatState: tacticalMapNarcBeaconIndirectFireCombatState,
    selectedHex,
    hexTerrain: tacticalMapIndirectFireHexTerrain,
  },
  'semi-guided-tag-indirect-fire': {
    selectedWeaponIds: tacticalMapSemiGuidedTagIndirectFireSelectedWeaponIds,
    targetUnitId: tacticalMapIndirectFireTargetId,
    tokens: tacticalMapNarcBeaconIndirectFireTokens,
    combatState: tacticalMapSemiGuidedTagIndirectFireCombatState,
    selectedHex,
    hexTerrain: tacticalMapIndirectFireHexTerrain,
  },
} as const;
