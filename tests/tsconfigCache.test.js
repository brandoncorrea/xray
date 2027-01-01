import { rmSync } from "node:fs"
import { join } from "node:path"

import { parseTsconfig } from "get-tsconfig"
import { afterEach, describe, expect, it, vi } from "vitest"

import { cacheForOneConfig } from "../src/tsconfigCache.js"
import { setupFixture } from "./helpers/fixtures.js"
import { scanProject } from "./helpers/scanning.js"

const config = (extended, compilerOptions, others) =>
  JSON.stringify({ extends: extended, compilerOptions, ...others })

// Each config extends the next one twice, so there are 2 ** length ways to
// the last one, which has the alias
function chainOfTwos(length, name) {
  const files = {
    [`${length}/${name}`]: config([], { paths: { "@/*": ["../src/*"] } })
  }
  for (let index = 1; index < length; index++) {
    files[`${index}/${name}`] = config(Array(2).fill(`../${index + 1}/${name}`))
  }
  return { ...files, "tsconfig.json": config(Array(2).fill(`./1/${name}`)) }
}

const PROJECT = { "src/main.ts": "import '@/rake'\n", "src/rake.ts": "" }

describe("scan on configs that are extended in many ways", () => {
  it("parses each once", () => {
    const parse = vi.spyOn(JSON, "parse")
    try {
      const { index, warnings } = scanProject({
        ...PROJECT,
        ...chainOfTwos(12, "base.json")
      })
      expect(index["src/main.ts"].dependencies).toEqual(["src/rake.ts"])
      expect(warnings).toEqual([])
      const configs = parse.mock.calls.filter(([json]) =>
        json.includes?.("extends")
      )
      expect(configs).toHaveLength(13)
    } finally {
      parse.mockRestore()
    }
  })

  // get-tsconfig reads a package.json for its own ends too, so these are
  // parsed on each way
  it("gives up on configs called package.json, warns, and goes on", () => {
    const { index, warnings } = scanProject({
      ...PROJECT,
      ...chainOfTwos(40, "package.json")
    })
    expect(Object.keys(index)).toEqual(["src/main.ts", "src/rake.ts"])
    expect(warnings[0]).toBe(
      "xray: warning: <project>/tsconfig.json: " +
        "It extends others in too many ways. " +
        "xray reads only the options in tsconfig.json itself.\n"
    )
  })
})

describe("the cache for one config", () => {
  it("has what the one it is made from has", () => {
    const cache = cacheForOneConfig(new Map([["statSync:a", 1]]))
    expect(cache.has("statSync:a")).toBe(true)
    expect(cache.has("statSync:b")).toBe(false)
    expect(cache.get("statSync:a")).toBe(1)
  })

  it("gives the config it starts from twice, and each other one once", () => {
    const [start, base] = [
      "readFileSync:/tsconfig.json:utf8",
      "readFileSync:/base.json:utf8"
    ]
    const cache = cacheForOneConfig(
      new Map([
        [start, "start"],
        [base, "base"]
      ])
    )
    expect([start, base, base, start, start].map(cache.get)).toEqual([
      "start",
      "base",
      "{}",
      "start",
      "{}"
    ])
  })

  it("answers 10,000 times, and no more", () => {
    const cache = cacheForOneConfig(new Map([["statSync:a", 1]]))
    for (let count = 1; count <= 10_000; count++) cache.get("statSync:a")
    expect(() => cache.get("statSync:a")).toThrow("too many ways")
  })
})

describe("what a config inherits", () => {
  let root

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  function parsed(cache) {
    try {
      return parseTsconfig(join(root, "tsconfig.json"), cache)
    } catch ({ message }) {
      return message
    }
  }

  it.each(
    Object.entries({
      "by two ways to one config": {
        "tsconfig.json": config(["./a.json", "./lib/b.json"], { strict: true }),
        "a.json": config("./lib/base.json", { baseUrl: "./a", outDir: "a" }),
        "lib/b.json": config(
          "./base.json",
          { rootDir: "b" },
          { include: ["b"] }
        ),
        "lib/base.json": config(
          [],
          {
            baseUrl: "./base",
            outDir: "${configDir}/out",
            rootDir: ".",
            paths: { x: ["./x"] }
          },
          {
            include: ["./all/**/*"],
            exclude: ["gone"],
            watchOptions: { excludeFiles: ["y"] }
          }
        )
      },
      "from a package, by two paths in it": {
        "tsconfig.json": config(["shop", "shop/b", "shop/a.json"]),
        "node_modules/shop/package.json": '{ "tsconfig": "./main.json" }',
        "node_modules/shop/a.json": config("./b.json", { target: "es2022" }),
        "node_modules/shop/b.json": config([], {
          paths: { "@/*": ["${configDir}/src/*"] }
        }),
        "node_modules/shop/main.json": config("./a.json", { baseUrl: "." })
      }
    })
  )("is what get-tsconfig gives alone, %s", (_, files) => {
    root = setupFixture(files)
    const alone = parsed(new Map())
    expect(alone.compilerOptions.paths).toBeDefined()
    expect(parsed(cacheForOneConfig(new Map()))).toStrictEqual(alone)
  })

  it.each(
    Object.entries({
      "from the config itself": {
        "tsconfig.json": config(["./a.json", "./b.json"]),
        "a.json": config("./tsconfig.json"),
        "b.json": config([])
      },
      "further on": {
        "tsconfig.json": config(["./a.json", "./b.json"]),
        "a.json": config("./b.json"),
        "b.json": config("./c.json"),
        "c.json": config("./b.json")
      }
    })
  )("is an error in a circle, %s", (_, files) => {
    root = setupFixture(files)
    const alone = parsed(new Map())
    expect(alone).toMatch(/^Circularity detected/)
    expect(parsed(cacheForOneConfig(new Map()))).toBe(alone)
  })

  it("is kept for the next config that inherits it", () => {
    root = setupFixture({
      "tsconfig.json": config("./base.json"),
      "base.json": config([], { baseUrl: "." })
    })
    const shared = new Map()
    const first = parsed(cacheForOneConfig(shared))
    rmSync(join(root, "base.json"))
    expect(parsed(cacheForOneConfig(shared))).toStrictEqual(first)
  })
})
