import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const ROOT = process.cwd();
const OUT_PATH = path.join(ROOT, 'docs', 'UI_CONTRACT.md');
const CHECK_MODE = process.argv.includes('--check');

function getProgram() {
  const tsconfigPath = ts.findConfigFile(ROOT, ts.sys.fileExists, 'tsconfig.json');
  const configFile = ts.readConfigFile(tsconfigPath, ts.sys.readFile);
  const parsed = ts.parseJsonConfigFileContent(configFile.config, ts.sys, ROOT);
  return ts.createProgram(parsed.fileNames, parsed.options);
}

function getJsDocSummary(node, checker) {
  const docs = ts.getJSDocCommentsAndTags(node);
  let description = '';
  let remarks = '';
  let example = '';

  for (const d of docs) {
    if (ts.isJSDoc(d)) {
      if (typeof d.comment === 'string') {
        description = d.comment.trim();
      } else if (Array.isArray(d.comment)) {
        description = d.comment.map((p) => p.text).join('').trim();
      }
      for (const tag of d.tags ?? []) {
        const name = tag.tagName.text;
        const text =
          typeof tag.comment === 'string'
            ? tag.comment.trim()
            : Array.isArray(tag.comment)
              ? tag.comment.map((p) => p.text).join('').trim()
              : '';
        if (name === 'remarks') remarks = text;
        if (name === 'example') example = text.replace(/```[a-z]*\n?/gi, '').replace(/```/g, '').trim();
      }
    }
  }

  if (!description && node.name && checker) {
    const sym = checker.getSymbolAtLocation(node.name);
    if (sym) {
      description = ts.displayPartsToString(sym.getDocumentationComment(checker)).trim();
    }
  }
  return { description, remarks, example };
}

function escapePipes(str) {
  return String(str ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
}

function extractTypes(program) {
  const checker = program.getTypeChecker();
  const sf = program.getSourceFile(path.join(ROOT, 'src', 'api', 'types.ts'));
  const items = [];
  if (!sf) return items;

  for (const stmt of sf.statements) {
    const isExported = Boolean(stmt.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword));
    if (!isExported) continue;

    if (ts.isInterfaceDeclaration(stmt)) {
      const doc = getJsDocSummary(stmt, checker);
      const fields = stmt.members
        .filter((m) => ts.isPropertySignature(m) && m.name)
        .map((m) => {
          const propName = m.name.getText(sf);
          const optional = m.questionToken ? '?' : '';
          const typeText = m.type ? m.type.getText(sf).replace(/\s+/g, ' ') : 'unknown';
          const propDoc = getJsDocSummary(m, checker);
          return `\`${propName}${optional}: ${typeText}\`${propDoc.description ? ` — ${propDoc.description}` : ''}`;
        });
      items.push({
        name: stmt.name.text,
        kind: 'interface',
        doc: doc.description,
        fields,
      });
    } else if (ts.isTypeAliasDeclaration(stmt)) {
      const doc = getJsDocSummary(stmt, checker);
      items.push({
        name: stmt.name.text,
        kind: 'type',
        doc: doc.description,
        fields: [`\`${stmt.type.getText(sf).replace(/\s+/g, ' ')}\``],
      });
    }
  }
  return items;
}

function extractHooks(program) {
  const checker = program.getTypeChecker();
  const sf = program.getSourceFile(path.join(ROOT, 'src', 'api', 'hooks', 'index.ts'));
  const hooks = [];
  if (!sf) return hooks;

  for (const stmt of sf.statements) {
    const isExported = Boolean(stmt.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword));
    if (!isExported || !ts.isFunctionDeclaration(stmt) || !stmt.name) continue;
    const name = stmt.name.text;
    const sig = checker.getSignatureFromDeclaration(stmt);
    const ret = sig ? checker.typeToString(sig.getReturnType()) : 'unknown';
    const doc = getJsDocSummary(stmt, checker);
    const isHighFreq =
      name === 'usePlayhead' ||
      name === 'useScrubState' ||
      name.startsWith('subscribe');
    const freq = name.startsWith('subscribe')
      ? 'Per-frame callback (no React re-render)'
      : name.startsWith('get')
        ? 'Synchronous snapshot read'
        : isHighFreq
          ? 'High-frequency (per frame)'
          : 'Low-frequency';
    hooks.push({
      name,
      returns: ret.replace(/\s+/g, ' '),
      freq,
      doc: doc.description,
      example: (doc.example.replace(/\s+/g, ' ').trim() || `${name}()`).slice(0, 96),
    });
  }
  return hooks;
}

function extractCommands(program) {
  const sf = program.getSourceFile(path.join(ROOT, 'src', 'api', 'commands.ts'));
  if (!sf) return [];

  const argsMap = new Map();
  for (const stmt of sf.statements) {
    if (ts.isInterfaceDeclaration(stmt) && stmt.name.text === 'CommandArgsMap') {
      for (const m of stmt.members) {
        if (ts.isPropertySignature(m) && m.name && m.type) {
          argsMap.set(m.name.getText(sf), m.type.getText(sf).replace(/\s+/g, ' '));
        }
      }
    }
  }

  const commands = [];
  for (const stmt of sf.statements) {
    if (!ts.isVariableStatement(stmt)) continue;
    for (const decl of stmt.declarationList.declarations) {
      if (decl.name.getText(sf) === 'COMMAND_REGISTRY' && decl.initializer && ts.isObjectLiteralExpression(decl.initializer)) {
        for (const prop of decl.initializer.properties) {
          if (!ts.isPropertyAssignment(prop) || !ts.isObjectLiteralExpression(prop.initializer)) continue;
          const id = prop.name.getText(sf);
          const fields = {};
          for (const f of prop.initializer.properties) {
            if (ts.isPropertyAssignment(f)) {
              const key = f.name.getText(sf);
              const valText = f.initializer.getText(sf);
              fields[key] = valText.replace(/^['"]|['"]$/g, '');
            }
          }
          commands.push({
            id,
            args: argsMap.get(id) ?? '{}',
            effect: fields.effect ?? '',
            undoLabel: fields.undoable === 'true' ? fields.undoLabel : 'Not undoable',
            canReasons: fields.canReasons ?? 'Always enabled',
            shortcut: fields.shortcut === 'null' || !fields.shortcut ? '—' : fields.shortcut,
          });
        }
      }
    }
  }
  return commands;
}

function extractHelpersAndPreview(program) {
  const checker = program.getTypeChecker();
  const files = [
    path.join(ROOT, 'src', 'api', 'helpers.ts'),
    path.join(ROOT, 'src', 'api', 'preview.ts'),
  ];
  const funcs = [];
  for (const fPath of files) {
    const sf = program.getSourceFile(fPath);
    if (!sf) continue;
    for (const stmt of sf.statements) {
      const isExported = Boolean(stmt.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword));
      if (!isExported || !ts.isFunctionDeclaration(stmt) || !stmt.name) continue;
      const doc = getJsDocSummary(stmt, checker);
      const sig = checker.getSignatureFromDeclaration(stmt);
      const sigStr = sig ? checker.signatureToString(sig) : '() => unknown';
      funcs.push({
        name: stmt.name.text,
        sig: sigStr.replace(/\s+/g, ' '),
        doc: doc.description,
        example: (doc.example.replace(/\s+/g, ' ').trim() || `${stmt.name.text}()`).slice(0, 96),
      });
    }
  }
  return funcs;
}

function extractFixtures(program) {
  const sf = program.getSourceFile(path.join(ROOT, 'src', 'api', 'fixtures', 'scenarios.ts'));
  const list = [];
  if (!sf) return list;
  for (const stmt of sf.statements) {
    if (!ts.isVariableStatement(stmt)) continue;
    for (const decl of stmt.declarationList.declarations) {
      if (decl.name.getText(sf) === 'FIXTURE_SCENARIOS' && decl.initializer && ts.isArrayLiteralExpression(decl.initializer)) {
        for (const el of decl.initializer.elements) {
          if (!ts.isObjectLiteralExpression(el)) continue;
          let name = '';
          let description = '';
          for (const p of el.properties) {
            if (ts.isPropertyAssignment(p)) {
              const k = p.name.getText(sf);
              const v = p.initializer.getText(sf).replace(/^['"]|['"]$/g, '');
              if (k === 'name') name = v;
              if (k === 'description') description = v;
            }
          }
          if (name) list.push({ name, description });
        }
      }
    }
  }
  return list;
}

function buildMarkdown() {
  const program = getProgram();
  const types = extractTypes(program);
  const hooks = extractHooks(program);
  const commands = extractCommands(program);
  const previewAndHelpers = extractHelpersAndPreview(program);
  const fixtures = extractFixtures(program);

  const lines = [];

  lines.push('# Frame Media Editor — UI Contract (`@api`)');
  lines.push('');
  lines.push('## 1. Overview');
  lines.push('');
  lines.push('The UI layer (`src/ui/` or `src/ui-placeholder/`) interacts exclusively with `@api` (`src/api/`).');
  lines.push('`<ApiProvider>` mounts at the app root and dynamically chooses either the `?fixture=` in-memory mock');
  lines.push('or the headless media engine without exposing Workers, FFmpeg, Dexie, WebCodecs, AudioContext, or Blob URLs.');
  lines.push('Every user action is dispatched as a typed command through `dispatch(command)` and checked upfront with `can()`.');
  lines.push('All project mutations automatically flow through the centralized undo/redo stack inside the engine.');
  lines.push('State hooks are strictly split into low-frequency slices (`useProject`, `useMediaLibrary`, `useExport`, etc.)');
  lines.push('and isolated high-frequency hooks (`usePlayhead`, `useScrubState`) plus non-React `subscribe*` callbacks.');
  lines.push('Preview rendering is owned by the engine via `attachPreview(containerEl, { mode })`.');
  lines.push('Pure layout-independent timeline and stage coordinate helpers are provided directly by `@api`.');
  lines.push('Never bypass `@api` or import anything from `src/engine/` or `src/app/`.');
  lines.push('');

  lines.push('## 2. Quick Start');
  lines.push('');
  lines.push('```tsx');
  lines.push("import React, { useEffect, useRef } from 'react';");
  lines.push("import { attachPreview, can, dispatch, usePlayhead, useProject } from '@api';");
  lines.push('');
  lines.push('export default function EditorUI() {');
  lines.push('  const stageRef = useRef<HTMLDivElement | null>(null);');
  lines.push('  const project = useProject();');
  lines.push('  const playhead = usePlayhead();');
  lines.push('  const playStatus = can("play");');
  lines.push('');
  lines.push('  useEffect(() => {');
  lines.push('    if (!stageRef.current) return;');
  lines.push('    return attachPreview(stageRef.current, { mode: project.mode });');
  lines.push('  }, [project.mode]);');
  lines.push('');
  lines.push('  return (');
  lines.push('    <div>');
  lines.push('      <div ref={stageRef} style={{ width: "100%", height: 360 }} />');
  lines.push('      <button disabled={!playStatus.enabled} title={playStatus.reason}');
  lines.push('        onClick={() => void dispatch({ id: playhead.isPlaying ? "pause" : "play" })}>');
  lines.push('        {playhead.isPlaying ? "Pause" : "Play"} ({playhead.currentTimeSec.toFixed(2)}s)');
  lines.push('      </button>');
  lines.push('    </div>');
  lines.push('  );');
  lines.push('}');
  lines.push('```');
  lines.push('');

  lines.push('## 3. Commands (`dispatch` & `can`)');
  lines.push('');
  lines.push('| id | args | effect | undo label | can() reasons | default shortcut |');
  lines.push('| --- | --- | --- | --- | --- | --- |');
  for (const c of commands) {
    lines.push(
      `| \`${c.id}\` | \`${escapePipes(c.args)}\` | ${escapePipes(c.effect)} | ${escapePipes(c.undoLabel)} | ${escapePipes(c.canReasons)} | ${escapePipes(c.shortcut)} |`
    );
  }
  lines.push('');

  lines.push('## 4. Hooks & Subscriptions');
  lines.push('');
  lines.push('| name | returns | update frequency | example |');
  lines.push('| --- | --- | --- | --- |');
  for (const h of hooks) {
    lines.push(
      `| \`${h.name}\` | \`${escapePipes(h.returns)}\` | ${escapePipes(h.freq)} | \`${escapePipes(h.example)}\` |`
    );
  }
  lines.push('');

  lines.push('## 5. Types');
  lines.push('');
  for (const t of types) {
    lines.push(`- **\`${t.name}\`** (${t.kind}): ${t.doc}`);
    for (const f of t.fields) {
      lines.push(`  - ${f}`);
    }
  }
  lines.push('');

  lines.push('## 6. Preview Stage & Pure Helpers');
  lines.push('');
  lines.push('Mount the engine-managed preview canvas with `attachPreview(containerEl, { mode })`.');
  lines.push('Read `useStageGeometry()` (or `subscribeStageGeometry`) for `mediaRect`, `cropRect`, and `overlayBoxes` in container CSS pixels.');
  lines.push('UI gesture handlers compute drag/pinch deltas and send high-level commands (`setStageZoom`, `setStagePan`, `setCrop`, `updateOverlay`, `setCompareMode`).');
  lines.push('');
  lines.push('| helper / function | signature | purpose | example |');
  lines.push('| --- | --- | --- | --- |');
  for (const fn of previewAndHelpers) {
    lines.push(
      `| \`${fn.name}\` | \`${escapePipes(fn.sig)}\` | ${escapePipes(fn.doc)} | \`${escapePipes(fn.example)}\` |`
    );
  }
  lines.push('');

  lines.push('## 7. Fixtures (`?fixture=<scenario>`)');
  lines.push('');
  lines.push('When `?fixture=<scenario>` is set in the URL, `<ApiProvider>` mounts an in-memory mock implementation and never loads `src/engine/`.');
  lines.push('');
  lines.push('| scenario | what it shows |');
  lines.push('| --- | --- |');
  for (const fx of fixtures) {
    lines.push(`| \`?fixture=${fx.name}\` | ${escapePipes(fx.description)} |`);
  }
  lines.push('');

  lines.push('## 8. Rules');
  lines.push('');
  lines.push('- Import **only** from `@api`, `react`, `react-dom`, Tailwind CSS, shadcn/ui (`@/components/ui/*`), `lucide-react`, or relative files inside your own UI folder.');
  lines.push('- **Never** import from `src/engine/**`, `src/app/**`, `dexie`, `@ffmpeg/*`, `comlink`, `zustand`, or `wavesurfer.js`.');
  lines.push('- **Never** instantiate or call `new Worker`, `AudioContext`, `VideoEncoder`, `VideoDecoder`, `URL.createObjectURL`, or `document.createElement("canvas")` directly; use `@api` (`attachPreview`, `attachExportPreview`, `downloadExportResult`, `shareExportResult`).');
  lines.push('- Always query `can(commandId, args?)` or `useCanCommand()` / `useToolsForMode()` and display disabled reasons visibly on touch and desktop.');
  lines.push('- Run `npm run check:boundaries` and `npm run check:docs` (both run inside `npm run build`).');
  lines.push('');

  lines.push('## 9. Changelog');
  lines.push('');
  lines.push('| date | breaking | summary |');
  lines.push('| --- | --- | --- |');
  lines.push('| 2026-12-17 | No | Initial `@api` v0.1 contract covering photo, video, audio, multitrack timeline, stage geometry, capabilities, persistence, export, and 11 `?fixture=` scenarios. |');
  lines.push('');

  return lines.join('\n');
}

const markdown = buildMarkdown();
const lineCount = markdown.split('\n').length;

if (CHECK_MODE) {
  if (!fs.existsSync(OUT_PATH)) {
    console.error('docs/UI_CONTRACT.md does not exist. Run "npm run docs:contract".');
    process.exit(1);
  }
  const existing = fs.readFileSync(OUT_PATH, 'utf8').replace(/\r\n/g, '\n');
  const expected = markdown.replace(/\r\n/g, '\n');
  if (existing !== expected) {
    console.error('docs/UI_CONTRACT.md is stale! Run "npm run docs:contract" and commit the updated file.');
    process.exit(1);
  }
  if (lineCount > 1500) {
    console.error(`docs/UI_CONTRACT.md has ${lineCount} lines (must be <= 1500 lines).`);
    process.exit(1);
  }
  console.log(`docs/UI_CONTRACT.md is up to date (${lineCount} lines).`);
} else {
  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  fs.writeFileSync(OUT_PATH, markdown, 'utf8');
  console.log(`Generated ${OUT_PATH} (${lineCount} lines).`);
}
