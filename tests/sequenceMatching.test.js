import { describe, expect, it } from "vitest"

import { fits } from "../src/sequenceMatching.js"

const a = one("a")
const b = one("b")
const some = { takes: () => true, isMany: true }

function one(letter) {
  return { takes: item => item === letter }
}

function group(mark, ...choices) {
  return { mark, choices, takes: () => true }
}

describe("fits", () => {
  function testFits(name, pattern, those, others) {
    it(name, () => {
      const isFit = text => fits(pattern, [...text])
      expect(those.filter(text => !isFit(text))).toEqual([])
      expect(others.filter(isFit)).toEqual([])
    })
  }

  testFits("takes nothing without elements", [], [""], ["a"])
  testFits(
    "takes one item for each element",
    [a, b],
    ["ab"],
    ["", "a", "b", "ba", "abb", "aab"]
  )
  testFits(
    "takes any number of items for one of many",
    [a, some, b],
    ["ab", "aab", "abab"],
    ["", "a", "b", "aba"]
  )
  testFits(
    "takes only items that one of many takes",
    [{ takes: item => item === "a", isMany: true }, b],
    ["b", "aab"],
    ["", "bab"]
  )
  testFits(
    "takes one of the choices for @",
    [group("@", [a], [a, b]), b],
    ["ab", "abb"],
    ["b", "aab", "a"]
  )
  testFits(
    "takes that or nothing for ?",
    [group("?", [a, b]), b],
    ["b", "abb"],
    ["ab", "ababb", ""]
  )
  testFits(
    "takes choices one or more times for +",
    [group("+", [a], [b, b])],
    ["a", "bb", "abba", "bbbb"],
    ["", "b", "ab", "bbb"]
  )
  testFits(
    "takes them any number of times for *",
    [group("*", [a], [b, b])],
    ["", "a", "bb", "abba", "bbbb"],
    ["b", "ab", "bbb"]
  )
  testFits(
    "repeats a group whose choice can be nothing",
    [group("+", [], [a, group("?", [b])]), b],
    ["b", "ab", "aab", "abab", "abb"],
    ["", "a", "bb", "ba"]
  )
  testFits(
    "repeats groups in groups",
    [group("+", [a, group("*", [b, group("+", [a])])], [b]), b],
    ["ab", "abab", "bb", "aabaabb"],
    ["b", "a", "aba"]
  )

  describe("for !", () => {
    testFits(
      "takes all but the choices",
      [group("!", [a], [b, b])],
      ["", "b", "aa", "ab", "bbb"],
      ["a", "bb"]
    )
    testFits(
      "looks at the choices with what follows them",
      [group("!", [a]), b, some],
      ["b", "bb", "aab", "ba"],
      ["ab", "aba", "a"]
    )
    testFits(
      "takes the choices of one in another",
      [group("!", [group("!", [a])])],
      ["a"],
      ["", "b", "aa"]
    )
    testFits(
      "looks at two in a row",
      [group("!", [a]), group("!", [b])],
      ["", "b", "ab", "bb", "ba"],
      ["a", "aa"]
    )
    testFits(
      "looks no further than one time of a group that repeats",
      [group("+", [group("!", [a]), b]), a],
      ["ba", "bba", "abba", "ababa"],
      ["aba", "a", "ab"]
    )
    testFits(
      "looks at the same rest each time a group repeats",
      [group("+", [group("!", [a]), b], [{ takes: item => item === "c" }])],
      ["abc", "bc", "c"],
      ["a", "ab"]
    )
    testFits(
      "looks no further than that with one such group in another",
      [
        group(
          "+",
          [group("+", [group("!", [b]), a]), b],
          [some, group("@", [a, a])]
        )
      ],
      ["ab", "aab", "babaa"],
      ["bab", "b", "ba"]
    )
  })

  // Growth is in the work that is counted, since a clock tells more of the
  // computer than of xray. Where a group could divide the items in many ways,
  // each more of them would double it. The items are taken from the last one
  // on, so the b that none of them is stands first.
  it.each([
    ["many of any number", () => Array(20).fill([some, a]).flat()],
    ["many that are nothing or one", () => Array(20).fill(group("?", [a]))],
    ["choices that are alike", () => Array(20).fill(group("@", [a], [a]))],
    ["choices that begin alike", () => [b, group("+", [a], [a, a])]],
    ["a choice that is nothing", () => [b, group("+", [], [a])]],
    ["a group that repeats any number", () => [b, group("*", [some])]],
    [
      "groups that repeat in each other",
      () => [b, group("+", [group("*", [group("+", [a], [a, a])])])]
    ],
    [
      "many that are none of the choices",
      () => [b, a, ...Array(20).fill(group("!", [b]))]
    ],
    [
      "many of those in one that repeats",
      () => [b, group("+", [a, ...Array(20).fill(group("!", [b], [a]))])]
    ]
  ])("asks each element of %s once at most for each item", (_, patternOf) => {
    for (const count of [30, 60, 200]) {
      const { elements, counts } = counting(patternOf())
      fits(elements, Array(count).fill("a"))
      expect(Math.max(...counts())).toBeLessThanOrEqual(count)
      expect(Math.min(...counts())).toBeGreaterThan(0)
    }
  })

  describe("counts as steps", () => {
    function stepsFor(pattern, text) {
      let steps = 0
      fits(pattern, [...text], more => {
        steps += more
      })
      return steps
    }

    it("each element, each place it is given and each question", () => {
      expect(stepsFor([a, b], "ab")).toBe(3 + 3)
      expect(stepsFor([a, b], "aa")).toBe(3)
    })

    it("the room for places that any number of items and a group remember", () => {
      expect(stepsFor([some], "a".repeat(20))).toBe(1 + 2 + 20)
      expect(stepsFor([some], "a".repeat(21))).toBe(2 + 2 + 21)
      expect(stepsFor([some, b], "b".repeat(400))).toBe(3 + 20 + 2 + 399)
      const nothing = mark =>
        stepsFor([group(mark, []), a], "a".repeat(400)) - 3
      expect(["@", "?", "+", "*", "!"].map(nothing)).toEqual([
        20 + 2 + 2,
        2 * 20 + 2 + 2,
        2 * 20 + 2 + 2,
        3 * 20 + 2 + 2,
        2 * 20 + 2 + 2 + 399
      ])
    })

    it("all the places that an element is given", () => {
      expect(stepsFor([b, some], "aaa")).toBe(1 + 2 + 3 + (1 + 4 + 3))
    })

    it("each choice and the places it is given, though it has no element", () => {
      const choices = Array(100).fill([])
      expect(stepsFor([group("@", ...choices)], "a")).toBe(1 + 2 + 100 * 2)
      expect(stepsFor([group("@", ...choices), some], "aaa")).toBe(
        1 + 2 + 3 + 1 + 5 + 100 * 5
      )
    })

    // The first time the choice, b and a are given one place each, and b and a
    // ask once. The second time nothing is left for b to ask about.
    it("what is in a group, for each time that it repeats", () => {
      expect(stepsFor([group("+", [a, b])], "ab")).toBe(
        2 + 2 + (2 + 3 + 3) + (2 + 2 + 1)
      )
    })

    it("a question as often as the element looks at an item for it", () => {
      const looking = { ...a, looks: 50 }
      expect(stepsFor([looking], "a")).toBe(2 + 50)
      expect(stepsFor([{ ...looking, isMany: true }], "aaa")).toBe(
        1 + 2 + 3 * 50
      )
    })
  })

  // Copies the pattern, with a count for each element that takes items itself
  function counting(pattern) {
    const counted = []
    const copyOf = element => {
      const choices = element.choices?.map(choice => choice.map(copyOf))
      if (choices && element.mark !== "!") return { ...element, choices }
      const counter = { count: 0 }
      counted.push(counter)
      const takes = item => {
        counter.count++
        return element.takes(item)
      }
      return { ...element, choices, takes }
    }
    return {
      elements: pattern.map(copyOf),
      counts: () => counted.map(({ count }) => count)
    }
  }
})
