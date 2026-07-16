/** @type {import('jest').Config} */
module.exports = {
  clearMocks: true,
  collectCoverageFrom: ['src/**/*.{ts,tsx}', '!src/**/*.d.ts'],
  coverageDirectory: '<rootDir>/coverage',
  coverageProvider: 'v8',
  moduleFileExtensions: ['ts', 'tsx', 'js', 'jsx', 'json'],
  restoreMocks: true,
  testEnvironment: 'node',
  testTimeout: 60_000,
  transform: {
    '^.+\\.(t|j)sx?$': [
      'ts-jest',
      {
        diagnostics: true,
        isolatedModules: true,
        tsconfig: '<rootDir>/tsconfig.json',
      },
    ],
  },
};
