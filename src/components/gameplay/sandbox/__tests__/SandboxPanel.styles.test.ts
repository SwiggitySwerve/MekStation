/** A question takes the whole panel: its heading and cross go with it. */
import fs from 'fs';
import path from 'path';
import postcss from 'postcss';

it('hides the heading of the sandbox panel while it asks', () => {
  const hidden: string[] = [];
  postcss
    .parse(
      fs.readFileSync(
        path.join(
          process.cwd(),
          'src/components/gameplay/compactBattle/BattlePanels.module.css',
        ),
        'utf8',
      ),
    )
    .walkDecls('display', (decl) => {
      if (decl.value === 'none' && decl.parent?.type === 'rule')
        hidden.push(
          (decl.parent as postcss.Rule).selector.replace(/\s+/g, ' '),
        );
    });
  expect(hidden).toContain(
    ".panel[data-battle-panel='sandbox']:has([data-takes-over]) > .header",
  );
});
