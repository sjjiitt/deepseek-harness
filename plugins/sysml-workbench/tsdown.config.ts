import { clientBundle } from '../../packages/client/tsdown.client.ts'
import { decoratorPlugin } from '../../packages/typert/generator/lib/types/tsdown-plugin.js'

const bundle = clientBundle(import.meta.dirname, ['src/index.ts'], {
  lib: { fixedExtension: false, clean: false, dts: false, plugins: [decoratorPlugin()], deps: { neverBundle: [/^@deepseek-ai\//, 'zod'] } },
})

// Keep ELK's CommonJS helpers inside the factory: the module table cannot preload a generated static runtime chunk.
export default (context: Parameters<typeof bundle>[0]) => bundle(context).map(config => config.platform === 'browser'
  ? { ...config, outputOptions: { ...config.outputOptions, codeSplitting: false } }
  : config)
