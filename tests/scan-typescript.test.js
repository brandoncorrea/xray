import { describe, it, expect, afterEach } from 'vitest'
import { rmSync } from 'node:fs'
import { scan } from '../src/scan.js'
import { DEFAULTS } from '../src/config.js'
import { setupFixture } from './helpers/fixtures.js'

describe('scan on TypeScript', () => {
  let root

  function scanFixture(files) {
    root = setupFixture(files)
    return scan(root, {}, { ...DEFAULTS })
  }

  afterEach(() => {
    if (root)
      rmSync(root, { recursive: true, force: true })
  })

  it('scans .mts and .cts files by default', () => {
    const index = scanFixture({
      'src/server.mts': 'export const port: number = 8080\n',
      'src/legacy.cts': 'export const host: string = "localhost"\n'
    })
    expect(Object.keys(index).sort()).toEqual(['src/legacy.cts', 'src/server.mts'])
  })

  it('indexes a typed module with the fields and values a JavaScript module gets', () => {
    const index = scanFixture({
      'src/lerp.ts': [
        'export function lerp(from: number, to: number, t: number): number {',
        '  return from + (to - from) * t',
        '}',
        ''
      ].join('\n'),
      'src/main.ts': "import { lerp } from './lerp.js'\nexport const unit = lerp(0, 10, 0.5)\n",
      'tests/lerp.test.ts': 'export {}\n'
    })
    expect(index['src/lerp.ts']).toEqual({
      exports: ['lerp'],
      reExports: [],
      dependencies: [],
      dependents: ['src/main.ts'],
      tests: ['tests/lerp.test.ts'],
      lines: 3
    })
  })

  describe('resolving specifiers', () => {
    function testResolution(specifier, target) {
      it(`resolves ./${specifier} to ${target}`, () => {
        const index = scanFixture({
          'src/main.ts': `import './${specifier}'\n`,
          [`src/${target}`]: 'export {}\n'
        })
        expect(index['src/main.ts'].dependencies).toEqual([`src/${target}`])
      })
    }

    testResolution('lerp', 'lerp.ts')
    testResolution('lerp.js', 'lerp.ts')
    testResolution('Button', 'Button.tsx')
    testResolution('Button.js', 'Button.tsx')
    testResolution('Button.jsx', 'Button.tsx')
    testResolution('lerp.jsx', 'lerp.ts')
    testResolution('env', 'env.d.ts')
    testResolution('env.js', 'env.d.ts')
    testResolution('env.jsx', 'env.d.ts')
    testResolution('server.mjs', 'server.mts')
    testResolution('server.mjs', 'server.d.mts')
    testResolution('legacy.cjs', 'legacy.cts')
    testResolution('legacy.cjs', 'legacy.d.cts')

    it('keeps a .js specifier when the .js file exists beside a .ts file', () => {
      const index = scanFixture({
        'src/main.js': "import { lerp } from './lerp.js'\n",
        'src/lerp.js': 'export const lerp = n => n\n',
        'src/lerp.ts': 'export const lerp = (n: number) => n\n'
      })
      expect(index['src/main.js'].dependencies).toEqual(['src/lerp.js'])
    })

    function testPreference(specifier, candidates, target) {
      it(`prefers ${target} among ${candidates.join(', ')} for ./${specifier}`, () => {
        const index = scanFixture({
          'src/main.ts': `import './${specifier}'\n`,
          ...Object.fromEntries(
            candidates.map(candidate => [`src/${candidate}`, 'export {}\n']))
        })
        expect(index['src/main.ts'].dependencies).toEqual([`src/${target}`])
      })
    }

    // TypeScript's order: tryAddingExtensions in its module resolver
    testPreference('shape', ['shape.ts', 'shape.tsx', 'shape.d.ts'], 'shape.ts')
    testPreference('shape', ['shape.tsx', 'shape.d.ts'], 'shape.tsx')
    testPreference('shape.js', ['shape.ts', 'shape.tsx', 'shape.d.ts'], 'shape.ts')
    testPreference('shape.js', ['shape.tsx', 'shape.d.ts'], 'shape.tsx')
    testPreference('shape.jsx', ['shape.ts', 'shape.tsx'], 'shape.tsx')
    testPreference('shape.jsx', ['shape.ts', 'shape.d.ts'], 'shape.ts')
    testPreference('shape.mjs', ['shape.mts', 'shape.d.mts'], 'shape.mts')
    testPreference('shape.cjs', ['shape.cts', 'shape.d.cts'], 'shape.cts')

    it('resolves an extensionless import in a .jsx file to a sibling .d.ts', () => {
      const index = scanFixture({
        'src/App.jsx': "import { slugify } from './util'\n",
        'src/util.js': 'export const slugify = text => text\n',
        'src/util.d.ts': 'export declare function slugify(text: string): string\n'
      })
      expect(index['src/App.jsx'].dependencies).toEqual(['src/util.d.ts'])
    })

    it('resolves to a .ts file rather than a directory of the same name', () => {
      const index = scanFixture({
        'src/main.ts': "import { format } from './format'\n",
        'src/format.ts': 'export const format = (n: number) => `${n}`\n',
        'src/format/currency.ts': 'export const currency = 1\n'
      })
      expect(index['src/main.ts'].dependencies).toEqual(['src/format.ts'])
    })

    it('leaves a directory specifier as written, for index.ts as for index.js', () => {
      const index = scanFixture({
        'src/main.ts': "import { a } from './alpha'\nimport { b } from './beta'\n",
        'src/alpha/index.ts': 'export const a = 1\n',
        'src/beta/index.js': 'export const b = 2\n'
      })
      expect(index['src/main.ts'].dependencies).toEqual(['src/alpha', 'src/beta'])
    })
  })

  describe('dependencies', () => {
    it('counts type-only imports and re-exports as dependencies', () => {
      const index = scanFixture({
        'src/main.ts': [
          "import type { Point } from './point'",
          "import { type Size, area } from './size'",
          "import type Legacy = require('./legacy')",
          "export type { Shape } from './shape'",
          "export type * from './units'"
        ].join('\n'),
        'src/point.ts': 'export interface Point { x: number }\n',
        'src/size.ts': 'export type Size = number\nexport const area = 1\n',
        'src/legacy.ts': 'export type Legacy = unknown\n',
        'src/shape.ts': 'export type Shape = string\n',
        'src/units.ts': 'export type Meter = number\n'
      })
      expect(index['src/main.ts'].dependencies).toEqual([
        'src/point.ts',
        'src/size.ts',
        'src/legacy.ts',
        'src/shape.ts',
        'src/units.ts'
      ])
    })

    it('lists a module imported several ways once, as dependency and as dependent', () => {
      const index = scanFixture({
        'src/main.ts': [
          "import type { Point } from './point'",
          "import { origin } from './point'",
          "import { distance } from './point.js'"
        ].join('\n'),
        'src/point.ts': [
          'export interface Point { x: number }',
          'export const origin = 0',
          'export const distance = 1'
        ].join('\n')
      })
      expect(index['src/main.ts'].dependencies).toEqual(['src/point.ts'])
      expect(index['src/point.ts'].dependents).toEqual(['src/main.ts'])
    })

    it('counts import defer as a dependency', () => {
      const index = scanFixture({
        'src/main.ts': [
          "import defer * as reports from './reports.js'",
          'export const open = () => reports.total'
        ].join('\n'),
        'src/reports.ts': 'export const total: number = 1\n'
      })
      expect(index['src/main.ts'].dependencies).toEqual(['src/reports.ts'])
    })

    it('counts import x = require() as a dependency', () => {
      const index = scanFixture({
        'src/main.ts': "import storage = require('./storage')\nexport const save = storage.save\n",
        'src/storage.ts': 'export const save = () => {}\n'
      })
      expect(index['src/main.ts'].dependencies).toEqual(['src/storage.ts'])
    })

    it('finds no dependency in import x = Namespace.member', () => {
      const index = scanFixture({
        'src/main.ts': [
          'namespace Geometry { export const origin = 0 }',
          'import origin = Geometry.origin',
          'export const start = origin'
        ].join('\n')
      })
      expect(index['src/main.ts'].dependencies).toEqual([])
    })

    it('counts export import x = require() as an export and a dependency', () => {
      const index = scanFixture({
        'src/main.ts': "export import storage = require('./storage')\n",
        'src/storage.ts': 'export const save = () => {}\n'
      })
      expect(index['src/main.ts']).toMatchObject({
        exports: ['storage'],
        dependencies: ['src/storage.ts']
      })
    })
  })
})
