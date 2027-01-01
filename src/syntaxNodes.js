// The nodes in a syntax tree, in no order, that the test holds for. Found
// without recursion, since a long expression can nest thousands deep.
export function nodesIn(tree, test) {
  const found = []
  const pending = [tree]
  while (pending.length) {
    const node = pending.pop()
    if (test(node))
      found.push(node)
    for (const child of childrenOf(node))
      pending.push(child)
  }
  return found
}

// Leaves out Babel's loc, three objects to a node, which holds no nodes
function childrenOf(node) {
  return Object.keys(node)
    .filter(key => key !== 'loc')
    .map(key => node[key])
    .filter(child => child !== null && typeof child === 'object')
}
