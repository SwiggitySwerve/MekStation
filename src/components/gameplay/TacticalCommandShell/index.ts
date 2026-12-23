/**
 * Tactical Command Shell barrel — public exports for Wave 7 consumers.
 *
 * PR-A (this commit): types + slot registry hook only. The shell
 * component itself (which wraps GameplayLayout) ships in PR-B.
 */

export {
  TacticalCommandShell,
  useTacticalShell,
  useShellSlotRegistryContext,
  useElectedSpotters,
} from './TacticalCommandShell';

export { ShellSlot } from './ShellSlot';
