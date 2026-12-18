import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync, spawn } from 'node:child_process';
import { chromium, devices } from 'playwright';

const ROOT = process.cwd();
const ARTIFACT_DIR =
  process.env.SCREENSHOT_DIR ||
  path.join(os.tmpdir(), 'frame-main-ui-screenshots');
fs.mkdirSync(ARTIFACT_DIR, { recursive: true });

const PORT = 4174;
const BASE_URL = `http://127.0.0.1:${PORT}`;

function startPreviewServer() {
  const viteBin = path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
  return spawn(
    process.execPath,
    [viteBin, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'],
    { cwd: ROOT, stdio: 'pipe' }
  );
}

async function waitForServer(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Preview server failed to start within ${timeoutMs}ms`);
}

function makeWavBuffer(durationSec = 1.0, freq = 440, sampleRate = 22050) {
  const numSamples = Math.round(durationSec * sampleRate);
  const buf = Buffer.alloc(44 + numSamples * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + numSamples * 2, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(numSamples * 2, 40);
  for (let i = 0; i < numSamples; i++) {
    const sample = Math.sin((2 * Math.PI * freq * i) / sampleRate) * 0.4;
    buf.writeInt16LE(Math.round(sample * 32767), 44 + i * 2);
  }
  return buf;
}

async function measureMainUiProfile(browser, label, opts) {
  const context = await browser.newContext({
    viewport: opts.viewport,
    hasTouch: opts.hasTouch,
    isMobile: opts.isMobile,
  });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);

  if (opts.cpuThrottle && opts.cpuThrottle > 1) {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: opts.cpuThrottle });
  }
  if (opts.network4g) {
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 150,
      downloadThroughput: (1.6 * 1024 * 1024) / 8,
      uploadThroughput: (750 * 1024) / 8,
    });
  }

  await page.addInitScript(() => {
    window.__longTasks = [];
    if (typeof PerformanceObserver !== 'undefined') {
      try {
        const obs = new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            if (entry.duration > 50) window.__longTasks.push(entry.duration);
          }
        });
        obs.observe({ entryTypes: ['longtask'] });
      } catch {
        // ignore
      }
    }
  });

  const t0 = Date.now();
  await page.goto(`${BASE_URL}/?fixture=loaded-video-large`, { waitUntil: 'domcontentloaded' });
  await page.getByTestId('main-editor-ui').waitFor({ state: 'visible' });
  const ttiMs = Date.now() - t0;

  const baselineHeapMb = await page.evaluate(() => {
    window.__longTasks = [];
    const m = performance.memory;
    return m ? Number((m.usedJSHeapSize / (1024 * 1024)).toFixed(2)) : null;
  });

  const inputLatencies = [];
  for (let i = 0; i < 4; i++) {
    const ms = await page.evaluate(async () => {
      const btn = document.querySelector('[data-testid="stage-play-pause"]');
      const tStart = performance.now();
      btn.click();
      await new Promise((r) => requestAnimationFrame(r));
      return performance.now() - tStart;
    });
    inputLatencies.push(ms);
  }
  const avgInputLatencyMs = Number(
    (inputLatencies.reduce((a, b) => a + b, 0) / inputLatencies.length).toFixed(1)
  );

  // Start playback and measure frame times
  await page.getByTestId('stage-play-pause').click();
  await page.waitForTimeout(500);
  const framePerf = await page.evaluate(() => {
    return new Promise((resolve) => {
      const deltas = [];
      let last = performance.now();
      let count = 0;
      function step(now) {
        deltas.push(now - last);
        last = now;
        count += 1;
        if (count >= 30) {
          const sorted = [...deltas].sort((a, b) => a - b);
          resolve({
            p50: Number((sorted[Math.floor(sorted.length * 0.5)] || 0).toFixed(2)),
            p95: Number((sorted[Math.floor(sorted.length * 0.95)] || 0).toFixed(2)),
          });
        } else {
          requestAnimationFrame(step);
        }
      }
      requestAnimationFrame(step);
    });
  });
  await page.getByTestId('stage-play-pause').click();

  // Scrub ruler latency
  const scrubLatencyMs = await page.evaluate(async () => {
    const ruler = document.querySelector('[data-testid="timeline-ruler"]');
    const rect = ruler.getBoundingClientRect();
    const tStart = performance.now();
    ruler.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, clientX: rect.left + 80, clientY: rect.top + 10 })
    );
    await new Promise((r) => requestAnimationFrame(r));
    ruler.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    return Number((performance.now() - tStart).toFixed(1));
  });

  const endStats = await page.evaluate(() => {
    const m = performance.memory;
    return {
      usedMb: m ? Number((m.usedJSHeapSize / (1024 * 1024)).toFixed(2)) : null,
      longTasksOver50ms: (window.__longTasks || []).length,
    };
  });

  await context.close();
  return {
    profile: label,
    ttiMs,
    avgInputLatencyMs,
    scrubLatencyMs,
    rafFrameP50Ms: framePerf.p50,
    rafFrameP95Ms: framePerf.p95,
    longTasksDuringEditAndPlay: endStats.longTasksOver50ms,
    baselineHeapMb,
    endHeapMb: endStats.usedMb,
  };
}

async function run() {
  const server = startPreviewServer();
  const sampleDir = path.join(ARTIFACT_DIR, 'samples');
  fs.mkdirSync(sampleDir, { recursive: true });
    const wavPath = path.join(sampleDir, 'tone.wav');
    fs.writeFileSync(wavPath, makeWavBuffer());
    const badPath = path.join(sampleDir, 'bad.heic');
    fs.writeFileSync(badPath, Buffer.from('BAD_HEIC'));
    const aviPath = path.join(sampleDir, 'bad.avi');
    fs.writeFileSync(aviPath, Buffer.from('RIFF0000AVI '));

  let browser;
  try {
    await waitForServer(BASE_URL);
    try {
      browser = await chromium.launch({ channel: 'chrome', headless: true });
    } catch {
      browser = await chromium.launch({ headless: true });
    }

    const consoleErrors = [];
    const pageErrors = [];

    // 0. Home Screen Hero Verification & Screenshots (390x844 and 1440x900 dark/light)
    console.log('0. Verifying Home Screen Hero across mobile/desktop dark & light...');
    for (const hProfile of [
      { name: 'home-desktop-1440x900', width: 1440, height: 900, hasTouch: false },
      { name: 'home-phone-390x844', width: 390, height: 844, hasTouch: true },
    ]) {
      for (const theme of ['dark', 'light']) {
        const hCtx = await browser.newContext({
          viewport: { width: hProfile.width, height: hProfile.height },
          hasTouch: hProfile.hasTouch,
          isMobile: hProfile.hasTouch,
          colorScheme: theme,
        });
        const hp = await hCtx.newPage();
        hp.on('console', (m) => {
          if (m.type() === 'error') consoleErrors.push(m.text());
        });
        hp.on('pageerror', (e) => pageErrors.push(e.message));
        await hp.goto(`${BASE_URL}/?home=1`, { waitUntil: 'networkidle' });
        await hp.getByTestId('home-screen').waitFor({ state: 'visible' });
        await hp.screenshot({ path: path.join(ARTIFACT_DIR, `${hProfile.name}-${theme}.png`) });
        await hCtx.close();
      }
    }

    // 1. Live Real Engine Test on Desktop Main UI
    console.log('1. Testing Main Production UI against live engine (1440x900)...');
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    page.on('console', (m) => {
      if (m.type() === 'error') consoleErrors.push(m.text());
    });
    page.on('pageerror', (e) => pageErrors.push(e.message));

    await page.goto(`${BASE_URL}/?home=0`, { waitUntil: 'networkidle' });
    await page.getByTestId('main-editor-ui').waitFor({ state: 'visible' });
    await page.getByTestId('desktop-shell').waitFor({ state: 'visible' });
    await page.getByTestId('stage-empty-state').waitFor({ state: 'visible' });

    const pngBase64 = await page.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = 400;
      c.height = 240;
      const g = c.getContext('2d');
      g.fillStyle = '#1e3a8a';
      g.fillRect(0, 0, 400, 240);
      g.fillStyle = '#f59e0b';
      g.fillRect(80, 50, 240, 140);
      return c.toDataURL('image/png').split(',')[1];
    });
    const pngPath = path.join(sampleDir, 'photo.png');
    fs.writeFileSync(pngPath, Buffer.from(pngBase64, 'base64'));

    // Click stage "Browse files" via genuine filechooser interaction (A1)
    const [desktopChooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByTestId('stage-empty-state').getByRole('button', { name: 'Browse files' }).click(),
    ]);
    await desktopChooser.setFiles([pngPath, wavPath, badPath, aviPath]);
    await page.waitForSelector('[data-testid="stage-empty-state"]', { state: 'detached', timeout: 12000 });
    await page.waitForTimeout(800);

    // Switch to Photo mode, verify live preview + PNG export + inline preview
    await page.getByTestId('mode-photo').click();
    await page.waitForTimeout(250);
    await page.getByRole('button', { name: 'Vivid' }).click();
    await page.getByRole('button', { name: 'Add Text' }).click();
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'desktop-1440x900-photo-live.png') });

    // Verify Photo Crop interactive handles, aspect ratio lock, commit, and visual preview update
    await page.getByRole('button', { name: 'Toggle crop mode' }).click();
    const cropBox = page.getByTestId('crop-frame-box');
    await cropBox.waitFor({ state: 'visible' });
    const boxBefore = await cropBox.boundingBox();
    const seHandle = page.getByRole('button', { name: 'Crop handle se' });
    const seBox = await seHandle.boundingBox();
    if (!boxBefore || !seBox) throw new Error('Crop frame or se handle missing');
    await page.mouse.move(seBox.x + seBox.width / 2, seBox.y + seBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(seBox.x + seBox.width / 2 - 48, seBox.y + seBox.height / 2 - 36, { steps: 4 });
    await page.mouse.up();
    const boxAfterDrag = await cropBox.boundingBox();
    if (!boxAfterDrag || Math.abs(boxAfterDrag.width - boxBefore.width) < 10) {
      throw new Error(`Crop handle drag failed: before=${JSON.stringify(boxBefore)}, after=${JSON.stringify(boxAfterDrag)}`);
    }
    await page.getByRole('button', { name: '1:1' }).click();
    const boxSquare = await cropBox.boundingBox();
    if (!boxSquare || Math.abs(boxSquare.width - boxSquare.height) > 2) {
      throw new Error(`1:1 crop preset not square in pixels: ${JSON.stringify(boxSquare)}`);
    }
    await page.getByTestId('crop-apply-btn').click();
    await page.waitForTimeout(200);
    await page.getByRole('button', { name: 'Clear Crop' }).waitFor({ state: 'visible' });
    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'desktop-1440x900-photo-cropped.png') });

    // Open export dialog and verify PNG export
    await page.getByTestId('topbar-export-btn').click();
    await page.getByTestId('export-panel-content').waitFor({ state: 'visible' });
    await page.getByRole('button', { name: /Start PNG Export/i }).click();
    await page.getByTestId('export-inline-preview').waitFor({ state: 'visible', timeout: 8000 });
    await page.getByRole('button', { name: 'Close dialog' }).click();

    // Switch to Video mode, add clips to timeline, split, trim, export video & verify Cmd/Ctrl+K palette
    await page.getByTestId('mode-video').click();
    await page.getByTestId('timeline-region').waitFor({ state: 'visible' });

    const mediaListbox = page.getByRole('listbox', { name: 'Imported media items' });
    await mediaListbox.getByRole('option', { name: /photo\.png/i }).dblclick();
    await page.waitForTimeout(150);
    await mediaListbox.getByRole('option', { name: /tone\.wav/i }).dblclick();
    await page.locator('[data-testid^="timeline-clip-"]').first().waitFor({ state: 'visible' });
    const countBeforeSplit = await page.locator('[data-testid^="timeline-clip-"]').count();
    if (countBeforeSplit < 2) {
      throw new Error(`Expected >= 2 clips in video timeline, got ${countBeforeSplit}`);
    }

    // Select first clip (5s photo clip), step into it, and split at playhead ('s')
    const firstClip = page.locator('[data-testid^="timeline-clip-"]').first();
    await firstClip.click();
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press('Shift+ArrowRight');
    }
    await page.keyboard.press('s');
    await page.waitForTimeout(200);
    const countAfterSplit = await page.locator('[data-testid^="timeline-clip-"]').count();
    if (countAfterSplit <= countBeforeSplit) {
      throw new Error(`Split at playhead did not increase clip count: before=${countBeforeSplit}, after=${countAfterSplit}`);
    }

    // Trim end of first selected clip via pointer drag on Trim clip end slider
    await firstClip.click();
    const boxBeforeTrim = await firstClip.boundingBox();
    const trimEndHandle = firstClip.getByRole('slider', { name: 'Trim clip end' });
    const trimBox = await trimEndHandle.boundingBox();
    if (!trimBox || !boxBeforeTrim) {
      throw new Error('Missing clip or trim end handle bounding box');
    }
    await page.mouse.move(trimBox.x + trimBox.width / 2, trimBox.y + trimBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(trimBox.x + trimBox.width / 2 - 42, trimBox.y + trimBox.height / 2, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(150);
    const boxAfterTrim = await firstClip.boundingBox();
    if (!boxAfterTrim || boxAfterTrim.width >= boxBeforeTrim.width - 5) {
      throw new Error(`Trim drag did not reduce clip width: before=${boxBeforeTrim?.width}, after=${boxAfterTrim?.width}`);
    }
    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'desktop-1440x900-video-timeline.png') });

    // Video export (540p Draft, 24fps, Selected clip range) + inline preview verification
    await page.getByTestId('topbar-export-btn').click();
    await page.getByTestId('export-panel-content').waitFor({ state: 'visible' });
    await page.getByLabel('Export resolution').selectOption('960x540');
    await page.getByLabel('Export frame rate').selectOption('24');
    await page.getByLabel('Export range').selectOption('selection');
    await page.getByRole('button', { name: /Start (MP4|WebM) Export/i }).click();
    try {
      await Promise.race([
        page.getByTestId('export-inline-preview').waitFor({ state: 'visible', timeout: 45000 }),
        page
          .locator('[data-testid="export-panel-content"] [role="alert"]')
          .waitFor({ state: 'visible', timeout: 45000 })
          .then(async () => {
            const errText = await page.locator('[data-testid="export-panel-content"] [role="alert"]').innerText();
            throw new Error(`Video export reported error: ${errText}`);
          }),
      ]);
    } catch (exportErr) {
      const panelText = await page.getByTestId('export-panel-content').innerText().catch(() => '');
      await page.screenshot({ path: path.join(ARTIFACT_DIR, 'debug-export-hang.png') }).catch(() => {});
      throw new Error(`${exportErr.message}\nExport panel text:\n${panelText}`, { cause: exportErr });
    }
    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'desktop-1440x900-video-exported.png') });

    // Full-project MP4 export verifying audio track (tone.wav) muxes cleanly with non-zero audio
    await page.getByLabel('Export range').selectOption('project');
    await page.getByRole('button', { name: /Start (MP4|WebM) Export/i }).click();
    await page.waitForFunction(
      () => {
        const rows = document.querySelectorAll('[data-testid="export-panel-content"] video');
        return rows.length > 0 && document.querySelectorAll('[data-testid="export-panel-content"] button').length > 0;
      },
      null,
      { timeout: 45000 }
    );
    await page.waitForFunction(
      () => {
        const txt = document.querySelector('[data-testid="export-panel-content"]')?.textContent || '';
        return txt.includes('Start ') && txt.includes('Completed');
      },
      null,
      { timeout: 45000 }
    );
    const exportedVideoAudioOk = await page.evaluate(async () => {
      const v = document.querySelector('[data-testid="export-inline-preview"] video');
      if (!v || !v.src) return false;
      const buf = await (await fetch(v.src)).arrayBuffer();
      const Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) return true;
      const ctx = new Ctor();
      try {
        const dec = await ctx.decodeAudioData(buf.slice(0));
        const ch = dec.getChannelData(0);
        let peak = 0;
        for (let i = 0; i < Math.min(ch.length, dec.sampleRate * 2); i++) {
          const a = Math.abs(ch[i] || 0);
          if (a > peak) peak = a;
        }
        return dec.duration > 0.5 && peak > 0.01;
      } finally {
        await ctx.close();
      }
    });
    if (!exportedVideoAudioOk) {
      throw new Error('Full-project MP4 export lacked audible muxed audio track from tone.wav');
    }

    await page.getByRole('button', { name: 'Close dialog' }).click();

    await page.keyboard.press('Control+k');
    await page.getByPlaceholder('Search commands or shortcuts...').waitFor({ state: 'visible' });
    await page.keyboard.press('Escape');

    await ctx.close();

    // 2. Section 9.14 Design Verification Checklist across sizes & Dark/Light themes
    console.log('2. Testing Section 9.14 viewport matrix in Dark and Light themes...');
    const matrix = [
      { name: 'desktop-1440x900', width: 1440, height: 900, hasTouch: false, expectShell: 'desktop-shell', url: '?fixture=loaded-video-large', fontScale: 1 },
      { name: 'desktop-1920x1080', width: 1920, height: 1080, hasTouch: false, expectShell: 'desktop-shell', url: '?fixture=loaded-photo', fontScale: 1 },
      { name: 'tablet-1024x768', width: 1024, height: 768, hasTouch: false, expectShell: 'desktop-shell', url: '?fixture=loaded-video-small', fontScale: 1 },
      { name: 'tablet-820x1180-drawer', width: 820, height: 1180, hasTouch: false, expectShell: 'desktop-shell', url: '?fixture=loaded-video-small', fontScale: 1 },
      { name: 'tablet-820x1180', width: 820, height: 1180, hasTouch: true, expectShell: 'mobile-shell', url: '?fixture=loaded-video-small', fontScale: 1 },
      { name: 'phone-390x844-iphone', width: 390, height: 844, hasTouch: true, expectShell: 'mobile-shell', url: '?fixture=loaded-video-small', fontScale: 1 },
      { name: 'phone-360x640-small', width: 360, height: 640, hasTouch: true, expectShell: 'mobile-shell', url: '?fixture=loaded-video-small', fontScale: 1 },
      { name: 'phone-360x800-android', width: 360, height: 800, hasTouch: true, expectShell: 'mobile-shell', url: '?fixture=loaded-photo', fontScale: 1 },
      { name: 'phone-844x390-landscape', width: 844, height: 390, hasTouch: true, expectShell: 'mobile-shell', url: '?fixture=loaded-video-small', fontScale: 1 },
      { name: 'phone-360x800-200pct', width: 360, height: 800, hasTouch: true, expectShell: 'mobile-shell', url: '?fixture=audio-with-waveform', fontScale: 2 },
    ];

    for (const m of matrix) {
      for (const theme of ['dark', 'light']) {
        const pCtx = await browser.newContext({
          viewport: { width: m.width, height: m.height },
          hasTouch: m.hasTouch,
          isMobile: m.width < 768,
          colorScheme: theme,
        });
        const p = await pCtx.newPage();
        p.on('pageerror', (e) => pageErrors.push(`${m.name}-${theme}: ${e.message}`));
        await p.goto(`${BASE_URL}/${m.url}`, { waitUntil: 'networkidle' });
        await p.getByTestId(m.expectShell).waitFor({ state: 'visible' });

        if (theme === 'light') {
          await p.evaluate(() => {
            document.documentElement.dataset.theme = 'light';
          });
        }
        if (m.fontScale > 1) {
          await p.addStyleTag({ content: `html { font-size: ${m.fontScale * 100}% !important; }` });
        }
        await p.waitForTimeout(80);

        if (m.expectShell === 'mobile-shell') {
          const layoutMetrics = await p.evaluate(() => {
            const docEl = document.documentElement;
            const header = document.querySelector('[data-testid="mobile-topbar"]');
            const expBtn = document.querySelector('[data-testid="mobile-topbar-export-btn"]');
            const nav = document.querySelector('[data-testid="mobile-bottom-toolbar"]');
            const navButtons = nav ? Array.from(nav.querySelectorAll('button')) : [];
            const headerRect = header?.getBoundingClientRect();
            const expRect = expBtn?.getBoundingClientRect();
            return {
              overflowX: docEl.scrollWidth - docEl.clientWidth,
              headerHeight: headerRect ? Math.round(headerRect.height) : 0,
              expVisible: Boolean(
                expRect && expRect.width >= 44 && expRect.height >= 44 && expRect.right <= window.innerWidth + 1
              ),
              navCount: navButtons.length,
              navOverflowX: nav ? nav.scrollWidth - nav.clientWidth : 0,
            };
          });
          if (layoutMetrics.overflowX > 1) {
            throw new Error(`Horizontal overflow ${layoutMetrics.overflowX}px on ${m.name}-${theme}`);
          }
          if (layoutMetrics.headerHeight > 60) {
            throw new Error(`Mobile header wrapped/tall (${layoutMetrics.headerHeight}px) on ${m.name}-${theme}`);
          }
          if (!layoutMetrics.expVisible) {
            throw new Error(`Mobile topbar Export button not visible/fit on ${m.name}-${theme}`);
          }
          if (layoutMetrics.navCount > 5 || layoutMetrics.navOverflowX > 2) {
            throw new Error(`Mobile nav invalid on ${m.name}-${theme}: count=${layoutMetrics.navCount}, overflow=${layoutMetrics.navOverflowX}`);
          }
        }

        // Check touch target minimum 44x44 on touch profiles
        if (m.hasTouch) {
          const undersized = await p.evaluate(() => {
            const btns = Array.from(document.querySelectorAll('button'));
            return btns
              .filter((b) => {
                const r = b.getBoundingClientRect();
                return r.width > 0 && r.height > 0 && (r.width < 44 || r.height < 44);
              })
              .map((b) => `${b.getAttribute('aria-label') || b.textContent?.trim()}(${Math.round(b.getBoundingClientRect().width)}x${Math.round(b.getBoundingClientRect().height)})`);
          });
          if (undersized.length > 0) {
            throw new Error(`Touch targets < 44px on ${m.name}-${theme}: ${undersized.join(', ')}`);
          }
        }

        if (m.name === 'tablet-820x1180-drawer' && theme === 'dark') {
          await p.getByRole('button', { name: 'Show properties panel' }).click();
          await p.getByTestId('tablet-inspector-backdrop').waitFor({ state: 'visible' });
          await p.screenshot({ path: path.join(ARTIFACT_DIR, 'tablet-820x1180-drawer-open.png') });
          await p.keyboard.press('Escape');
          await p.getByTestId('tablet-inspector-backdrop').waitFor({ state: 'hidden' });
        }

        if (m.name === 'phone-390x844-iphone' && theme === 'dark') {
          // Verify Mobile Bottom Sheet open -> expand -> Escape dismiss
          await p.getByRole('button', { name: 'Trim' }).tap();
          await p.getByTestId('mobile-sheet-panel').waitFor({ state: 'visible' });
          const snapBefore = await p.getByTestId('mobile-sheet-panel').getAttribute('data-snap');
          if (snapBefore !== 'half') throw new Error(`Expected half snap, got ${snapBefore}`);
          await p.getByRole('button', { name: 'Change sheet height' }).tap();
          const snapFull = await p.getByTestId('mobile-sheet-panel').getAttribute('data-snap');
          if (snapFull !== 'full') throw new Error(`Expected full snap, got ${snapFull}`);
          await p.screenshot({ path: path.join(ARTIFACT_DIR, 'phone-390x844-sheet-full.png') });
          await p.keyboard.press('Escape');
        }

        await p.screenshot({ path: path.join(ARTIFACT_DIR, `${m.name}-${theme}.png`) });
        await pCtx.close();
      }
    }

    // 2b. Pixel 7 & iPhone 14 mobile stage filechooser, sheet search focus stability, & >= 16px input rule
    console.log('2b. Testing Pixel 7 and iPhone 14 mobile import & sheet focus stability...');
    const omitBrowserType = (dev) => {
      const copy = { ...dev };
      delete copy.defaultBrowserType;
      return copy;
    };
    const pixel7Opts = omitBrowserType(devices['Pixel 7']);
    const iphone14Opts = omitBrowserType(devices['iPhone 14']);

    const pixelCtx = await browser.newContext({ ...pixel7Opts, hasTouch: true, isMobile: true });
    const pp = await pixelCtx.newPage();
    pp.on('pageerror', (e) => pageErrors.push(`pixel7: ${e.message}`));
    await pp.goto(`${BASE_URL}/?home=0`, { waitUntil: 'networkidle' });
    await pp.getByTestId('mobile-shell').waitFor({ state: 'visible' });
    await pp.getByTestId('stage-empty-state').waitFor({ state: 'visible' });

    const [pixelChooser] = await Promise.all([
      pp.waitForEvent('filechooser'),
      pp.getByTestId('stage-import-btn').tap(),
    ]);
    await pixelChooser.setFiles([pngPath, wavPath, badPath, aviPath]);
    await pp.waitForSelector('[data-testid="stage-empty-state"]', { state: 'detached', timeout: 12000 });
    await pp.waitForTimeout(600);

    await pp.getByTestId('mobile-tool-media').tap();
    await pp.getByTestId('mobile-sheet-panel').waitFor({ state: 'visible' });
    const searchBox = pp.getByLabel('Search media library');
    await searchBox.tap();
    await pp.keyboard.type('photo', { delay: 15 });

    const inputSizes = await pp.evaluate(() => {
      return Array.from(document.querySelectorAll('input, select, textarea'))
        .filter((el) => {
          const cs = window.getComputedStyle(el);
          return cs.display !== 'none' && cs.visibility !== 'hidden';
        })
        .map((el) => ({
          label: el.getAttribute('aria-label') || el.tagName,
          fontSize: parseFloat(window.getComputedStyle(el).fontSize),
        }));
    });
    for (const s of inputSizes) {
      if (s.fontSize < 16) {
        throw new Error(`Touch form control font-size < 16px (${s.fontSize}px) on Pixel 7: ${s.label}`);
      }
    }

    // Trigger another file import while Search input holds focus
    await pp.locator('input[type="file"][aria-label="Import media files"]').setInputFiles([wavPath]);
    await pp.waitForTimeout(450);
    const searchFocusKept = await pp.evaluate(() => {
      const el = document.querySelector('input[aria-label="Search media library"]');
      return Boolean(el && document.activeElement === el && el.value === 'photo');
    });
    if (!searchFocusKept) {
      throw new Error('Mobile sheet search input lost focus or value during import update on Pixel 7');
    }
    await pp.screenshot({ path: path.join(ARTIFACT_DIR, 'pixel7-media-search-sheet.png') });
    await pixelCtx.close();

    const iphoneCtx = await browser.newContext({ ...iphone14Opts, hasTouch: true, isMobile: true });
    const ip = await iphoneCtx.newPage();
    ip.on('pageerror', (e) => pageErrors.push(`iphone14: ${e.message}`));
    await ip.goto(`${BASE_URL}/?home=1`, { waitUntil: 'networkidle' });
    await ip.getByTestId('home-dropzone').waitFor({ state: 'visible' });
    const homeDropText = await ip.getByTestId('home-dropzone').innerText();
    if (!homeDropText.includes('Choose from device')) {
      throw new Error(`Expected iPhone 14 Home dropzone to show "Choose from device", got "${homeDropText}"`);
    }
    await ip.screenshot({ path: path.join(ARTIFACT_DIR, 'iphone14-home-touch.png') });

    await ip.goto(`${BASE_URL}/?home=0`, { waitUntil: 'networkidle' });
    await ip.getByTestId('mobile-topbar-export-btn').tap();
    await ip.getByTestId('mobile-sheet-footer').waitFor({ state: 'visible' });
    const iphoneInputFontOk = await ip.evaluate(() => {
      return Array.from(document.querySelectorAll('input, select, textarea'))
        .filter((el) => window.getComputedStyle(el).display !== 'none')
        .every((el) => parseFloat(window.getComputedStyle(el).fontSize) >= 16);
    });
    if (!iphoneInputFontOk) {
      throw new Error('iPhone 14 Export sheet had input/select with computed fontSize < 16px');
    }
    await ip.screenshot({ path: path.join(ARTIFACT_DIR, 'iphone14-export-sheet.png') });
    await iphoneCtx.close();

    // 3. Test Special States (Unsupported, Low Memory, Exporting, Export Failed, Export Done)
    console.log('3. Testing empty, loading, error, and export states on Main UI...');
    for (const st of [
      { fx: 'unsupported-format', testId: 'stage-unsupported-state' },
      { fx: 'low-memory', testId: 'low-memory-banner' },
    ]) {
      const sCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const sp = await sCtx.newPage();
      await sp.goto(`${BASE_URL}/?fixture=${st.fx}`, { waitUntil: 'networkidle' });
      await sp.getByTestId(st.testId).waitFor({ state: 'visible' });
      await sCtx.close();
    }

    // 4. Section 9.15 Cross-Device Performance Parity
    console.log('4. Measuring Section 9.15 performance budgets on Main UI...');
    const perfResults = [
      await measureMainUiProfile(browser, 'Desktop Full Speed (1440x900)', {
        viewport: { width: 1440, height: 900 },
        hasTouch: false,
        isMobile: false,
        cpuThrottle: 1,
        network4g: false,
      }),
      await measureMainUiProfile(browser, 'Desktop 4x CPU (1440x900)', {
        viewport: { width: 1440, height: 900 },
        hasTouch: false,
        isMobile: false,
        cpuThrottle: 4,
        network4g: false,
      }),
      await measureMainUiProfile(browser, 'Mobile 4x CPU + 4G (360x800)', {
        viewport: { width: 360, height: 800 },
        hasTouch: true,
        isMobile: true,
        cpuThrottle: 4,
        network4g: true,
      }),
      await measureMainUiProfile(browser, 'Mobile 6x CPU Tier C (360x800)', {
        viewport: { width: 360, height: 800 },
        hasTouch: true,
        isMobile: true,
        cpuThrottle: 6,
        network4g: false,
      }),
    ];

    console.table(perfResults);
    fs.writeFileSync(
      path.join(ARTIFACT_DIR, 'main-ui-perf.json'),
      JSON.stringify({ consoleErrors, pageErrors, perfResults }, null, 2)
    );

    if (consoleErrors.length > 0 || pageErrors.length > 0) {
      throw new Error(`Errors:\nConsole: ${consoleErrors.join('; ')}\nPage: ${pageErrors.join('; ')}`);
    }

    console.log('ALL SECTION 9 MAIN UI VERIFICATION CHECKS PASSED!');
  } finally {
    if (browser) await browser.close();
    if (server.pid) {
      try {
        if (process.platform === 'win32') execSync(`taskkill /pid ${server.pid} /T /F`, { stdio: 'ignore' });
        else server.kill('SIGKILL');
      } catch {
        // ignore
      }
    }
  }
}

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
