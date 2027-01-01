import { describe, expect, it } from "vitest"

import { writtenOut } from "../src/braceLists.js"

describe("writtenOut", () => {
  it.each([
    ["tests/**/*.js", ["tests/**/*.js"]],
    ["", [""]],
    ["a,b", ["a,b"]],
    ["{a,b}", ["a", "b"]],
    ["x{a,b}y", ["xay", "xby"]],
    ["{a,b}/{c,d}z", ["a/cz", "a/dz", "b/cz", "b/dz"]],
    ["a{,b}", ["a", "ab"]],
    ["{,a}{,b}", ["", "b", "a", "ab"]],
    ["{a,{b,c}d}", ["a", "bd", "cd"]],
    ["{{a,b},{c,d}}", ["a", "b", "c", "d"]],
    ["{{a,b}x,c}{d,e}", ["axd", "axe", "bxd", "bxe", "cd", "ce"]],
    ["{a,{b,{c,d},e}}", ["a", "b", "c", "d", "e"]],
    ["{x,{1..3}}y", ["xy", "1y", "2y", "3y"]],
    ["{1..2}/{a,b}", ["1/a", "1/b", "2/a", "2/b"]],
    ["{a,1..3}", ["a", "1..3"]]
  ])("gives what the lists of %s stand for, in order", (pattern, patterns) => {
    expect([...writtenOut(pattern)]).toEqual(patterns)
  })

  it.each([
    ["{3..5}", ["3", "4", "5"]],
    ["a{1..-1}b", ["a1b", "a0b", "a-1b"]],
    ["{2..9..3}", ["2", "5", "8"]],
    ["{9..2..-3}", ["9", "6", "3"]],
    ["{1..3..0}", ["1", "2", "3"]],
    ["{4..4}", ["4"]],
    ["{b..d}", ["b", "c", "d"]],
    ["{Z..X}", ["Z", "Y", "X"]],
    ["{99..101}", ["99", "100", "101"]],
    ["{08..10}", ["08", "09", "10"]],
    ["{8..010}", ["008", "009", "010"]],
    ["{-01..1}", ["-01", "000", "001"]]
  ])("counts through the range %s", (pattern, patterns) => {
    expect([...writtenOut(pattern)]).toEqual(patterns)
  })

  it.each([
    ["{a}", ["{a}"]],
    ["{}", ["{}"]],
    ["{a}/{b,c}", ["{a}/b", "{a}/c"]],
    ["{x{a,b}}", ["{xa}", "{xb}"]],
    ["{{a},b}", ["{a}", "b"]],
    ["{a..bc}", ["{a..bc}"]],
    ["{a..3}", ["{a..3}"]],
    ["{x1..3}", ["{x1..3}"]],
    ["{1..3x}", ["{1..3x}"]],
    ["{..3}", ["{..3}"]],
    ["{3..}", ["{3..}"]],
    ["{1..{2,3}}", ["{1..2}", "{1..3}"]]
  ])("keeps the braces of %s that hold no list", (pattern, patterns) => {
    expect([...writtenOut(pattern)]).toEqual(patterns)
  })

  it.each([
    ["{a,b", ["{a,b"]],
    ["{x{a,b}", ["{xa", "{xb"]],
    ["{x,{a,b}", ["{x,a", "{x,b"]],
    ["a}b,c}", ["a}b,c}"]],
    ["{a,b}c}", ["ac}", "bc}"]],
    ["{a},b}", ["{a},b}"]],
    ["{a,b}{c},d}", ["a{c},d}", "b{c},d}"]]
  ])("takes a brace of %s that has no other for text", (pattern, patterns) => {
    expect([...writtenOut(pattern)]).toEqual(patterns)
  })

  // Without this, the first would be put together from the start for each
  // pattern, and the others would not fit in memory
  it.each([
    ["many lists", "{,}".repeat(20_000)],
    ["lists in lists", "{a,".repeat(20_000) + "}".repeat(20_000)],
    ["a long range", "{1..999999999999}"],
    [
      "a range between endless numbers",
      `{${"9".repeat(400)}..${"9".repeat(400)}}`
    ]
  ])(
    "gives the first patterns of %s without working out the others",
    (_, pattern) => {
      expect(writtenOut(pattern).take(10_000).toArray()).toHaveLength(10_000)
    }
  )
})
