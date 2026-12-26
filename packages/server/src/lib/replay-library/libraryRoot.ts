/**
 * The folder that holds `simulation-reports/`: `cwd` when given, else
 * `REPLAY_LIBRARY_ROOT`, else the working folder. The packaged desktop app sets
 * the variable, because its server works in the install folder, which an update
 * deletes and which is read-only on some systems. `npm start` sets it too: its
 * working folder is deleted by every build. Anything else the server keeps
 * belongs beside the database, or needs such a variable and a line in
 * scripts/next/keep-saves.mjs.
 */
export function replayLibraryRoot(cwd?: string): string {
  return cwd ?? (process.env.REPLAY_LIBRARY_ROOT || process.cwd());
}

/**
 * Whether a finished game is written to disk. A test writes only when it names
 * its own folder; otherwise it would leave files in the repository.
 */
export function shouldPersistToDisk(cwdProvided: boolean): boolean {
  return cwdProvided || process.env.NODE_ENV !== 'test';
}
