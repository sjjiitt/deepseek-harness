import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { defineConfig } from 'vitest/config'
import tsconfigPaths from 'vite-tsconfig-paths'
import { standardDecoratorPlugin } from '../../vitest.shared.ts'

const repositoryRequire = createRequire(new URL('../../package.json', import.meta.url))
const rendererRequire = createRequire(repositoryRequire.resolve('@testing-library/react'))

export default defineConfig({
  root: fileURLToPath(new URL('../../', import.meta.url)),
  resolve: {
    dedupe: ['react', 'react-dom'],
    alias: ['react', 'react/jsx-runtime', 'react/jsx-dev-runtime', 'react-dom', 'react-dom/client'].map(name => ({
      find: new RegExp(`^${name}$`), replacement: rendererRequire.resolve(name),
    })),
  },
  plugins: [tsconfigPaths({ projects: [fileURLToPath(new URL('../../tsconfig.base.json', import.meta.url))] }), standardDecoratorPlugin()],
  test: {
    include: [fileURLToPath(new URL('./tests/**/*.spec.{ts,tsx}', import.meta.url)).replaceAll('\\', '/')],
    testTimeout: 30_000,
    hookTimeout: 30_000,
    maxWorkers: 2,
  },
})
