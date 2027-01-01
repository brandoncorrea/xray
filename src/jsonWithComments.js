import { parseExpressionAt } from "acorn"

const VALUE_BY_NODE_TYPE = {
  ObjectExpression: ({ properties }) =>
    Object.fromEntries(
      properties.map(({ key, value }) => [key.value, valueOf(value)])
    ),
  ArrayExpression: ({ elements }) => elements.map(valueOf),
  Literal: ({ value }) => value
}

// Reads JSON as TypeScript allows it, with comments and trailing commas.
// That much is JavaScript as well.
export function parseJsonWithComments(json) {
  return valueOf(parseExpressionAt(json, 0, { ecmaVersion: "latest" }))
}

function valueOf(node) {
  return VALUE_BY_NODE_TYPE[node.type](node)
}
