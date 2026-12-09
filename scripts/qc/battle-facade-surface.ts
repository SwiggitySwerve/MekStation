/**
 * Export-surface check for the Engine launch facade (rule
 * battle-facade-no-engine-leak in check-domain-ownership.ts). The facade
 * imports the engine, so an import ban cannot guard it; instead the module's
 * exports are enumerated with the type checker (named, default, anonymous
 * default, re-exported and namespace members) and each one is checked twice:
 * its type is walked through parameters, returns, properties, generic
 * arguments, union/intersection members, aliases and base types, and the type
 * syntax of its facade declarations (signatures, type parameters, heritage,
 * property types, and facade-local types they name) is resolved symbol by
 * symbol, which covers conditional, mapped and indexed-access types. A facade
 * file that does not type-check fails, because unresolved types read as clean.
 *
 * Known limitation: named types declared outside the facade (e.g. a store
 * state type holding `InteractiveSession | null`, or a wrapper interface from
 * another directory) are checked by location and generic arguments only, not
 * opened up, so engine types and IAdaptedUnit are found only at the facade's
 * own surface and in types declared inside src/lib/battle/**.
 */
import * as path from 'node:path';
import * as ts from 'typescript';

export interface IFacadeLeak {
  readonly file: string;
  readonly line: number;
  readonly why: string;
}

interface IFacadeAuditInput {
  readonly root: string;
  /** Repo-relative facade files (posix separators). */
  readonly files: readonly string[];
  readonly isForbidden: (repoPath: string) => boolean;
  readonly forbiddenTypeNames: readonly string[];
  readonly resolveTarget: (
    importer: string,
    specifier: string,
  ) => string | null;
}

/** Used when the root has no tsconfig.json (test fixtures). */
const FALLBACK_CONFIG = {
  compilerOptions: {
    target: 'es2017',
    module: 'esnext',
    moduleResolution: 'bundler',
    strict: true,
    paths: { '@/*': ['./src/*'] },
  },
};

function compilerOptions(root: string): ts.CompilerOptions {
  const read = ts.readConfigFile(
    path.join(root, 'tsconfig.json'),
    ts.sys.readFile,
  );
  const parsed = ts.parseJsonConfigFileContent(
    read.error ? FALLBACK_CONFIG : read.config,
    ts.sys,
    root,
  );
  return {
    ...parsed.options,
    noEmit: true,
    incremental: false,
    skipLibCheck: true,
  };
}

const NAMED_TYPE =
  ts.SymbolFlags.Interface |
  ts.SymbolFlags.Class |
  ts.SymbolFlags.Enum |
  ts.SymbolFlags.TypeAlias;

export function auditBattleFacadeSurface(
  input: IFacadeAuditInput,
): IFacadeLeak[] {
  const { root, isForbidden, forbiddenTypeNames, resolveTarget } = input;
  const local = new Set(input.files);
  const program = ts.createProgram(
    input.files.map((rel) => path.join(root, rel)),
    compilerOptions(root),
  );
  const checker = program.getTypeChecker();
  const repoPath = (node: ts.Node): string =>
    path
      .relative(root, node.getSourceFile().fileName)
      .split(path.sep)
      .join('/');

  const leakOfSymbol = (sym: ts.Symbol | undefined): string | null => {
    const decls = sym?.declarations ?? [];
    if (!sym || decls.length === 0) return null;
    const forbiddenDecl = decls.find((d) => isForbidden(repoPath(d)));
    if (forbiddenDecl || forbiddenTypeNames.includes(sym.name)) {
      return `${sym.name} (${repoPath(forbiddenDecl ?? decls[0])})`;
    }
    return null;
  };
  const isForeignNamedType = (sym: ts.Symbol | undefined): boolean =>
    !!sym &&
    (sym.flags & NAMED_TYPE) !== 0 &&
    !(sym.declarations ?? []).some((d) => local.has(repoPath(d)));
  const isPublic = (prop: ts.Symbol): boolean => {
    const decl = prop.valueDeclaration as ts.NamedDeclaration | undefined;
    if (!decl) return true;
    if (decl.name && ts.isPrivateIdentifier(decl.name)) return false;
    return (
      (ts.getCombinedModifierFlags(decl) &
        ts.ModifierFlags.NonPublicAccessibilityModifier) ===
      0
    );
  };

  /** The first forbidden type reachable from `type`, or null. */
  const walk = (type: ts.Type, seen: Set<ts.Type>): string | null => {
    if (seen.has(type)) return null;
    seen.add(type);
    const each = (types: readonly ts.Type[]): string | null => {
      for (const t of types) {
        const leak = walk(t, seen);
        if (leak) return leak;
      }
      return null;
    };
    if (type.aliasSymbol) {
      const leak =
        leakOfSymbol(type.aliasSymbol) ?? each(type.aliasTypeArguments ?? []);
      if (leak || isForeignNamedType(type.aliasSymbol)) return leak;
    }
    if (type.isUnionOrIntersection()) return each(type.types);
    if (type.flags & ts.TypeFlags.TypeParameter) {
      return each(
        [type.getConstraint(), type.getDefault()].filter(
          (t): t is ts.Type => !!t,
        ),
      );
    }
    const sym = type.getSymbol();
    const symbolLeak = leakOfSymbol(sym);
    if (symbolLeak) return symbolLeak;
    if (!(type.flags & ts.TypeFlags.Object)) return null;
    const objectFlags = (type as ts.ObjectType).objectFlags;
    if (objectFlags & ts.ObjectFlags.Reference) {
      const leak = each(checker.getTypeArguments(type as ts.TypeReference));
      if (leak) return leak;
    }
    if (isForeignNamedType(sym)) return null;
    const parts: ts.Type[] = [];
    if (objectFlags & (ts.ObjectFlags.Class | ts.ObjectFlags.Interface)) {
      parts.push(...(checker.getBaseTypes(type as ts.InterfaceType) ?? []));
    }
    for (const prop of checker.getPropertiesOfType(type)) {
      if (isPublic(prop)) parts.push(checker.getTypeOfSymbol(prop));
    }
    const signatures = [
      ...checker.getSignaturesOfType(type, ts.SignatureKind.Call),
      ...checker.getSignaturesOfType(type, ts.SignatureKind.Construct),
    ];
    for (const sig of signatures) {
      parts.push(...(sig.getTypeParameters() ?? []));
      parts.push(...sig.getParameters().map((p) => checker.getTypeOfSymbol(p)));
      parts.push(sig.getReturnType());
    }
    parts.push(...checker.getIndexInfosOfType(type).map((info) => info.type));
    return each(parts);
  };

  const resolve = (sym: ts.Symbol): ts.Symbol =>
    sym.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(sym) : sym;
  const localDecls = (sym: ts.Symbol): ts.Declaration[] =>
    (sym.declarations ?? []).filter(
      (d) =>
        local.has(repoPath(d)) &&
        !ts.isSourceFile(d) &&
        !ts.isModuleDeclaration(d),
    );
  const isHiddenMember = (node: ts.Node): boolean => {
    if (!ts.isClassElement(node)) return false;
    if (node.name && ts.isPrivateIdentifier(node.name)) return true;
    return (
      (ts.getCombinedModifierFlags(node as ts.Declaration) &
        ts.ModifierFlags.NonPublicAccessibilityModifier) !==
      0
    );
  };
  const isFunctionOrClassExpression = (node: ts.Node): boolean =>
    ts.isArrowFunction(node) ||
    ts.isFunctionExpression(node) ||
    ts.isClassExpression(node);
  /** Bodies and value initializers are implementation, not surface. */
  const isImplementation = (parent: ts.Node, child: ts.Node): boolean => {
    if (ts.isFunctionLike(parent) && 'body' in parent) {
      if (parent.body === child) return true;
    }
    const valueSlot =
      ((ts.isVariableDeclaration(parent) ||
        ts.isPropertyDeclaration(parent) ||
        ts.isParameter(parent) ||
        ts.isEnumMember(parent)) &&
        parent.initializer === child) ||
      (ts.isExportAssignment(parent) && parent.expression === child);
    return valueSlot && !isFunctionOrClassExpression(child);
  };
  const referencedName = (node: ts.Node): ts.Node | undefined => {
    if (ts.isTypeReferenceNode(node)) return node.typeName;
    if (ts.isExpressionWithTypeArguments(node)) return node.expression;
    if (ts.isTypeQueryNode(node)) return node.exprName;
    if (ts.isImportTypeNode(node)) {
      if (node.qualifier) return node.qualifier;
      return ts.isLiteralTypeNode(node.argument)
        ? node.argument.literal
        : undefined;
    }
    return undefined;
  };

  /** The first forbidden symbol named in the type syntax of `decl`. */
  const syntaxLeak = (decl: ts.Node, seen: Set<ts.Symbol>): string | null => {
    let found: string | null = null;
    const visit = (node: ts.Node): void => {
      if (found || isHiddenMember(node)) return;
      const name = referencedName(node);
      const sym = name && checker.getSymbolAtLocation(name);
      if (sym) found = referencedLeak(resolve(sym), seen);
      if (found) return;
      ts.forEachChild(node, (child) => {
        if (!isImplementation(node, child)) visit(child);
      });
    };
    visit(decl);
    return found;
  };
  /** A named symbol leaks, or is facade-local and its syntax leaks. */
  const referencedLeak = (
    sym: ts.Symbol,
    seen: Set<ts.Symbol>,
  ): string | null => {
    if (seen.has(sym)) return null;
    seen.add(sym);
    const own = leakOfSymbol(sym);
    if (own) return own;
    for (const decl of localDecls(sym)) {
      const leak = syntaxLeak(decl, seen);
      if (leak) return leak;
    }
    return null;
  };

  const symbolLeak = (
    exported: ts.Symbol,
    seen: Set<ts.Symbol> = new Set(),
  ): string | null => {
    const sym = resolve(exported);
    if (seen.has(sym)) return null;
    seen.add(sym);
    const own = leakOfSymbol(sym);
    if (own) return own;
    if (sym.flags & ts.SymbolFlags.Module) {
      for (const member of checker.getExportsOfModule(sym)) {
        const leak = symbolLeak(member, seen);
        if (leak) return leak;
      }
    }
    const types: ts.Type[] = [];
    if (sym.flags & NAMED_TYPE)
      types.push(checker.getDeclaredTypeOfSymbol(sym));
    if (sym.flags & ts.SymbolFlags.Value)
      types.push(checker.getTypeOfSymbol(sym));
    for (const t of types) {
      const leak = walk(t, new Set());
      if (leak) return leak;
    }
    for (const decl of localDecls(sym)) {
      const leak = syntaxLeak(decl, seen);
      if (leak) return leak;
    }
    return null;
  };

  const leaks: IFacadeLeak[] = [];
  for (const rel of input.files) {
    const sf = program.getSourceFile(path.join(root, rel));
    if (!sf) continue;
    const report = (site: ts.Node, why: string): void => {
      const { line } = sf.getLineAndCharacterOfPosition(site.getStart(sf));
      leaks.push({ file: rel, line: line + 1, why });
    };
    const check = (sym: ts.Symbol | undefined, site: ts.Node, name: string) => {
      const leak = sym && symbolLeak(sym);
      if (leak) report(site, `exports ${name}, whose type reaches ${leak}`);
    };
    for (const d of [
      ...program.getSyntacticDiagnostics(sf),
      ...program.getSemanticDiagnostics(sf),
    ]) {
      if (d.category !== ts.DiagnosticCategory.Error) continue;
      const { line } = sf.getLineAndCharacterOfPosition(d.start ?? 0);
      leaks.push({
        file: rel,
        line: line + 1,
        why: `does not type-check (TS${d.code}: ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}); the facade must type-check cleanly to be verified`,
      });
    }
    const reported = new Set<ts.Node>();
    for (const stmt of sf.statements) {
      if (!ts.isExportDeclaration(stmt) || !stmt.moduleSpecifier) continue;
      const spec = stmt.moduleSpecifier;
      const target = ts.isStringLiteral(spec)
        ? resolveTarget(rel, spec.text)
        : null;
      if (target && isForbidden(target)) {
        report(stmt, `re-exports ${target}`);
        reported.add(stmt);
      } else if (!stmt.exportClause) {
        // `export * from` members are declared elsewhere; report them here.
        const mod = checker.getSymbolAtLocation(spec);
        for (const sym of mod ? checker.getExportsOfModule(mod) : []) {
          check(sym, stmt, sym.name);
        }
      }
    }
    const moduleSymbol = checker.getSymbolAtLocation(sf);
    for (const sym of moduleSymbol
      ? checker.getExportsOfModule(moduleSymbol)
      : []) {
      const site = sym.declarations?.find((d) => d.getSourceFile() === sf);
      if (!site) continue;
      const owner = ts.findAncestor(site, ts.isExportDeclaration);
      if (owner && reported.has(owner)) continue;
      check(sym, site, sym.name);
    }
  }
  return leaks;
}
