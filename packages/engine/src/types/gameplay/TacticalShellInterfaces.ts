/** What the battle screen is showing: a battle, a replay, a watched battle or the GM view. */
export type ShellMode = 'combat' | 'replay' | 'spectator' | 'gm';

/**
 * Per-opponent visibility tier — drives intel projection in target
 * inspectors, tokens, event feed, and replay.
 *
 * Per the opponent-intel spec, redaction SHALL occur in the data adapter
 * feeding the screen, NEVER in CSS visibility. Hidden exact state SHALL
 * not be recoverable from labels, tooltips, DOM text, ARIA text, or test
 * ids.
 *
 * Tier semantics (most → least information):
 *   'gm'         — privileged GM/referee view: exact state + pilot
 *                  identity + private notes. Never flows to player shell.
 *   'exact'      — open information: all visible enemy state shown.
 *   'rough'      — band-quantized values (e.g. "lightly damaged"); name
 *                  visible, chassis and numeric fields hidden.
 *   'last-known' — stale snapshot from last observation; may be outdated.
 *   'silhouette' — chassis weight class only (Light/Medium/Heavy/Assault);
 *                  name and chassis designator NOT shown.
 *   'hidden'     — token absent or blank; no combat state exposed.
 *   'unknown'    — unit never observed; completely opaque.
 */
export type OpponentIntelTier =
  | 'gm' // privileged: exact state + pilot identity + private metadata
  | 'exact' // open information — all visible enemy state shown
  | 'rough' // band-quantized values (e.g. "lightly damaged")
  | 'last-known' // stale snapshot of prior visibility
  | 'silhouette' // weight-class silhouette only — no name/chassis
  | 'hidden' // token absent or blank; no state exposed
  | 'unknown'; // never observed

/** ID of a unit token on the board. */
export type UnitId = string;

/** ID of a player participating in the match. */
export type PlayerId = string;
