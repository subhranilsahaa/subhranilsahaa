import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const ROOT = process.cwd();
const SRC_DIR = path.join(ROOT, 'src');

const errors = [];

function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...walk(full));
    } else if (/\.(ts|tsx|js|jsx|mjs)$/.test(entry.name)) {
      files.push(full);
    }
  }
  return files;
}

function toPosix(p) {
  return p.split(path.sep).join('/');
}

const UI_ALLOWED_PACKAGES = new Set([
  'react',
  'react-dom',
  'react-dom/client',
  'react/jsx-runtime',
  '@api',
  'lucide-react',
  'tailwindcss',
]);

function isAllowedUiExternal(specifier) {
  if (UI_ALLOWED_PACKAGES.has(specifier)) return true;
  if (specifier.startsWith('@api/')) return true;
  if (specifier.startsWith('@/components/ui/')) return true;
  if (specifier.startsWith('lucide-react/')) return true;
  return false;
}

function checkUiFile(filePath) {
  const rel = toPosix(path.relative(ROOT, filePath));
  const text = fs.readFileSync(filePath, 'utf8');
  const uiRoot = rel.startsWith('src/ui-placeholder/')
    ? path.join(SRC_DIR, 'ui-placeholder')
    : path.join(SRC_DIR, 'ui');

  const sf = ts.createSourceFile(filePath, text, ts.ScriptTarget.Latest, true);

  function visit(node) {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      const spec = node.moduleSpecifier.text;
      if (spec.startsWith('.')) {
        const resolved = path.resolve(path.dirname(filePath), spec);
        const relToUi = path.relative(uiRoot, resolved);
        if (relToUi.startsWith('..') || path.isAbsolute(relToUi)) {
          errors.push(`${rel}: relative import "${spec}" escapes its UI folder. Use "@api".`);
        }
      } else if (!isAllowedUiExternal(spec)) {
        errors.push(`${rel}: forbidden UI import "${spec}". Only @api, React, Tailwind, shadcn/ui, lucide-react are allowed.`);
      }
    }

    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments[0] &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      const spec = node.arguments[0].text;
      if (!isAllowedUiExternal(spec) && !spec.startsWith('.')) {
        errors.push(`${rel}: forbidden dynamic UI import "${spec}".`);
      }
    }

    ts.forEachChild(node, visit);
  }
  visit(sf);

  const forbiddenGlobals = [
    /\bnew\s+Worker\b/,
    /\bnew\s+SharedWorker\b/,
    /\bnew\s+AudioContext\b/,
    /\bnew\s+webkitAudioContext\b/,
    /\bURL\.createObjectURL\b/,
    /\bnew\s+VideoDecoder\b/,
    /\bnew\s+VideoEncoder\b/,
    /\bnew\s+AudioDecoder\b/,
    /\bnew\s+AudioEncoder\b/,
    /\bnew\s+Dexie\b/,
    /\bnew\s+FFmpeg\b/,
    /\.getContext\s*\(/,
    /\bdocument\.createElement\s*\(\s*['"]canvas['"]\s*\)/,
  ];
  for (const re of forbiddenGlobals) {
    if (re.test(text)) {
      errors.push(`${rel}: direct media/worker/canvas/blob API usage matched ${re}. UI must go through "@api".`);
    }
  }
}

function checkEngineFile(filePath) {
  const rel = toPosix(path.relative(ROOT, filePath));
  const text = fs.readFileSync(filePath, 'utf8');
  const sf = ts.createSourceFile(filePath, text, ts.ScriptTarget.Latest, true);
  function visit(node) {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      const spec = node.moduleSpecifier.text;
      if (spec === 'react' || spec.startsWith('react/') || spec === 'react-dom' || spec === '@api') {
        errors.push(`${rel}: engine must not import "${spec}".`);
      }
      if (spec.startsWith('.')) {
        const resolved = toPosix(path.resolve(path.dirname(filePath), spec));
        if (
          resolved.includes('/src/ui/') ||
          resolved.includes('/src/ui-placeholder/') ||
          resolved.includes('/src/app/') ||
          resolved.includes('/src/api/')
        ) {
          errors.push(`${rel}: engine must not import "${spec}" (${resolved}).`);
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);
}

function checkApiExports() {
  const apiIndex = path.join(SRC_DIR, 'api', 'index.ts');
  if (!fs.existsSync(apiIndex)) return;

  const tsconfigPath = ts.findConfigFile(ROOT, ts.sys.fileExists, 'tsconfig.json');
  const configFile = ts.readConfigFile(tsconfigPath, ts.sys.readFile);
  const parsed = ts.parseJsonConfigFileContent(configFile.config, ts.sys, ROOT);
  const program = ts.createProgram(parsed.fileNames, parsed.options);
  const checker = program.getTypeChecker();
  const sourceFile = program.getSourceFile(apiIndex);
  if (!sourceFile) {
    errors.push('src/api/index.ts not found in TypeScript program.');
    return;
  }

  const moduleSymbol = checker.getSymbolAtLocation(sourceFile);
  if (!moduleSymbol) return;
  const exports = checker.getExportsOfModule(moduleSymbol);

  for (const sym of exports) {
    const decls = sym.getDeclarations() ?? [];
    for (const decl of decls) {
      const declFile = toPosix(decl.getSourceFile().fileName);
      if (declFile.includes('/src/engine/')) {
        errors.push(
          `src/api/index.ts leaks symbol "${sym.getName()}" declared inside src/engine (${declFile}). Expose plain API types/functions only.`
        );
      }
      if (ts.isClassDeclaration(decl)) {
        errors.push(`src/api/index.ts exports class "${sym.getName()}". Expose plain types, functions, and hooks only.`);
      }
    }
    const type = checker.getTypeOfSymbolAtLocation(sym, sourceFile);
    if (type.getConstructSignatures().length > 0) {
      errors.push(`src/api/index.ts exports constructable class/type "${sym.getName()}".`);
    }
  }
}

for (const file of walk(path.join(SRC_DIR, 'ui-placeholder'))) checkUiFile(file);
for (const file of walk(path.join(SRC_DIR, 'ui'))) checkUiFile(file);
for (const file of walk(path.join(SRC_DIR, 'engine'))) checkEngineFile(file);
checkApiExports();

if (errors.length > 0) {
  console.error('Boundary check failed:');
  for (const err of errors) console.error('  -', err);
  process.exit(1);
}

console.log('Boundary check passed.');
