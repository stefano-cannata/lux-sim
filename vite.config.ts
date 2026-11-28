import { defineConfig } from 'vite'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'

function sourceInfo(production: boolean) {
  const hash = createHash('sha256')
  function files(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
      const path = `${dir}/${entry.name}`
      return entry.isDirectory() ? files(path) : [path]
    })
  }
  for (const path of [...files('src'), 'index.html', 'package.json', 'package-lock.json', 'vite.config.ts'].sort()) {
    hash.update(path).update('\0').update(readFileSync(path)).update('\0')
  }
  const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8' }).trim()
  return { revision: git('rev-parse', 'HEAD'), dirty: git('status', '--porcelain').length > 0,
    sha256: hash.digest('hex'), production }
}

export default defineConfig(({ command }) => ({
  define: { __SOURCE_INFO__: JSON.stringify(sourceInfo(command === 'build')) },
  test: {
    environment: 'jsdom',
    globals: true,
  },
}))
