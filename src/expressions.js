import { isString } from "./isString.js"

// What can be read from an expression in a syntax tree without running it

// 'a.b.c' for that expression, and undefined for one with other parts.
// Found without recursion, since generated code can chain thousands.
export function dottedName(expression) {
  const names = []
  let part = expression
  for (
    ;
    part.type === "MemberExpression" && !part.computed;
    part = part.object
  ) {
    names.push(part.property.name)
  }
  if (part.type === "Identifier") {
    names.push(part.name)
  } else if (part.type === "MetaProperty") {
    names.push(part.property.name, part.meta.name)
  } else {
    return
  }
  return names.reverse().join(".")
}

// The text of a string, or of a template without parts to fill in
export function fixedString({ type, value, quasis }) {
  if (isString(value)) return value
  if (type === "TemplateLiteral" && quasis.length === 1) {
    return quasis[0].value.cooked
  }
}

// The end of a text that is put together, or undefined when only the running
// code knows it
export function endOf({ type, value, quasis, right }) {
  if (type === "TemplateLiteral") return quasis.at(-1).value.cooked
  if (type === "BinaryExpression") return endOf(right)
  return value
}
