import type { Config } from 'jest';

const config: Config = {
  verbose: true,
  preset: 'ts-jest',
  testMatch: ['**/__tests__/unit/**/*.test.ts'],
  collectCoverageFrom: ['src/**/*.ts', '!src/**/__tests__/**'],
  coverageReporters: ['json', 'json-summary', 'lcov', 'clover', 'text'],
};

export default config;
