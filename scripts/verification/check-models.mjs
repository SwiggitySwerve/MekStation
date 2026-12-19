#!/usr/bin/env node
// Run the complete optional offline suite or name case IDs after the path.
// node --stack-size=6400 scripts/verification/check-models.mjs <package-dir>
// node scripts/verification/check-models.mjs --list
import { cases } from './cases.mjs';
import { cases as reconnect } from './combat-reconnect/cases.mjs';
import { runModels } from './model-runner.mjs';

await runModels([...reconnect, ...cases]);
