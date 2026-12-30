/** Paint and dialog checks for the files and caller branches over a battle. */
import path from 'node:path';
import postcss from 'postcss';
import ts from 'typescript';

const PARTS = 'src/components/gameplay/compactBattle/';
const GLASS_SHEET = PARTS + 'BattleButton.module.css';
const BACKGROUND =
  /(?<![\w-])bg-(?!transparent\b|none\b|inherit\b|clip-|size-|position-)[\w\-/.[\]#%(),]+/g;
const EFFECT =
  /(?<![\w-])(?:backdrop-blur(?:-[\w-]+)?|drop-shadow(?!-none\b|\()|shadow-(?:2?xs|sm|md|lg|xl|2xl|inner|\[[^\]]+\])|(?<=className=["'\x60][^"'$\x60\n]{0,600})shadow(?=\s|["'\x60]))/g;
const DIALOG =
  /<dialog\b|(?<!\[)\brole\s*=\s*\{?\s*['"](?:alert)?dialog['"]|\bserviceNotice\b/g;
const INLINE =
  /(?<![-\w])['"]?(background(?:Color|Image|-color|-image)?|--tool-glass|--(?:selected|button)-rim|(?:-webkit-)?(?:backdrop-filter|filter)|(?:Webkit)?(?:BackdropFilter|Filter)|backdropFilter|box-shadow|boxShadow)['"]?\s*:\s*(?=((?:"[^"\n]*"|'[^'\n]*')(?=\s*[,};]|$)|[^;}\n]+))/g;

// A colour is the entire value. In a background shorthand even "transparent"
// can be followed by an opaque image or a second layer.
function allowedPaint(file, value, rule) {
  if (/^(?:none|transparent|inherit|unset|initial)$/.test(value)) return true;
  if (
    file.endsWith('/HexMapDisplay.tsx') &&
    value === 'BOARD_SURROUND_BACKDROP'
  )
    return true;
  if (file.endsWith('/SideMark.tsx') && value === 'sideInk(side)') return true;
  if (
    /^color-mix\(in srgb, var\(--tactical-(?:text(?:-strong)?|danger|warning|allied|opposing|primary|success)\) (?:[1-9]|[12]\d)%, transparent\)$/.test(
      value,
    )
  )
    return true;
  if (!rule?.selectors) return false;

  // Dots and separators have their own small footprint. Some side marks
  // inherit their dimensions from the first rule in the roster sheet.
  const small = ['width', 'height'].every((prop) =>
    rule.nodes.some(
      (d) => d.prop === prop && /^(?:[1-9]|1[0-6])px$/.test(d.value),
    ),
  );
  return rule.selectors.every((selector) => {
    if (
      value === 'var(--tactical-primary)' &&
      /(?:\.action\[data-battle-action=['"]primary['"]\]|\.primaryAction:enabled|\.primaryOrder:not\(\[data-presence-response\] \*\)|\.advance)$/.test(
        selector,
      )
    )
      return true;
    if (
      value === 'var(--tactical-danger-confirm)' &&
      /\.action\[data-danger-confirm\](?::hover:enabled)?$/.test(selector)
    )
      return true;
    if (
      value === 'var(--tactical-opposing)' &&
      selector === '.number[data-aimed]'
    )
      return true;
    const sideMark =
      file.endsWith('/BattleRoster.module.css') &&
      /^(?:\.unitFocus strong\[data-side|\.roster \[data-force-(?:tone|heading))/.test(
        selector,
      ) &&
      selector.endsWith('::before');
    if (
      !sideMark &&
      !(
        small &&
        /(?:::before|::after|\.activeDot|\.activeCount)$/.test(selector)
      )
    )
      return false;
    return (
      /^(?:currentColor|var\(--(?:edge-box|tactical-(?:primary|allied|opposing|warning|success|text-secondary))\))$/.test(
        value,
      ) || value === 'var(--side-color, var(--tactical-allied))'
    );
  });
}

// Solid utilities belong to a mark, divider, bar or action. Check the
// enclosing attribute or named value so a new panel in that file still fails.
function allowedUtility(file, token, tree, index) {
  const node = ts.findAncestor(
    ts.getTokenAtPosition(tree, index),
    (n) =>
      ts.isJsxAttribute(n) ||
      ts.isVariableDeclaration(n) ||
      ts.isFunctionDeclaration(n) ||
      ts.isCallExpression(n),
  );
  if (!node) return false;
  const owner = path.posix.basename(file);
  if (ts.isJsxAttribute(node)) {
    const element = node.parent.parent;
    const tag = element.tagName.getText(tree);
    const attr = node.name.getText(tree);
    const classes = node.getText(tree);
    if (tag === 'Gauge' && attr === 'barClass')
      return /^bg-tactical-(?:primary|warning)$/.test(token);
    if (attr !== 'className') return false;
    if (tag === 'button') return /^bg-tactical-primary(?:-hover)?$/.test(token);
    if (tag !== 'span' && tag !== 'div') return false;
    if (token === 'bg-surface-deep')
      return (
        owner === 'sharedScreen.tsx' &&
        /data-testid=["']pass-screen["']/.test(element.getText(tree))
      );
    if (token === 'bg-accent/40')
      return owner === 'ReplayTimeline.tsx' && classes.includes('inset-y-0');
    if (token === 'bg-tactical-danger/60')
      return (
        owner === 'RemainingPoints.tsx' &&
        classes.includes('pointer-events-none')
      );
    if (token === 'bg-tactical-primary' && classes.includes('h-full')) {
      const track = ts.isJsxSelfClosingElement(element)
        ? element.parent
        : element.parent.parent;
      return (
        ts.isJsxElement(track) &&
        /role=["']progressbar["']/.test(track.openingElement.getText(tree))
      );
    }
    if (
      !/^bg-(?:current|tactical-(?:border(?:-strong\/40)?|primary|allied|danger))$/.test(
        token,
      )
    )
      return false;
    return (
      /(?<![\w-])(?:[wh]-(?:px|0\.5|1(?:\.5)?|\[3px\])|size-2)(?![\w./-])/.test(
        classes,
      ) ||
      classes.includes('h-3 w-3') ||
      classes.includes('styles.divider')
    );
  }
  const name = ts.isCallExpression(node)
    ? node.expression.getText(tree)
    : node.name?.getText(tree);
  if (
    name === 'SIDE_LOOK' ||
    name === 'sideBadgeClasses' ||
    name === 'renderTeam'
  )
    return /^bg-(?:tactical-(?:allied|opposing)|\(--side-color\))$/.test(token);
  if (name === 'DIVIDER') return token === 'bg-tactical-border';
  if (name === 'MARKED' || name === 'RAIL_ACTION_CLASS')
    return /^bg-tactical-primary(?:-hover)?$/.test(token);
  return false;
}

/** The shared sheet owns the effect, but it can only turn solid for a
 * player who explicitly requests higher contrast or less transparency. */
function sharedGlass(prop, value, rule) {
  if (prop !== '--tool-glass') return value === 'var(--tool-glass)';
  if (rule?.selector !== '.frame') return false;
  if (value === 'color-mix(in srgb, var(--tactical-surface) 58%, transparent)')
    return true;
  const media = rule.parent;
  return (
    value === 'var(--tactical-surface)' &&
    media?.type === 'atrule' &&
    media.name === 'media' &&
    media.params
      .split(',')
      .every((query) =>
        /^\(prefers-(?:reduced-transparency:\s*reduce|contrast:\s*more)\)$/.test(
          query.trim(),
        ),
      )
  );
}

export function battleWindowStyles(fault) {
  function inspect(file, code, firstLine = 1, sheet = file.endsWith('.css')) {
    const commonGlass = file === GLASS_SHEET;
    const check = (pattern, kind, skip = () => false) => {
      for (const match of code.matchAll(pattern)) {
        if (skip(match)) continue;
        fault(
          file,
          firstLine + code.slice(0, match.index).split('\n').length - 1,
          kind,
        );
      }
    };
    if (!sheet) {
      let tree;
      check(BACKGROUND, 'Window background', (match) => {
        if (commonGlass) return false;
        const [token] = match;
        if (
          /^bg-(?:tactical-(?:text(?:-secondary)?|primary|danger|warning|border|allied|opposing|success|heat|damage)|accent|\(--side-color\))\/(?:[1-9]|[12]\d|30|\[0\.(?:0[3-9]|[12]\d)\])$/.test(
            token,
          )
        )
          return true;
        if (file.endsWith('.css')) return false;
        tree ??= ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true);
        return allowedUtility(file, token, tree, match.index);
      });
      check(EFFECT, 'Independent window style');
      if (file !== PARTS + 'BattleWindow.tsx')
        check(DIALOG, 'Independent dialog');
    }
    function declaration(prop, value, line, rule) {
      if (/^(?:background(?:-?(?:color|image))?|--tool-glass)$/i.test(prop)) {
        // Only breached cells and lost sections share this stronger tint.
        if (
          file === PARTS + 'SheetNavigation.module.css' &&
          rule?.parent?.type === 'root' &&
          rule.selector ===
            '.content [data-armor-table] :is([data-breached], [data-lost])' &&
          prop === 'background' &&
          /^color-mix\( ?in srgb, var\(--tactical-danger-confirm\) 32%, transparent ?\)$/.test(
            value,
          )
        )
          return;
        const valid = commonGlass
          ? sharedGlass(prop, value, rule)
          : prop !== '--tool-glass' && allowedPaint(file, value, rule);
        if (!valid) fault(file, line, 'Window background');
        return;
      }
      if (commonGlass && rule?.selector === '.frame') {
        if (
          prop === '--selected-rim' &&
          value === 'inset 0 0 0 1.5px var(--tactical-text-strong)'
        )
          return;
        if (
          prop === '--button-rim' &&
          value ===
            'inset 0 0 0 1px color-mix(in srgb, var(--tactical-text) 22%, transparent), 0 1px 4px #10202944'
        )
          return;
      }
      if (/^(?:-?webkit-?)?filter$/i.test(prop)) {
        if (!/\bdrop-shadow\(/i.test(value)) return;
        // A shadow on the glyph helps it stand out from the board. A
        // selector list that also paints its containing panel is different.
        if (rule?.selectors?.every((s) => /(?:^|[\s>+~])svg$/.test(s))) return;
      } else if (prop === '--button-rim') {
        if (value === 'none' || value === 'inset 1px 0 var(--edge-box)') return;
      } else if (/^(?:-?webkit-?)?backdrop-?filter$/i.test(prop)) {
        if (value === 'none') return;
        if (
          commonGlass &&
          value === 'blur(5px)' &&
          rule?.nodes.some(
            (d) => d.prop === 'background' && d.value === 'var(--tool-glass)',
          )
        )
          return;
      } else if (/^box-?shadow$/i.test(prop)) {
        if (
          /^(?:none|var\(--(?:button|selected)-rim\)|inset 0 0 0 1(?:\.5)?px (?:currentColor|var\(--tactical-(?:primary|border-strong)\)))$/.test(
            value,
          )
        )
          return;
      } else if (prop !== '--selected-rim') return;
      fault(file, line, 'Independent window style');
    }
    if (sheet) {
      // Parse declarations so wrapped layers and comments cannot turn a
      // rejected value into a short, apparently safe first line.
      const css = postcss.parse(code, { from: file });
      css.walkAtRules('apply', (rule) =>
        inspect(file, rule.params, rule.source.start.line, false),
      );
      css.walkDecls((decl) => {
        declaration(
          decl.prop,
          decl.value.replace(/\s+/g, ' ').trim(),
          decl.source.start.line,
          decl.parent,
        );
      });
    } else {
      for (const match of code.matchAll(INLINE)) {
        const value = match[2]
          .trim()
          .replace(/,$/, '')
          .replace(/^(['"])([^'"]*)\1$/, '$2');
        declaration(
          match[1],
          value,
          firstLine + code.slice(0, match.index).split('\n').length - 1,
        );
      }
    }
  }
  return inspect;
}
