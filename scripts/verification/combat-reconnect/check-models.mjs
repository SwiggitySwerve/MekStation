#!/usr/bin/env node
// Optional offline design aid. Checks the combat reconnect models with a local,
// already unpacked copy of tla@0.0.22. Never fetches or installs anything and
// is not part of npm scripts, Jest or CI.
// @spec openspec/specs/multiplayer-server/spec.md
// @spec openspec/changes/adopt-combat-journal-cutover-and-gm-rewind/specs/gm-combat-interventions/spec.md
//
// Usage: node --stack-size=6400 check-models.mjs <package-dir> [case-id ...]
//        node check-models.mjs --list
import { runModels } from '../model-runner.mjs';
import { cases } from './cases.mjs';

await runModels(cases);
