import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  createFixtureApiRuntime,
  FIXTURE_SCENARIOS,
  type EditorApiRuntime,
} from '@api';
import { createRealApiRuntime } from '../../src/api/realRuntime';

describe('Fixture API vs Real API Parity', () => {
  it('has identical TypeScript return types and signatures', () => {
    type RealReturn = ReturnType<typeof createRealApiRuntime>;
    type FixtureReturn = ReturnType<typeof createFixtureApiRuntime>;

    expectTypeOf<RealReturn>().toEqualTypeOf<EditorApiRuntime>();
    expectTypeOf<FixtureReturn>().toEqualTypeOf<EditorApiRuntime>();
    expectTypeOf<RealReturn>().toEqualTypeOf<FixtureReturn>();
  });

  it('exposes the exact same runtime method and property keys on real and fixture runtimes', () => {
    const real = createRealApiRuntime();
    const fake = createFixtureApiRuntime('empty');

    const realKeys = Object.keys(real).sort();
    const fakeKeys = Object.keys(fake).sort();
    expect(fakeKeys).toEqual(realKeys);

    for (const key of realKeys) {
      const rVal = real[key as keyof EditorApiRuntime];
      const fVal = fake[key as keyof EditorApiRuntime];
      if (key !== 'fixtureName') {
        expect(typeof fVal).toBe(typeof rVal);
      }
    }

    real.dispose();
    fake.dispose();
  });

  it('supports every documented ?fixture= scenario cleanly without engine loading', async () => {
    expect(FIXTURE_SCENARIOS.length).toBe(11);

    for (const s of FIXTURE_SCENARIOS) {
      const rt = createFixtureApiRuntime(s.name);
      expect(rt.isFixture).toBe(true);
      expect(rt.fixtureName).toBe(s.name);
      expect(rt.getProject()).toBeDefined();
      expect(rt.getCapabilities()).toBeDefined();
      expect(rt.getExport()).toBeDefined();

      if (s.name === 'loaded-video-large') {
        expect(Object.keys(rt.getProject().clipsById).length).toBe(20);
        expect(rt.getProject().trackOrder.length).toBeGreaterThanOrEqual(4);
      }
      if (s.name === 'low-memory') {
        expect(rt.getProcessing().memoryWarning).toBe(true);
        expect(rt.getProcessing().qualitySteppedDown).toBe(true);
      }
      if (s.name === 'ios-safari-single-thread') {
        expect(rt.getCapabilities().singleThreadedFfmpeg).toBe(true);
        expect(rt.getCapabilities().isIosSafari).toBe(true);
      }
      if (s.name === 'unsupported-format') {
        expect(rt.getPreviewStatus().status).toBe('unsupported');
      }

      const container = document.createElement('div');
      const detach = rt.attachPreview(container);
      expect(container.querySelector('canvas')).not.toBeNull();
      detach();
      rt.dispose();
    }
  });
});
