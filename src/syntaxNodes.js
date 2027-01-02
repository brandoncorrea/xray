// The nodes in a syntax tree, or in a list of them, in no order, that the test
// holds for. Found without recursion, since a long expression can nest
// thousands deep.
//
// Hot path: runs for each node of each file. With a list of children made for
// each node, by filter and map, it took three times as long.
export function nodesIn(tree, test) {
  const found = []
  const pending = [tree]
  while (pending.length) {
    const node = pending.pop()
    if (Array.isArray(node)) {
      for (const child of node) addObject(pending, child)
    } else {
      if (test(node)) found.push(node)
      for (const key of Object.keys(node)) addObject(pending, node[key])
    }
  }
  return found
}

function addObject(pending, value) {
  if (value !== null && typeof value === "object") pending.push(value)
}
