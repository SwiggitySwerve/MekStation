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
 */
export type OpponentIntelTier =
  | 'gm' // privileged: exact state + pilot identity; never sent to a player
  | 'exact' // open information — all visible enemy state shown
  | 'rough' // banded values; name visible, chassis and numbers hidden
  | 'last-known' // snapshot of prior visibility; may be outdated
  | 'silhouette' // Light/Medium/Heavy/Assault only — no name/chassis
  | 'hidden' // token absent or blank; no state exposed
  | 'unknown'; // never observed

/** ID of a unit token on the board. */
export type UnitId = string;

/** ID of a player participating in the match. */
export type PlayerId = string;
