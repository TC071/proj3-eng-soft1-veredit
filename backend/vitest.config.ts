import { defineConfig } from 'vitest/config';

/**
 * RS-00.2: base de testes do backend (também serve ao C-08).
 * Os testes ficam em tests/, fora de src/, para não entrarem no build (tsconfig: rootDir ./src).
 */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
