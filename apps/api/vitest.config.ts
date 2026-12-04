import ts from 'typescript';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/**
 * Transpiles TypeScript using `tsc` so NestJS decorator metadata (`emitDecoratorMetadata`)
 * is preserved without relying on native SWC binaries.
 */
function nestTypeScriptPlugin(): Plugin {
  return {
    name: 'nest-typescript-metadata',
    enforce: 'pre',
    transform(code, id) {
      if (!id.endsWith('.ts') || id.endsWith('.d.ts')) {
        return null;
      }

      const result = ts.transpileModule(code, {
        fileName: id,
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
          experimentalDecorators: true,
          emitDecoratorMetadata: true,
          esModuleInterop: true,
          sourceMap: true,
        },
      });

      return {
        code: result.outputText,
        map: result.sourceMapText ? JSON.parse(result.sourceMapText) : null,
      };
    },
  };
}

export default defineConfig({
  test: {
    globals: true,
    root: './',
    include: ['test/**/*.spec.ts', 'src/**/*.spec.ts'],
    exclude: ['test/postgres/**/*.pg.spec.ts', '**/node_modules/**', '**/dist/**'],
    setupFiles: ['test/vitest.setup.ts'],
    environment: 'node',
  },
  plugins: [nestTypeScriptPlugin()],
});
