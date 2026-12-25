/**
 * The folder that holds `simulation-reports/`: `cwd` when given, else
 * `REPLAY_LIBRARY_ROOT`, else the working folder. The packaged desktop app sets
 * the variable, because its server works in the install folder, which an update
 * deletes and which is read-only on some systems.
 */
export function replayLibraryRoot(cwd?: string): string {
  return cwd ?? (process.env.REPLAY_LIBRARY_ROOT || process.cwd());
}
