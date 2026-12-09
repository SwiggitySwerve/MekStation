import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate as settleMicrotasks } from 'node:timers/promises';

import { BUDGET_RAISE_LABEL } from './garden-approval.mjs';
import {
  finalState,
  lcg,
  NEW_HEAD,
  policy,
  RUN_HEAD,
  sharedHeadApprovals,
} from './test-helpers/budget-approval-fixtures.mjs';

// Moved from budget-approval.test.mjs unchanged: it is most of that file's
// run time, and node --test runs separate files concurrently.
test('seeded interleavings: a quiescent current head with any revoked associated PR has no final success', async () => {
  const random = lcg(338502);
  let successWrites = 0;
  let sharedRevocations = 0;
  let revokedHeads = 0;
  let overlappingRuns = 0;
  for (let ordering = 0; ordering < 2000; ordering += 1) {
    const pair = ordering % 2 === 0;
    const f = sharedHeadApprovals(pair ? 2 : 1);
    // Every head budget raises the cap over either possible base. Thus the
    // independent oracle needs only the label snapshots served by the stub.
    const originalContent = f.github.rest.repos.getContent;
    f.github.rest.repos.getContent = async (args) =>
      args.path === 'config/ci/budgets.json'
        ? {
            data: {
              encoding: 'base64',
              content: Buffer.from(
                JSON.stringify(
                  ['b'.repeat(40), 'e'.repeat(40)].includes(args.ref)
                    ? f.fixtures[0].budgets.base
                    : f.fixtures[0].budgets.head,
                ),
              ).toString('base64'),
            },
          }
        : originalContent(args);
    const source = f.github.rest.actions.listWorkflowRuns;
    f.github.rest.actions.listWorkflowRuns = async (args) => {
      const result = await source(args);
      result.data.workflow_runs[0].head_sha = args.head_sha;
      return result;
    };
    const pending = [];
    const served = [];
    const completed = [];
    const errors = [];
    let active = 0;
    let nextRun = 0;
    let overlapped = false;
    const start = (number) => {
      const run = nextRun++;
      const expectedHead = f.fixtures[number - 1].pull.head.sha;
      active += 1;
      if (active > 1) overlapped = true;
      const gate = (kind, call, args) =>
        new Promise((resolve, reject) => {
          pending.push({
            run,
            kind,
            state: args?.state,
            context: args?.context,
            serve: async () => {
              try {
                const result = await call();
                if (kind === 'pr')
                  served.push({
                    run,
                    number: result.data.number,
                    head: result.data.head.sha,
                    base: result.data.base.sha,
                    labels: JSON.stringify(
                      result.data.labels.map((label) => label.name).sort(),
                    ),
                  });
                resolve(result);
              } catch (error) {
                reject(error);
              }
            },
          });
        });
      const originals = new Map();
      const client = {
        rest: {},
        paginate: (method, args) =>
          gate('paginate', () =>
            f.github.paginate(originals.get(method), args),
          ),
      };
      for (const [area, methods] of Object.entries(f.github.rest)) {
        client.rest[area] = {};
        for (const [method, call] of Object.entries(methods)) {
          const kind =
            area === 'pulls' && method === 'get'
              ? 'pr'
              : area === 'repos' && method === 'createCommitStatus'
                ? 'status'
                : 'api';
          const wrapped = (args) => gate(kind, () => call(args), args);
          originals.set(wrapped, call);
          client.rest[area][method] = wrapped;
        }
      }
      policy({ github: client, owner: 'o', repo: 'r', number, expectedHead })
        .then(
          (result) => completed.push({ run, result }),
          (error) => errors.push(error),
        )
        .finally(() => {
          active -= 1;
        });
    };
    const label = (number, approved) => {
      const pull = f.fixtures[number - 1].pull;
      pull.labels = pull.labels.filter(
        (label) => label.name !== BUDGET_RAISE_LABEL,
      );
      if (approved) pull.labels.push({ name: BUDGET_RAISE_LABEL });
    };
    const actions = [
      () => label(1, false),
      () => label(1, true),
      () => {
        f.fixtures[0].pull.head.sha = NEW_HEAD;
      },
      () => {
        f.fixtures[0].pull.head.sha = RUN_HEAD;
      },
      () => {
        f.fixtures[0].pull.base.sha = 'e'.repeat(40);
      },
      () => {
        f.fixtures[0].pull.base.sha = 'b'.repeat(40);
      },
    ];
    for (let i = actions.length - 1; i > 0; i -= 1) {
      const j = Math.floor(random() * (i + 1));
      [actions[i], actions[j]] = [actions[j], actions[i]];
    }
    // Final event evaluations cover each current PR. Historical SHAs that no
    // longer head a PR retain the separately disclosed force-push exposure.
    actions.push(() => {
      label(1, false);
      if (pair) {
        if (ordering % 4 === 0)
          f.fixtures[1].pull.head.sha = f.fixtures[0].pull.head.sha;
        label(2, ordering % 3 !== 0);
      }
      start(1);
      if (pair) start(2);
    });
    start(pair ? 2 : 1);
    let steps = 0;
    while (active || pending.length || actions.length) {
      await settleMicrotasks();
      assert.ok(
        ++steps < 3000,
        `ordering ${ordering}: scheduler did not drain`,
      );
      // One fifth first completes a real success, ensuring the safety sweep
      // cannot pass just because every evaluation refuses before publishing.
      // One eighth delays the first run's final success in the transport until
      // the final event evaluations finish. This deliberately includes stale
      // success writes landing after a newer revocation failure, with the
      // remaining API reads/start times still chosen by the seeded scheduler.
      const delayed = (item) =>
        ordering % 8 === 0 &&
        item.run === 0 &&
        item.kind === 'status' &&
        item.state === 'success' &&
        item.context === 'Lint and Test';
      const holdSuccess =
        actions.length > 0 || completed.length < f.fixtures.length;
      const eligible = pending
        .map((item, index) => ({ item, index }))
        .filter(({ item }) => !(holdSuccess && delayed(item)));
      const allowMutation =
        (ordering % 5 !== 0 && ordering % 8 !== 0) ||
        completed.length > 0 ||
        pending.some(delayed);
      if (
        actions.length &&
        (!eligible.length || (allowMutation && random() < 0.14))
      ) {
        actions.shift()();
      } else if (eligible.length) {
        const { index } = eligible[Math.floor(random() * eligible.length)];
        const [item] = pending.splice(index, 1);
        await item.serve();
      }
    }
    assert.deepEqual(errors, [], `ordering ${ordering}`);
    for (const { run, result } of completed) {
      assert.deepEqual(
        result.reads.map(({ number, head, base, labels }) => ({
          number,
          head,
          base,
          labels,
        })),
        served
          .filter((read) => read.run === run)
          .map(({ number, head, base, labels }) => ({
            number,
            head,
            base,
            labels,
          })),
        `ordering ${ordering}, run ${run}: incomplete recording client`,
      );
    }
    // Oracle: only snapshots served by the stub and actual status writes. No
    // allowed/evidence/guardOutcome field from the implementation decides it.
    const latest = new Map(served.map((read) => [read.number, read]));
    const heads = new Set(
      [...latest.values()]
        .filter((read) => !JSON.parse(read.labels).includes(BUDGET_RAISE_LABEL))
        .map((read) => read.head),
    );
    for (const head of heads) {
      revokedHeads += 1;
      for (const context of ['Lint and Test', 'CI Budget Raise Approval'])
        assert.notEqual(
          finalState(f.statuses, head, context),
          'success',
          `ordering ${ordering}: revoked ${head}, ${context}`,
        );
    }
    if (
      pair &&
      new Set([...latest.values()].map((read) => read.head)).size === 1
    )
      sharedRevocations += 1;
    if (overlapped) overlappingRuns += 1;
    successWrites += f.statuses.filter(
      (status) => status.state === 'success',
    ).length;
  }
  assert.ok(successWrites >= 500, `success path floor: ${successWrites}`);
  assert.ok(sharedRevocations >= 500, `shared-SHA floor: ${sharedRevocations}`);
  assert.ok(overlappingRuns >= 1000, `overlap floor: ${overlappingRuns}`);
  assert.ok(revokedHeads >= 2000, `revocation floor: ${revokedHeads}`);
  process.stdout.write(
    `Interleave sweep: 2000 orderings, ${successWrites} success writes, ${sharedRevocations} shared-SHA revocations, ${overlappingRuns} overlapping runs, ${revokedHeads} revoked current heads\n`,
  );
});
