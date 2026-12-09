/**
 * Export-surface check for the Engine launch facade (rule
 * battle-facade-no-engine-leak in check-domain-ownership.ts). The facade
 * imports the engine, so an import ban cannot guard it; instead every export
 * is resolved with the type checker and its type is walked through
 * parameters, returns, properties, generic arguments, union/intersection
 * members, aliases and base types. Named types declared outside the facade
 * are checked by location (and their generic arguments), not opened up.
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

  const symbolLeak = (exported: ts.Symbol): string | null => {
    const sym =
      exported.flags & ts.SymbolFlags.Alias
        ? checker.getAliasedSymbol(exported)
        : exported;
    const own = leakOfSymbol(sym);
    if (own) return own;
    const types: ts.Type[] = [];
    if (sym.flags & NAMED_TYPE)
      types.push(checker.getDeclaredTypeOfSymbol(sym));
    if (sym.flags & ts.SymbolFlags.Value)
      types.push(checker.getTypeOfSymbol(sym));
    for (const t of types) {
      const leak = walk(t, new Set());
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
    const checkModule = (spec: ts.Expression, site: ts.Node): void => {
      const mod = checker.getSymbolAtLocation(spec);
      if (!mod) return;
      for (const sym of checker.getExportsOfModule(mod)) {
        check(sym, site, sym.name);
      }
    };
    for (const stmt of sf.statements) {
      if (ts.isExportDeclaration(stmt)) {
        const spec = stmt.moduleSpecifier;
        const target =
          spec && ts.isStringLiteral(spec)
            ? resolveTarget(rel, spec.text)
            : null;
        if (target && isForbidden(target)) {
          report(stmt, `re-exports ${target}`);
        } else if (
          !stmt.exportClause ||
          ts.isNamespaceExport(stmt.exportClause)
        ) {
          if (spec) checkModule(spec, stmt);
        } else {
          for (const el of stmt.exportClause.elements) {
            check(checker.getSymbolAtLocation(el.name), el, el.name.text);
          }
        }
      } else if (ts.isExportAssignment(stmt)) {
        const leak = walk(
          checker.getTypeAtLocation(stmt.expression),
          new Set(),
        );
        if (leak) report(stmt, `exports default, whose type reaches ${leak}`);
      } else if (
        ts.canHaveModifiers(stmt) &&
        ts
          .getModifiers(stmt)
          ?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
      ) {
        const named = ts.isVariableStatement(stmt)
          ? stmt.declarationList.declarations
          : [stmt as ts.Statement & { name?: ts.Node }];
        for (const decl of named) {
          if (decl.name && ts.isIdentifier(decl.name)) {
            check(checker.getSymbolAtLocation(decl.name), decl, decl.name.text);
          }
        }
      }
    }
  }
  return leaks;
}
