/** @jest-environment node */
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const src = path.resolve(__dirname, '../../src');
const accounting = path.join(src, 'main/core/accounting');

function sources(directory: string): string[] {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) return sources(file);
    return /\.tsx?$/.test(entry.name) ? [file] : [];
  });
}

function imports(file: string): string[] {
  const syntax = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  return syntax.statements.flatMap((node) => {
    if ((!ts.isImportDeclaration(node) && !ts.isExportDeclaration(node))
      || !node.moduleSpecifier || !ts.isStringLiteral(node.moduleSpecifier)) return [];
    return [node.moduleSpecifier.text];
  });
}

it('keeps accounting rules independent of persistence, transports and application services', () => {
  const policies = [...sources(path.join(accounting, 'domain')), path.join(accounting, 'calendarDates.ts')];
  for (const file of policies) {
    const dependencies = imports(file).filter((dependency) =>
      !dependency.startsWith('@shared/')
      && !dependency.startsWith('./')
      && !['../calendarDates', '../errors/AppError', '../../errors/AppError'].includes(dependency));
    expect({ file: path.basename(file), dependencies }).toEqual({ file: path.basename(file), dependencies: [] });
  }
});

it('keeps SQLite and transaction implementation out of accounting application services and renderer', () => {
  const application = [
    ...sources(path.join(accounting, 'application')),
    ...['fiscalCalendarService.ts', 'chartOfAccountsService.ts', 'journalQueryService.ts'].map((file) => path.join(accounting, file)),
  ];
  for (const file of application) {
    const dependencies = imports(file).filter((dependency) =>
      /better-sqlite3|electron|infrastructure|\/ipc\//.test(dependency));
    expect({ file: path.basename(file), dependencies }).toEqual({ file: path.basename(file), dependencies: [] });
  }
  for (const file of sources(path.join(src, 'renderer'))) {
    expect(imports(file).filter((dependency) => /better-sqlite3|\.\.\/main\//.test(dependency))).toEqual([]);
  }
  expect(fs.readFileSync(path.join(accounting, 'accountingService.ts'), 'utf8')).not.toMatch(/\.prepare\(|\.transaction\(/);
});

it('has no circular accounting imports or exports', () => {
  const graph = new Map(sources(accounting).map((file) => [file, imports(file)]));
  const checked = new Set<string>();
  const visiting = new Set<string>();
  function visit(file: string): void {
    if (checked.has(file)) return;
    if (visiting.has(file)) {
      throw new Error(`Circular dependency: ${[...visiting, file].map((name) => path.relative(accounting, name)).join(' -> ')}`);
    }
    visiting.add(file);
    for (const dependency of graph.get(file) ?? []) {
      if (!dependency.startsWith('.')) continue;
      const base = path.resolve(path.dirname(file), dependency);
      for (const resolved of [`${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')]) {
        if (graph.has(resolved)) visit(resolved);
      }
    }
    visiting.delete(file);
    checked.add(file);
  }
  for (const file of graph.keys()) visit(file);
});
