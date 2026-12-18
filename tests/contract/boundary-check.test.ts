import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

describe('Boundary & Switch Isolation', () => {
  it('passes scripts/check-boundaries.mjs with zero violations', () => {
    const out = execSync('node scripts/check-boundaries.mjs', { encoding: 'utf8' });
    expect(out).toContain('Boundary check passed.');
  });

  it('keeps src/ui/ README and src/app/main.tsx switching solely via VITE_UI', () => {
    const uiReadme = fs.readFileSync(path.join(process.cwd(), 'src/ui/README.md'), 'utf8');
    const uiEntry = fs.readFileSync(path.join(process.cwd(), 'src/ui/index.tsx'), 'utf8');
    const mainTsx = fs.readFileSync(path.join(process.cwd(), 'src/app/main.tsx'), 'utf8');

    expect(uiReadme).toContain('@api');
    expect(uiEntry).toContain('export default function EditorUI');
    expect(mainTsx).toContain('VITE_UI');
    expect(mainTsx).toContain('../ui/index.tsx');
    expect(mainTsx).toContain('../ui-placeholder/index.tsx');
  });

  it('does not statically import src/engine from src/api/index.ts or src/api/fixtures/', () => {
    const apiIndex = fs.readFileSync(path.join(process.cwd(), 'src/api/index.ts'), 'utf8');
    const fixturesIndex = fs.readFileSync(path.join(process.cwd(), 'src/api/fixtures/index.ts'), 'utf8');

    expect(apiIndex).not.toMatch(/from\s+['"][^'"]*engine/);
    expect(apiIndex).not.toMatch(/from\s+['"][^'"]*realRuntime/);
    expect(fixturesIndex).not.toMatch(/from\s+['"][^'"]*engine/);
  });
});
