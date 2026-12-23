import assert from 'node:assert/strict';
import { test } from 'node:test';

import { hoistInlineParseSchemas } from '../schema/hoist-inline-parse-schemas.mjs';
import { ONCE_DECLARATION } from '../schema/hoist-union-branches.js';

test('moves inline schemas out, innermost first, and shares identical ones', () => {
  const { source, declarations } = hoistInlineParseSchemas(
    [
      'a((v) => !safeParseIssues(z.object({ b: z.any().refine((v) => !safeParseIssues(z.literal("X"), v).success) }), v).success);',
      'c((v) => !safeParseIssues(z.literal("X"), v).success);',
    ].join('\n'),
  );
  assert.equal(
    source,
    [
      'a((v) => !safeParseIssues(parseSchema2(), v).success);',
      'c((v) => !safeParseIssues(parseSchema1(), v).success);',
    ].join('\n'),
  );
  assert.equal(
    declarations,
    ONCE_DECLARATION +
      'const parseSchema1 = once(() => z.literal("X"));\n' +
      'const parseSchema2 = once(() => z.object({ b: z.any().refine((v) => !safeParseIssues(parseSchema1(), v).success) }));\n',
  );
});

test('leaves named schemas alone and does not declare `once` twice', () => {
  const named = 'a((v) => safeParseIssues(Def_a, v).success);';
  assert.deepEqual(hoistInlineParseSchemas(named), {
    source: named,
    declarations: '',
  });
  const { declarations } = hoistInlineParseSchemas(
    ONCE_DECLARATION + 'a((v) => safeParseIssues(z.null(), v));',
  );
  assert.equal(declarations, 'const parseSchema1 = once(() => z.null());\n');
});
