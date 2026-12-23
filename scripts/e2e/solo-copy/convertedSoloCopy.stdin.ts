#!/usr/bin/env npx tsx
/**
 * TEST-ONLY entry for the Phase 4 converted-copy fixture. Run with
 * NODE_ENV=test and one JSON request on stdin (see
 * `runConvertedSoloCopyStdin`). Never put the credential in an argument,
 * environment variable or file. Errors print only their message.
 */
import { runConvertedSoloCopyStdin } from './convertedSoloCopy';

runConvertedSoloCopyStdin(process.stdin, process.stdout).catch(
  (error: unknown) => {
    process.stderr.write(
      `${error instanceof Error ? error.message : 'Conversion failed'}\n`,
    );
    process.exitCode = 1;
  },
);
