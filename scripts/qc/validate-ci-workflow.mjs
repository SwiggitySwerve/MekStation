#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { STATIC_CHECKS } from '../ci/static-checks.mjs';
import {
  requiredAggregatorNeeds,
  requiredPackageScripts,
  requiredProtectedContexts,
  requiredStaticChecks,
  requiredWorkflowJobContracts,
  requiredWorkflowTokens,
} from './ci-workflow-contracts.mjs';
import {
  parseWorkflowJobs,
  validateJobTokens,
  validateStaticChecks,
} from './ci-workflow-parser.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..');

const workflowPath =
  process.env.MEKSTATION_PR_WORKFLOW_PATH ??
  path.join(repoRoot, '.github', 'workflows', 'pr-checks.yml');
const packageJsonPath =
  process.env.MEKSTATION_PACKAGE_JSON_PATH ??
  path.join(repoRoot, 'package.json');

function parseArgs(argv) {
  return { json: argv.includes('--json') };
}

function issue(code, message, details = {}) {
  return { code, message, ...details };
}

function readText(filePath) {
  return fs.readFileSync(filePath, 'utf8');
}

function readJson(filePath) {
  return JSON.parse(readText(filePath));
}

function validateTokens(text, contract, errors, kind) {
  const missing = contract.tokens.filter((token) => !text.includes(token));
  if (missing.length > 0) {
    errors.push(
      issue(
        `${kind}-token-missing`,
        `${contract.id} is missing ${missing.join(', ')}`,
        { id: contract.id, missing },
      ),
    );
  }
  return { id: contract.id, tokenCount: contract.tokens.length };
}

function validatePackageScript(contract, scripts, errors) {
  const command = scripts[contract.id];
  if (!command) {
    errors.push(
      issue(
        'package-script-missing',
        `Required package script ${contract.id} is missing.`,
        { scriptId: contract.id },
      ),
    );
    return { scriptId: contract.id, tokenCount: contract.tokens.length };
  }

  for (const token of contract.tokens) {
    if (!command.includes(token)) {
      errors.push(
        issue(
          'package-script-token-missing',
          `${contract.id} must include ${token}.`,
          { scriptId: contract.id, token },
        ),
      );
    }
  }

  return { scriptId: contract.id, tokenCount: contract.tokens.length };
}

/** Checks a workflow text and a parsed package.json against the contracts. */
export function checkCiWorkflow(workflow, packageJson) {
  const errors = [];
  const workflowJobs = parseWorkflowJobs(workflow, errors);
  validateStaticChecks(
    workflowJobs,
    STATIC_CHECKS,
    requiredStaticChecks,
    errors,
  );

  const workflowContracts = requiredWorkflowTokens.map((contract) =>
    validateTokens(workflow, contract, errors, 'workflow'),
  );
  const workflowJobContracts = requiredWorkflowJobContracts.map((contract) =>
    validateJobTokens(workflowJobs, contract, errors),
  );

  const rawAggregatorNeeds = workflowJobs['lint-and-test']?.needs;
  const aggregatorNeeds = Array.isArray(rawAggregatorNeeds)
    ? rawAggregatorNeeds
    : typeof rawAggregatorNeeds === 'string'
      ? [rawAggregatorNeeds]
      : [];
  for (const jobId of requiredAggregatorNeeds) {
    if (!aggregatorNeeds.includes(jobId)) {
      errors.push(
        issue(
          'aggregator-need-missing',
          `Lint and Test aggregator must require ${jobId}.`,
          { jobId },
        ),
      );
    }
  }

  for (const context of requiredProtectedContexts) {
    if (!workflowJobs['lint-and-test']?.name?.includes(`'${context}'`)) {
      errors.push(
        issue(
          'protected-context-missing',
          `The aggregator job must report as ${context}, the check main requires.`,
          { context },
        ),
      );
    }
  }

  const packageScripts = requiredPackageScripts.map((contract) =>
    validatePackageScript(contract, packageJson.scripts ?? {}, errors),
  );

  return {
    status: errors.length === 0 ? 'pass' : 'fail',
    workflowPath: path.relative(repoRoot, workflowPath),
    workflowContracts,
    workflowJobContracts,
    aggregatorNeeds: {
      expected: requiredAggregatorNeeds,
      actual: aggregatorNeeds,
    },
    protectedContexts: requiredProtectedContexts,
    packageScripts,
    errors,
  };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const manifest = checkCiWorkflow(
    readText(workflowPath),
    readJson(packageJsonPath),
  );
  const {
    aggregatorNeeds,
    errors,
    packageScripts,
    workflowContracts,
    workflowJobContracts,
  } = manifest;

  if (args.json) {
    console.log(JSON.stringify(manifest, null, 2));
  } else {
    console.log(
      `[qc:ci-workflow] workflowContracts=${workflowContracts.length}/${requiredWorkflowTokens.length} workflowJobContracts=${workflowJobContracts.length}/${requiredWorkflowJobContracts.length} aggregatorNeeds=${aggregatorNeeds.actual.length}/${requiredAggregatorNeeds.length} protectedContexts=${requiredProtectedContexts.length} packageScripts=${packageScripts.length}/${requiredPackageScripts.length} errors=${errors.length}`,
    );
    for (const entry of errors) {
      console.log(`ERROR ${entry.code}: ${entry.message}`);
    }
  }

  process.exit(errors.length === 0 ? 0 : 1);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
