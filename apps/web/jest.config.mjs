import nextJest from 'next/jest.js';

const createJestConfig = nextJest({ dir: './' });

const config = {
  clearMocks: true,
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
  },
  setupFilesAfterEnv: ['<rootDir>/jest.setup.ts'],
  testEnvironment: 'jsdom',
  testPathIgnorePatterns: ['<rootDir>/e2e/', '/node_modules/', '/.next/'],
};

export default createJestConfig(config);
