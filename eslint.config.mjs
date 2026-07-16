import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import tseslint from 'typescript-eslint';

const restrictedImports = [
  {
    group: ['@gameflow/*/src', '@gameflow/*/src/**'],
    message: '共享包只能通过 package.json 中声明的公开 export 使用。',
  },
  {
    group: ['apps/*', 'apps/**', '**/apps/*', '**/apps/**'],
    message: '应用之间不能直接引用；跨应用协作必须通过契约、数据库或队列。',
  },
];

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/.next/**',
      '**/dist/**',
      '**/build/**',
      '**/coverage/**',
      '**/playwright-report/**',
      '**/test-results/**',
      '**/*.config.js',
      '.codegraph/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx,mts,cts}'],
    languageOptions: {
      parserOptions: {
        ecmaVersion: 2022,
        sourceType: 'module',
      },
    },
    rules: {
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { fixStyle: 'inline-type-imports', prefer: 'type-imports' },
      ],
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      'no-restricted-imports': ['error', { patterns: restrictedImports }],
    },
  },
  {
    files: ['packages/**/*.{ts,tsx,mts,cts}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            ...restrictedImports,
            {
              group: ['../../apps/*', '../../apps/**', '../../../apps/*', '../../../apps/**'],
              message: '共享包不能依赖应用层。',
            },
          ],
        },
      ],
    },
  },
  prettier,
);
