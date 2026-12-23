#!/usr/bin/env node
// Optional offline design aid. Checks the combat reconnect models with a local,
// already unpacked copy of tla@0.0.22. Never fetches or installs anything and
// is not part of npm scripts, Jest or CI.
//
// Usage: node --stack-size=6400 check-models.mjs <package-dir> [case-id ...]
//        node check-models.mjs --list
import { runModels } from '../model-runner.mjs';
import { cases } from './cases.mjs';

await runModels(cases);
