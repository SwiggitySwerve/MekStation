/** The line `divided` draws between the parts of a box. */
import { readFileSync } from 'fs';
import path from 'path';

const css = readFileSync(
  path.join(process.cwd(), 'src/styles/globals.css'),
  'utf8',
);
const nested = /@utility divided \{[^&]*(&[^{]*) \{/.exec(css)?.[1] ?? '';
const selector = nested.replaceAll('&', '.divided');

it('draws a line above each shown part but the first', () => {
  document.body.innerHTML = `
    <div class="divided">
      <p hidden></p><p id="first"></p><p id="second"><i></i><i></i></p>
      <p hidden></p><p id="third"></p>
      <div id="box" class="divided"><p></p><p id="inner"></p></div>
    </div>
    <div><p></p><p></p></div>`;
  expect(
    Array.from(document.querySelectorAll(selector), ({ id }) => id),
  ).toEqual(['second', 'third', 'box', 'inner']);
});
