import ts from 'typescript';

import { ONCE_DECLARATION } from './hoist-union-branches.js';

/**
 * A `not` schema is rendered as a refinement that parses with an inline schema:
 *
 *   (value) => !safeParseIssues(z.object({ HEAD: ... }), value).success
 *
 * so every validated value builds that schema again. The schemas are immutable
 * and stateless, so this moves each inline one to a module-level
 * `const parseSchema<n> = once(() => <schema>);` and leaves a call behind.
 * Identical schemas share one declaration. Innermost calls move first, so an
 * inline schema that contains another also ends up built once.
 *
 * @param {string} source generated TypeScript, after routeSafeParseIssues
 * @returns {{ source: string, declarations: string }}
 */
export function hoistInlineParseSchemas(source) {
  const names = new Map(); // schema text -> declaration name
  let out = source;
  for (;;) {
    const receiver = innermostInlineSchema(out);
    if (!receiver) break;
    const text = out.slice(receiver.start, receiver.end);
    if (!names.has(text)) names.set(text, `parseSchema${names.size + 1}`);
    out =
      out.slice(0, receiver.start) +
      `${names.get(text)}()` +
      out.slice(receiver.end);
  }
  if (names.size === 0) return { source, declarations: '' };
  return {
    source: out,
    declarations:
      (source.includes(ONCE_DECLARATION) ? '' : ONCE_DECLARATION) +
      [...names]
        .map(([text, name]) => `const ${name} = once(() => ${text});\n`)
        .join(''),
  };
}

/** The first `safeParseIssues(z..., ...)` schema that holds no other one. */
function innermostInlineSchema(source) {
  const file = ts.createSourceFile(
    'generated.ts',
    source,
    ts.ScriptTarget.Latest,
    false,
    ts.ScriptKind.TS,
  );
  return (function find(node) {
    const inner = ts.forEachChild(node, find);
    if (inner) return inner;
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'safeParseIssues' &&
      rootIdentifier(node.arguments[0]) === 'z'
    )
      return {
        start: node.arguments[0].getStart(file),
        end: node.arguments[0].end,
      };
    return undefined;
  })(file);
}

/** `z` for `z.object({...}).strict()`; undefined for a plain name. */
function rootIdentifier(node) {
  if (!ts.isCallExpression(node)) return undefined;
  let root = node;
  while (ts.isCallExpression(root) || ts.isPropertyAccessExpression(root))
    root = root.expression;
  return ts.isIdentifier(root) ? root.text : undefined;
}
