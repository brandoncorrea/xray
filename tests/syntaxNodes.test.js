import { Parser } from "acorn"
import { describe, expect, it } from "vitest"

import { nodesIn } from "../src/syntaxNodes.js"

const isNamed = name => node => node.name === name

describe("nodesIn", () => {
  it.each([
    ["the tree itself", "fern", tree => tree.body[0].expression],
    ["a list with gaps", "[, , fern]", tree => tree],
    ["a list in a list", "garden`${fern}`", tree => [[tree], null]],
    ["what follows a pattern and a null", "[/moss/, null, fern]", tree => tree]
  ])("finds a node in %s", (_, source, treeOf) => {
    const tree = Parser.parse(source, { ecmaVersion: "latest" })
    expect(nodesIn(treeOf(tree), isNamed("fern"))).toEqual([
      expect.objectContaining({ type: "Identifier", name: "fern" })
    ])
  })

  it("finds each of those the test holds for", () => {
    const tree = Parser.parse("fern(moss, [fern], { a: fern })", {
      ecmaVersion: "latest"
    })
    const starts = nodesIn(tree, isNamed("fern")).map(({ start }) => start)
    expect(starts.toSorted((a, b) => a - b)).toEqual([0, 12, 24])
  })

  it("asks only about nodes, and never about a list or a null", () => {
    const tree = Parser.parse("[, null, 1]", { ecmaVersion: "latest" })
    const asked = []
    nodesIn(tree, node => asked.push(node.type))
    expect(asked.toSorted()).toEqual([
      "ArrayExpression",
      "ExpressionStatement",
      "Literal",
      "Literal",
      "Program"
    ])
  })
})
