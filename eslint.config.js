import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';

export default tseslint.config(
  {
    ignores: ['dist/**', 'node_modules/**', 'public/**', 'coverage/**'],
  },
  {
    files: ['scripts/**/*.mjs'],
    languageOptions: {
      globals: {
        console: 'readonly',
        process: 'readonly',
        Buffer: 'readonly',
        fetch: 'readonly',
        setTimeout: 'readonly',
      },
    },
  },
  {
    files: ['scripts/verify-browser-e2e.mjs', 'scripts/verify-main-ui.mjs'],
    languageOptions: {
      globals: {
        window: 'readonly',
        document: 'readonly',
        performance: 'readonly',
        PerformanceObserver: 'readonly',
        requestAnimationFrame: 'readonly',
        MediaRecorder: 'readonly',
        Blob: 'readonly',
        btoa: 'readonly',
        Event: 'readonly',
        PointerEvent: 'readonly',
        MediaStream: 'readonly',
      },
    },
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/**/*.{ts,tsx}'],
    plugins: {
      'react-hooks': reactHooks,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/consistent-type-imports': [
        'warn',
        { prefer: 'type-imports', fixStyle: 'inline-type-imports' },
      ],
    },
  },
  {
    files: ['src/ui-placeholder/**/*.{ts,tsx}', 'src/ui/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/engine/**', '../engine*', '../../engine*', 'src/engine/**'],
              message: 'UI code must never import from src/engine. Import from "@api" instead.',
            },
            {
              group: ['**/app/**', '../app*', '../../app*', 'src/app/**'],
              message: 'UI code must never import from src/app.',
            },
            {
              group: ['../api*', '../../api*', '**/src/api/**'],
              message: 'UI code must import the API exclusively via "@api".',
            },
            {
              group: ['@ffmpeg/*', 'dexie', 'comlink', 'zustand', 'wavesurfer.js'],
              message: 'UI code must not import media/storage engine packages directly; use "@api".',
            },
          ],
        },
      ],
      'no-restricted-globals': [
        'error',
        {
          name: 'Worker',
          message: 'UI code must not instantiate Web Workers directly; use "@api".',
        },
        {
          name: 'AudioContext',
          message: 'UI code must not use AudioContext directly; use "@api".',
        },
        {
          name: 'VideoDecoder',
          message: 'UI code must not use WebCodecs directly; use "@api".',
        },
        {
          name: 'VideoEncoder',
          message: 'UI code must not use WebCodecs directly; use "@api".',
        },
      ],
    },
  },
  {
    files: ['src/engine/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['react', 'react-dom', 'react/*'],
              message: 'src/engine must remain headless and framework-free (no React imports).',
            },
            {
              group: ['**/ui/**', '**/ui-placeholder/**', '../ui*', '../../ui*'],
              message: 'src/engine must never import from src/ui or src/ui-placeholder.',
            },
            {
              group: ['**/app/**', '../app*', '../../app*'],
              message: 'src/engine must never import from src/app.',
            },
            {
              group: ['**/api/**', '../api*', '../../api*', '@api', '@api/*'],
              message: 'src/engine must never import from src/api.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/app/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/engine/**', '../engine*', '../../engine*'],
              message: 'src/app must not import src/engine directly; use "@api".',
            },
          ],
        },
      ],
    },
  }
);
