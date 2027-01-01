import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { scanProject } from "./helpers/scanning.js"

const unread = list =>
  "xray: warning: files of some kinds, which may import others, " +
  `are not read, so dependents and tests may be short: ${list}\n`

const PAGE = `---
import Card from './Card.astro'
import type { Price } from './price'
export const prerender = true
const { price } = Astro.props as { price: Price }
if (!price) return Astro.redirect('/')
---
<!-- <script>import './nothing'</script> -->
<p>“{(await import('./format')).format(price)}”</p>
{price && <script>
  import { start } from './start'
  const spin: boolean = true
  start(spin)
</script>}
<script data-old="./old.ts" src="./bundled.ts"></script>
<script src="https://example.com/x.js"></script>
<script src="/public.js"></script>
<script is:inline src={price}></script>
<script type="application/ld+json">{ "a": 1 }</script>
<img src="./picture.ts" />
<script src></script>
<script {...attributes}></script>
<script></script>
`

describe("scan on .astro files", () => {
  const files = {
    "src/Page.astro": PAGE,
    "src/Card.astro": "<slot />\n",
    "src/price.ts": "export type Price = number\n",
    "src/format.ts": "",
    "src/start.ts": "",
    "src/bundled.ts": "",
    "tests/Card.test.ts": "import Card from '../src/Card.astro'\n"
  }

  it("lists what the code between the --- lines, the markup and the scripts import", () => {
    const { index, warnings } = scanProject(files)
    expect(index["src/Page.astro"].dependencies).toEqual([
      "src/Card.astro",
      "src/price.ts",
      "src/format.ts",
      "src/start.ts",
      "src/bundled.ts"
    ])
    expect(index["src/start.ts"].dependents).toEqual(["src/Page.astro"])
    expect(warnings).toEqual([])
  })

  it("lists the exports, the component itself last", () => {
    const { index } = scanProject(files)
    expect(index["src/Page.astro"].exports).toEqual(["prerender", "default"])
    expect(index["src/Card.astro"].exports).toEqual(["default"])
  })

  it("counts lines, and finds tests", () => {
    const { index } = scanProject(files)
    expect(index["src/Card.astro"].lines).toBe(1)
    expect(index["src/Card.astro"].tests).toEqual(["tests/Card.test.ts"])
  })

  it("names the line of an import with a computed path", () => {
    const { warnings } = scanProject({
      "a.astro": '---\nconst name = "é"\n---\n<p>“”</p>\n{await import(name)}\n'
    })
    expect(warnings).toEqual([expect.stringMatching(/: a\.astro:5\n$/)])
  })

  it("warns about a file it cannot read, and goes on", () => {
    const { index, warnings } = scanProject({
      "src/broken.astro": "---\nconst = 1\n---\n",
      "src/Card.astro": "---\nimport './a'\n---\n",
      "src/a.ts": ""
    })
    expect(index["src/a.ts"].dependents).toEqual(["src/Card.astro"])
    expect(warnings).toEqual([
      "xray: warning: failed to parse <project>/src/broken.astro: Unexpected token (2:6)\n"
    ])
  })
})

describe("scan where there is no compiler for .astro files", () => {
  beforeEach(async () => {
    vi.resetModules()
    await import("./setup.js")
    vi.doMock("node:module", async importOriginal => ({
      ...(await importOriginal()),
      createRequire: () => name => {
        throw new Error(`Cannot find ${name}\nRequire stack: …`)
      }
    }))
  })

  afterEach(() => {
    vi.doUnmock("node:module")
    vi.resetModules()
  })

  it("says so once, counts the files, and reads the others", async () => {
    const { scanProject } = await import("./helpers/scanning.js")
    const { index, warnings } = scanProject({
      "a.astro": "---\nimport './c'\n---\n",
      "b.astro": "---\nimport './c'\n---\n",
      "c.ts": "",
      "d.ts": "import './c'\n",
      "e.vue": ""
    })
    expect(index["c.ts"].dependents).toEqual(["d.ts"])
    expect(index["a.astro"]).toMatchObject({
      exports: [],
      dependencies: [],
      lines: 0
    })
    expect(warnings).toEqual([
      "xray: warning: Astro's compiler cannot be loaded, so .astro files are not " +
        "read: Cannot find @astrojs/compiler-rs\n",
      unread(".astro (2), .vue (1)")
    ])
  })

  it("counts them with those that the extensions of the config leave out", async () => {
    const { scanProject } = await import("./helpers/scanning.js")
    const { warnings } = scanProject(
      { "a.page.astro": "", "b.astro": "" },
      { config: { extensions: [".page.astro"] } }
    )
    expect(warnings.at(-1)).toBe(unread(".astro (2)"))
  })
})

describe("scan beside files of kinds it does not read", () => {
  it("says how many of each kind it passed over", () => {
    const { warnings } = scanProject({
      "src/a.ts": "",
      "src/One.vue": "",
      "src/deep/Two.vue": "",
      "src/Three.svelte": "",
      "www/four.mdx": "",
      "README.md": "",
      "data.json": ""
    })
    expect(warnings).toEqual([unread(".vue (2), .mdx (1), .svelte (1)")])
  })

  it("says which scripts the extensions of the config leave out", () => {
    const { warnings } = scanProject(
      { "a.ts": "", "b.js": "", "c.mjs": "", "d.astro": "" },
      { config: { extensions: [".ts", ".js"] } }
    )
    expect(warnings).toEqual([unread(".astro (1), .mjs (1)")])
  })

  it("says nothing of files that are excluded, or outside include", () => {
    const { warnings } = scanProject(
      { "src/a.ts": "", "old/One.vue": "", "node_modules/b/Two.vue": "" },
      { options: { exclude: ["old"] } }
    )
    expect(warnings).toEqual([])
  })
})
