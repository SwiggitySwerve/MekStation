import { runMovementPhase as movement } from './movement';
import {
  runEarlyPhysicalAttackPhase as earlyPhysicalAttack,
  runPhysicalAttackPhase as physicalAttack,
} from './physicalAttack';
import { runPSRPhase as psr, runHeatPhase as heat } from './postCombat';
import { withRunManifests } from './runManifests';
import { runAttackPhase as weaponAttack } from './weaponAttack';

export const runMovementPhase = withRunManifests(movement);
export const runEarlyPhysicalAttackPhase =
  withRunManifests(earlyPhysicalAttack);
export const runAttackPhase = withRunManifests(weaponAttack);
export const runPhysicalAttackPhase = withRunManifests(physicalAttack);
export const runPSRPhase = withRunManifests(psr);
export const runHeatPhase = withRunManifests(heat);
export { runControlRollPhase } from './controlRolls';
