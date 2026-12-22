/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { parseArgs, type ParseArgsOptionsConfig } from 'node:util';

/** A repeated selector or output directory must never silently replace the first. */
export function galleryOptions<const T extends ParseArgsOptionsConfig>(
  args: string[],
  options: T,
): ReturnType<
  typeof parseArgs<{ args: string[]; options: T; tokens: true }>
>['values'] {
  const { values, tokens } = parseArgs({ args, options, tokens: true });
  const seen = new Set<string>();
  for (const token of tokens) {
    if (token.kind !== 'option') continue;
    if (seen.has(token.name)) throw Error('Repeated option --' + token.name);
    seen.add(token.name);
  }
  return values;
}
