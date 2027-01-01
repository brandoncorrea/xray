import { describe, expect, it } from "vitest"

import { charactersOf, readNamePattern } from "../src/namePatterns.js"

const NAMES = [
  "a",
  "b",
  "ab",
  "api",
  "app",
  "app-1",
  "old",
  "older",
  "web",
  "web-app",
  "web-api-2",
  ".git",
  ".web",
  "x.js",
  "*",
  "[a]",
  "a|b",
  "-",
  "+(a",
  "é",
  "🌱"
]

function readerOf(ignoresCase) {
  return pattern => {
    const { name, fits } = readNamePattern(pattern)
    return it => (fits ? fits(charactersOf(it, { ignoresCase })) : it === name)
  }
}

describe("readNamePattern", () => {
  const fitsOf = readerOf(false)

  it.each([
    ["web", ["web"]],
    ["*", NAMES.filter(name => !name.startsWith("."))],
    ["a*", ["a", "ab", "api", "app", "app-1", "a|b"]],
    ["*b", ["b", "ab", "web", "a|b"]],
    ["**b", ["b", "ab", "web", "a|b"]],
    ["*-*", ["app-1", "web-app", "web-api-2", "-"]],
    ["*-*-*", ["web-api-2"]],
    ["?", ["a", "b", "*", "-", "é", "🌱"]],
    ["a??", ["api", "app", "a|b"]],
    ["(group)", []],
    ["@(app|api)", ["api", "app"]],
    ["@(app|web)-*", ["app-1", "web-app", "web-api-2"]],
    ["?(web-)app", ["app", "web-app"]],
    ["+(a|b)", ["a", "b", "ab"]],
    ["*(a|b)", ["a", "b", "ab"]],
    ["*(a|b)-*", ["-"]],
    ["*+(b)", ["b", "ab", "web", "a|b"]],
    ["+([a-z])", ["a", "b", "ab", "api", "app", "old", "older", "web"]],
    [
      "+([a-z0-9-])",
      [
        "a",
        "b",
        "ab",
        "api",
        "app",
        "app-1",
        "old",
        "older",
        "web",
        "web-app",
        "web-api-2",
        "-"
      ]
    ],
    ["+(@(a|b)|c)", ["a", "b", "ab"]],
    ["a!(b|p*)", ["a", "a|b"]],
    ["!(old|app)-*", ["web-app", "web-api-2", "-"]],
    ["!(?|??|???|*-*)", ["older", "x.js"]],
    ["!(!(old))", ["old"]]
  ])("finds the names for %s", (pattern, names) => {
    expect(NAMES.filter(fitsOf(pattern))).toEqual(names)
  })

  it.each([
    ["[ab]", ["a", "b"]],
    ["[b-z]", ["b"]],
    ["[z-a]", []],
    ["[!a-z]", ["*", "-", "é", "🌱"]],
    ["[^a-z]", ["*", "-", "é", "🌱"]],
    ["[a-]", ["a", "-"]],
    ["[-a]", ["a", "-"]],
    ["[a-b-]", ["a", "b", "-"]],
    ["[🌱]", ["🌱"]],
    ["[[:alpha:]]", ["a", "b", "é"]],
    ["[[:punct:][:digit:]b]", ["b", "*", "-"]],
    ["[![:alpha:]]", ["*", "-", "🌱"]],
    ["[[:alpha:]-]", ["a", "b", "-", "é"]],
    ["[+-[:alpha:]]", ["a", "b", "-", "é"]]
  ])("reads the class %s", (pattern, names) => {
    expect(NAMES.filter(fitsOf(pattern))).toEqual(names)
  })

  it.each([
    ["alnum", "aZ5é", "-_ "],
    ["alpha", "aZé", "5-_"],
    ["ascii", "a~\\0", "é🌱"],
    ["blank", " \t", "a\n"],
    ["cntrl", "\0\x7f", "a "],
    ["digit", "059", "a-"],
    ["graph", "a5-é", " \t"],
    ["lower", "aé", "AÉ5"],
    ["print", "a5- é", "\0\t"],
    ["punct", "-_!", "a5 "],
    ["space", " \t\n\r\v\f", "a-"],
    ["upper", "AÉ", "aé5"],
    ["word", "aZ5_", "- "],
    ["xdigit", "09afAF", "gG-"]
  ])("knows the characters of [:%s:]", (name, those, others) => {
    const isFit = fitsOf(`x[[:${name}:]]`)
    expect([...those].filter(character => !isFit(`x${character}`))).toEqual([])
    expect([...others].filter(character => isFit(`x${character}`))).toEqual([])
  })

  it.each([
    ["[:alpha:]", "l"],
    ["[[:letters:]]", "l]"],
    ["[[:constructor:]]", "c]"],
    ["[[:alpha:]", "[l"]
  ])("takes what is no named class in %s for characters", (pattern, name) => {
    expect(fitsOf(pattern)(name)).toBe(true)
  })

  // Node's glob makes an invalid regular expression of this one
  it("reads a - after a class with a name", () => {
    const names = ["a-1", "web-1", "1-a", "-"]
    expect(names.filter(fitsOf("[[:alpha:]]-*"))).toEqual(["a-1"])
    expect(names.filter(fitsOf("+([[:alpha:]])-*"))).toEqual(["a-1", "web-1"])
  })

  it.each([
    ["web", "web"],
    ["[*]", "*"],
    ["[a]p[p]", "app"],
    ["[[]id[]]", "[id]"],
    [".git", ".git"],
    ["[.]git", ".git"],
    ["(a|b)", "(a|b)"],
    ["a(b)", "a(b)"],
    ["a+b", "a+b"],
    ["!a", "!a"],
    ["{a}", "{a}"],
    ["+(a", "+(a"],
    ["@(a|b", "@(a|b"],
    ["a)", "a)"],
    ["[a", "[a"],
    ["[]", "[]"],
    ["[!]", "[!]"]
  ])("gives the only name that %s stands for", (pattern, name) => {
    expect(readNamePattern(pattern)).toEqual({ name })
  })

  it.each([
    ["[abc]", 3],
    ["[!a-z0-9[:punct:]_]", 4],
    ["[a]*", 1]
  ])("counts a look for each part of the class in %s", (pattern, looks) => {
    const { fits } = readNamePattern(pattern)
    const counted = []
    fits(charactersOf("-", {}), steps => counted.push(steps))
    expect(counted).toContain(looks)
    expect(Math.max(...counted)).toBe(Math.max(looks, 3))
  })

  describe("for hidden names", () => {
    const HIDDEN = [".a", ".ab", ".b"]
    it.each([
      ["*", []],
      ["?a", []],
      ["[.]*", HIDDEN],
      ["[!b]*", []],
      ["*.a", []],
      ["!(b)", []],
      ["*(b)*", []],
      ["?(b).a", []],
      ["?(b)@(.a)", []],
      ["+(*)", []],
      ["@(*|.a)", [".a"]],
      ["@(*.a)", []],
      [".*", HIDDEN],
      [".?", [".a", ".b"]],
      [".!(b)", [".a", ".ab"]],
      ["@(.a|.b)", [".a", ".b"]],
      ["+(.a|b)", [".a", ".ab"]]
    ])("needs a . at the start, as %s", (pattern, names) => {
      expect(HIDDEN.filter(fitsOf(pattern))).toEqual(names)
    })

    it("takes any other . for one of the characters", () => {
      expect(["a.b", "ab", "a."].filter(fitsOf("a?*"))).toEqual([
        "a.b",
        "ab",
        "a."
      ])
      expect([".a.a", ".aa"].filter(fitsOf("+(.a)"))).toEqual([".a.a"])
    })
  })

  describe("with a part of a group or class", () => {
    it.each([
      ["+(a*", ["+(a", "+(ab"], ["a", "aa"]],
      ["*(a|?", ["x(a|b", "(a|b"], ["a", "b"]],
      ["?(a", ["x(a"], ["a", "?(", "(a"]],
      ["+(a@(b|c)", ["+(ab", "+(ac"], ["ab", "+(a@(b"]],
      ["@(a|b)|c)*", ["a|c)", "b|c)d"], ["a", "c"]],
      ["[a*", ["[a", "[ab"], ["a"]],
      ["[*a[:alpha:]b", ["[xaab", "[a:b"], ["xaab", "[xab"]]
    ])("takes that of %s for text", (pattern, those, others) => {
      expect([...those, ...others].filter(fitsOf(pattern))).toEqual(those)
    })

    it("reads 100 groups in each other, and all beyond for text", () => {
      const inGroups = count => `${"@(".repeat(count)}a?${")".repeat(count)}`
      expect(fitsOf(inGroups(100))("ab")).toBe(true)
      expect(fitsOf(inGroups(101))("ab")).toBe(false)
      expect(fitsOf(inGroups(101))("@(ab)")).toBe(true)
    })
  })

  describe("where upper and lower case are the same", () => {
    it.each([
      ["A*", ["api", "API"], ["b"]],
      ["a*", ["api", "API"], ["b"]],
      ["[a-c]?", ["ax", "AX"], ["dx"]],
      ["[A-C]?", ["ax", "AX"], ["dx"]],
      ["[!a]*", ["b", "B"], ["a", "A"]],
      ["[[:upper:]]*", ["a", "A"], ["1"]],
      ["!(Old)", ["new"], ["old", "OLD"]]
    ])("finds both by %s", (pattern, those, others) => {
      expect([...those, ...others].filter(readerOf(true)(pattern))).toEqual(
        those
      )
    })

    it("and only there", () => {
      expect(["api", "API"].filter(fitsOf("A*"))).toEqual(["API"])
    })
  })
})
