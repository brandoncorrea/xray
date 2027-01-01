// The same function, which works out each answer once
export function remembering(read) {
  const found = new Map()
  return key => {
    if (!found.has(key))
      found.set(key, read(key))
    return found.get(key)
  }
}
