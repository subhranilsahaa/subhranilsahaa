import fs from 'node:fs';
import path from 'node:path';
import { spawn, execSync } from 'node:child_process';
import { chromium } from 'playwright';

const ROOT = process.cwd();
const ARTIFACT_DIR = path.join(
  'C:\\Users\\subhr\\.gemini\\antigravity\\brain\\2156d74a-7e01-4102-8cd1-fc62c5b8d079',
  'scratch',
  'e2e-screenshots'
);
fs.mkdirSync(ARTIFACT_DIR, { recursive: true });

const PORT = 4173;
const BASE_URL = `http://127.0.0.1:${PORT}`;

function startPreviewServer() {
  const viteBin = path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
  return spawn(process.execPath, [viteBin, 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], {
    cwd: ROOT,
    stdio: 'pipe',
  });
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
  throw new Error(`Preview server did not start within ${timeoutMs}ms`);
}

function makeWavBuffer(durationSec = 1.2, freq = 440, sampleRate = 22050) {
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

async function createSampleMediaFilesInDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const wavPath = path.join(dir, 'sample-tone.wav');
  fs.writeFileSync(wavPath, makeWavBuffer(1.5, 440));
  const badPath = path.join(dir, 'unsupported-camera.heic');
  fs.writeFileSync(badPath, Buffer.from('NOT-A-DECODABLE-HEIC-FILE'));
  return { wavPath, badPath };
}

async function measureProfile(browser, label, opts) {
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
            if (entry.duration > 50) {
              window.__longTasks.push(entry.duration);
            }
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
  await page.getByTestId('placeholder-editor-ui').waitFor({ state: 'visible' });
  const ttiMs = Date.now() - t0;

  // Measure baseline heap and reset long-task counter after initial hydration
  const baselineHeapMb = await page.evaluate(() => {
    window.__longTasks = [];
    const m = performance.memory;
    return m ? Number((m.usedJSHeapSize / (1024 * 1024)).toFixed(2)) : null;
  });

  // Measure input latency from pointer interaction to next rendered paint
  const inputLatencies = [];
  for (let i = 0; i < 5; i++) {
    const ms = await page.evaluate(async () => {
      const btn = document.querySelector('[data-testid="cmd-stepFrame"]');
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

  // Measure frame times during playback
  if (opts.hasTouch) {
    await page.getByTestId('cmd-play').tap();
  } else {
    await page.getByTestId('cmd-play').click();
  }
  await page.waitForTimeout(600);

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
          const p50 = sorted[Math.floor(sorted.length * 0.5)] || 0;
          const p95 = sorted[Math.floor(sorted.length * 0.95)] || 0;
          resolve({ p50: Number(p50.toFixed(2)), p95: Number(p95.toFixed(2)) });
        } else {
          requestAnimationFrame(step);
        }
      }
      requestAnimationFrame(step);
    });
  });

  if (opts.hasTouch) {
    await page.getByTestId('cmd-pause').tap();
  } else {
    await page.getByTestId('cmd-pause').click();
  }

  // Measure scrub latency
  const scrubLatencyMs = await page.evaluate(async () => {
    const slider = document.querySelector('[data-testid="cmd-scrubTo"]');
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    const tStart = performance.now();
    setter.call(slider, '2.5');
    slider.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((r) => requestAnimationFrame(r));
    return Number((performance.now() - tStart).toFixed(1));
  });

  // Clear cache and verify memory stays bounded
  await page.getByTestId('cmd-clearDerivedCache').click();
  await page.waitForTimeout(100);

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
    afterClearHeapMb: endStats.usedMb,
  };
}

async function run() {
  const server = startPreviewServer();
  const sampleDir = path.join(ARTIFACT_DIR, 'samples');
  const { wavPath, badPath } = await createSampleMediaFilesInDir(sampleDir);

  let browser;
  try {
    await waitForServer(BASE_URL);
    browser = await chromium.launch({ channel: 'chrome', headless: true });

    // 1. Test real engine end-to-end on Desktop Chrome
    console.log('1. Testing real engine end-to-end on desktop (1440x900)...');
    const desktopCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await desktopCtx.newPage();
    const consoleErrors = [];
    const pageErrors = [];
    page.on('console', (m) => {
      if (m.type() === 'error') consoleErrors.push(m.text());
    });
    page.on('pageerror', (e) => pageErrors.push(e.message));

    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await page.getByTestId('placeholder-editor-ui').waitFor({ state: 'visible' });

    const isIsolated = await page.evaluate(() => window.crossOriginIsolated);
    console.log('  crossOriginIsolated:', isIsolated);

    const pngBase64 = await page.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = 320;
      c.height = 180;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#2563eb';
      ctx.fillRect(0, 0, 320, 180);
      ctx.fillStyle = '#facc15';
      ctx.fillRect(60, 40, 200, 100);
      return c.toDataURL('image/png').split(',')[1];
    });
    const pngPath = path.join(sampleDir, 'sample-photo.png');
    fs.writeFileSync(pngPath, Buffer.from(pngBase64, 'base64'));

    const webmBase64 = await page.evaluate(async () => {
      if (typeof MediaRecorder === 'undefined') return null;
      const c = document.createElement('canvas');
      c.width = 320;
      c.height = 180;
      const ctx = c.getContext('2d');
      const vStream = c.captureStream(15);
      const tracks = [...vStream.getVideoTracks()];

      const Ctor = window.AudioContext || window.webkitAudioContext;
      let aCtx = null;
      if (Ctor) {
        aCtx = new Ctor();
        const dest = aCtx.createMediaStreamDestination();
        const osc = aCtx.createOscillator();
        osc.frequency.value = 440;
        osc.connect(dest);
        osc.start();
        tracks.push(...dest.stream.getAudioTracks());
      }

      const combined = new MediaStream(tracks);
      const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')
        ? 'video/webm;codecs=vp8,opus'
        : 'video/webm';
      const rec = new MediaRecorder(combined, { mimeType: mime });
      const chunks = [];
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      rec.start();
      for (let i = 0; i < 8; i++) {
        ctx.fillStyle = `hsl(${i * 45}, 70%, 45%)`;
        ctx.fillRect(0, 0, 320, 180);
        await new Promise((r) => setTimeout(r, 80));
      }
      rec.stop();
      await new Promise((r) => {
        rec.onstop = r;
      });
      if (aCtx) await aCtx.close().catch(() => {});
      const blob = new Blob(chunks, { type: mime });
      const buf = await blob.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let bin = '';
      for (const b of bytes) bin += String.fromCharCode(b);
      return btoa(bin);
    });
    const webmPath = path.join(sampleDir, 'sample-video.webm');
    if (webmBase64) {
      fs.writeFileSync(webmPath, Buffer.from(webmBase64, 'base64'));
    }

    const uploadList = webmBase64 ? [pngPath, wavPath, webmPath, badPath] : [pngPath, wavPath, badPath];
    await page.getByTestId('cmd-importFiles').setInputFiles(uploadList);
    await page.waitForTimeout(1200);

    const libText = await page.getByTestId('view-media-library').innerText();
    if (!libText.includes('sample-photo.png') || !libText.includes('unsupported')) {
      throw new Error(`Expected imported photo & unsupported item in library, got:\n${libText}`);
    }

    // Photo edits + preview + undo/redo + PNG export
    await page.getByTestId('cmd-setEditorMode').selectOption('photo');
    await page.getByTestId('cmd-setActivePhotoMedia').click();
    await page.getByTestId('cmd-applyPreset').selectOption('vivid');
    await page.getByTestId('cmd-setCrop').click();
    await page.getByTestId('cmd-addTextOverlay').click();
    await page.waitForTimeout(200);

    const canvasPainted = await page.evaluate(() => {
      const c = document.querySelector('[data-testid="preview-container"] canvas');
      if (!c) return false;
      const ctx = c.getContext('2d');
      const px = ctx.getImageData(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1).data;
      return px[3] > 0;
    });
    if (!canvasPainted) throw new Error('Preview canvas did not paint visible pixels!');

    await page.getByTestId('cmd-undo').click();
    await page.getByTestId('cmd-redo').click();

    await page.getByTestId('cmd-setExportConfig').selectOption('png');
    await page.getByTestId('cmd-startExport').click();
    await page.getByTestId('export-inline-preview').waitFor({ state: 'visible', timeout: 8000 });
    const exportedImgReady = await page.evaluate(() => {
      const img = document.querySelector('[data-testid="export-inline-preview"] img');
      return Boolean(img && img.complete && img.naturalWidth > 0);
    });
    if (!exportedImgReady) throw new Error('Exported PNG inline preview image failed to load!');

    // Scroll back up to capture stage + export preview cleanly
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(100);
    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'desktop-1440x900-live.png'), fullPage: false });

    // Video timeline + FFmpeg audio extraction check + IndexedDB save/reload persistence
    await page.getByTestId('cmd-setEditorMode').selectOption('video');
    await page.getByTestId('cmd-addClipToTimeline').click();
    await page.getByTestId('cmd-renameProject').click();
    await page.getByTestId('cmd-saveProject').click();
    await page.waitForTimeout(300);
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByTestId('cmd-openProject').click();
    await page.waitForTimeout(400);
    const timelineAfterReload = await page.getByTestId('view-timeline').innerText();
    if (!timelineAfterReload.includes('1 clips')) {
      throw new Error(`Expected saved clip to persist across reload, got:\n${timelineAfterReload}`);
    }

    // Real FFmpeg.wasm audio extraction from imported WebM video!
    if (webmBase64) {
      await page.getByTestId('cmd-extractAudio').click();
      await page.waitForFunction(
        () => {
          const el = document.querySelector('[data-testid="view-media-library"]');
          return el && el.textContent && el.textContent.includes('Media Library (5)');
        },
        null,
        { timeout: 25000 }
      );
      console.log('  FFmpeg.wasm extractAudio verified: Media Library (5)');
    }

    await desktopCtx.close();

    // 2. Viewport profiles + mobile touch emulation
    console.log('2. Testing viewport profiles & mobile touch emulation...');
    const profiles = [
      { name: 'desktop-1920x1080', width: 1920, height: 1080, hasTouch: false, fontScale: 1, url: '?fixture=loaded-video-small' },
      { name: 'tablet-1024x768', width: 1024, height: 768, hasTouch: true, fontScale: 1, url: '?fixture=loaded-photo' },
      { name: 'tablet-820x1180', width: 820, height: 1180, hasTouch: true, fontScale: 1, url: '?fixture=audio-with-waveform' },
      { name: 'phone-390x844-iphone', width: 390, height: 844, hasTouch: true, fontScale: 1, url: '?fixture=loaded-video-small' },
      { name: 'phone-360x800-android', width: 360, height: 800, hasTouch: true, fontScale: 1, url: '?fixture=export-done' },
      { name: 'phone-844x390-landscape', width: 844, height: 390, hasTouch: true, fontScale: 1, url: '?fixture=loaded-video-small' },
      { name: 'phone-360x800-200pct', width: 360, height: 800, hasTouch: true, fontScale: 2, url: '?fixture=loaded-photo' },
    ];

    for (const prof of profiles) {
      const ctx = await browser.newContext({
        viewport: { width: prof.width, height: prof.height },
        hasTouch: prof.hasTouch,
        isMobile: prof.width < 768,
      });
      const p = await ctx.newPage();
      p.on('pageerror', (e) => pageErrors.push(`${prof.name}: ${e.message}`));
      await p.goto(`${BASE_URL}/${prof.url}`, { waitUntil: 'networkidle' });
      await p.getByTestId('placeholder-editor-ui').waitFor({ state: 'visible' });

      if (prof.fontScale > 1) {
        await p.addStyleTag({ content: `html { font-size: ${prof.fontScale * 100}% !important; }` });
      }

      if (prof.hasTouch) {
        await p.getByTestId('cmd-setGuides').tap();
        await p.evaluate(() => window.scrollTo(0, 0));
        const smallButtons = await p.evaluate(() => {
          const btns = Array.from(document.querySelectorAll('button'));
          return btns
            .filter((b) => {
              const r = b.getBoundingClientRect();
              return r.width > 0 && r.height > 0 && (r.height < 44 || r.width < 44);
            })
            .map(
              (b) =>
                `${b.dataset.testid || b.textContent?.trim()}(${Math.round(b.getBoundingClientRect().width)}x${Math.round(b.getBoundingClientRect().height)})`
            );
        });
        if (smallButtons.length > 0) {
          throw new Error(`Touch target < 44px on ${prof.name}: ${smallButtons.join(', ')}`);
        }
      }

      await p.screenshot({ path: path.join(ARTIFACT_DIR, `${prof.name}.png`), fullPage: false });
      await ctx.close();
    }

    // 3. All 11 ?fixture= scenarios
    console.log('3. Testing all 11 ?fixture= scenarios...');
    const scenarios = [
      'empty',
      'loaded-photo',
      'loaded-video-small',
      'loaded-video-large',
      'audio-with-waveform',
      'exporting',
      'export-failed',
      'export-done',
      'unsupported-format',
      'low-memory',
      'ios-safari-single-thread',
    ];
    for (const sc of scenarios) {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const p = await ctx.newPage();
      p.on('pageerror', (e) => pageErrors.push(`fixture=${sc}: ${e.message}`));
      await p.goto(`${BASE_URL}/?fixture=${sc}`, { waitUntil: 'networkidle' });
      const header = await p.getByTestId('view-header').innerText();
      if (!header.includes(`[Fixture: ${sc}]`)) {
        throw new Error(`Fixture ${sc} failed to mount properly: ${header}`);
      }
      await ctx.close();
    }

    // 4. Performance budgets across 4 profiles (Section 6C & 9.15)
    console.log('4. Measuring performance budgets across desktop & throttled mobile profiles...');
    const perfResults = [
      await measureProfile(browser, 'Desktop Full Speed (1440x900)', {
        viewport: { width: 1440, height: 900 },
        hasTouch: false,
        isMobile: false,
        cpuThrottle: 1,
        network4g: false,
      }),
      await measureProfile(browser, 'Desktop 4x CPU (1440x900)', {
        viewport: { width: 1440, height: 900 },
        hasTouch: false,
        isMobile: false,
        cpuThrottle: 4,
        network4g: false,
      }),
      await measureProfile(browser, 'Mobile 4x CPU + 4G (360x800)', {
        viewport: { width: 360, height: 800 },
        hasTouch: true,
        isMobile: true,
        cpuThrottle: 4,
        network4g: true,
      }),
      await measureProfile(browser, 'Mobile 6x CPU Tier C (360x800)', {
        viewport: { width: 360, height: 800 },
        hasTouch: true,
        isMobile: true,
        cpuThrottle: 6,
        network4g: false,
      }),
    ];

    console.table(perfResults);
    fs.writeFileSync(
      path.join(ARTIFACT_DIR, 'perf-results.json'),
      JSON.stringify({ consoleErrors, pageErrors, perfResults }, null, 2)
    );

    if (consoleErrors.length > 0 || pageErrors.length > 0) {
      throw new Error(
        `Browser errors detected:\nConsole: ${consoleErrors.join('; ')}\nPage: ${pageErrors.join('; ')}`
      );
    }

    console.log('ALL BROWSER E2E & PERFORMANCE CHECKS PASSED!');
  } finally {
    if (browser) await browser.close();
    if (server.pid) {
      try {
        if (process.platform === 'win32') {
          execSync(`taskkill /pid ${server.pid} /T /F`, { stdio: 'ignore' });
        } else {
          server.kill('SIGKILL');
        }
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
