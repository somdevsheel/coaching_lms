/** Integration/API tests: require a disposable Postgres (TEST_DATABASE_URL) and Redis (TEST_REDIS_URL). */
module.exports = {
  rootDir: '.',
  testRegex: '.*\\.e2e-spec\\.ts$',
  transform: { '^.+\\.ts$': ['ts-jest', { diagnostics: false }] },
  moduleFileExtensions: ['ts', 'js', 'json'],
  testEnvironment: 'node',
  setupFiles: ['./setup/env.ts'],
  globalSetup: './setup/global-setup.ts',
  testTimeout: 60000,
};
