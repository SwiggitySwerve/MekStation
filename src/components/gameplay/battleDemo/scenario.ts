/**
 * Switchback Pass: a scripted two-turn training vignette. A friendly lance
 * holds the west bank of a creek valley while an opposing lance pushes down a
 * ridge road. The default 1v1 duel teaches initiative, ground and jump
 * movement, a miss, armor and internal hits, a destroyed center torso, heat and
 * a result; the 2v2 and 4v4 casts add real action on both sides around the same
 * duel.
 *
 * Actions are scripted against a fixed catalog. Nothing here reads a game session, rolls dice or
 * writes logs, so each call returns the same frames.
 * @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md
 */
import {
  GRAVEL,
  demoCast,
  type IDemoProfile,
  type IDemoWeaponSpec,
} from './scenario.cast';
import { createDemoLedger } from './scenario.ledger';
import { switchbackPassTerrain } from './scenario.terrain';
import { scriptDecisiveTurn, scriptOpeningTurn } from './scenario.turns';
import { type DemoTeamSize, type IDemoScenario } from './types';

/** The default duel fits a small board; the full lances get one more ring. */
const RADIUS: Readonly<Record<DemoTeamSize, number>> = { 1: 5, 2: 5, 4: 6 };

export function createDemoScenario(
  teamSize: DemoTeamSize,
  catalog: readonly IDemoWeaponSpec[],
): IDemoScenario {
  const radius = RADIUS[teamSize];
  const cast = demoCast(teamSize);
  const fielded = (profile: IDemoProfile): boolean => cast.includes(profile);
  const ledger = createDemoLedger(cast, radius, catalog);

  scriptOpeningTurn(ledger, fielded);
  scriptDecisiveTurn(ledger, fielded);
  const steps = ledger.end(
    'Switchback Pass held',
    fielded(GRAVEL)
      ? 'Bramble is down. The enemy retreats up the ridge.'
      : 'Bramble lost its center torso. Lantern survives.',
  );

  return {
    teamSize,
    radius,
    terrain: switchbackPassTerrain(radius),
    steps,
  };
}
