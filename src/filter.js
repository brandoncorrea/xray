// What the index has for a query. The args hold one, with the path of the file
// it asks about as the index has it.
export function filterIndex(args, index) {
  if (args.testsFor)
    return filterTestsFor(args.testsFor, index)
  if (args.file)
    return filterFile(args.file, index)
  if (args.dependentsOf)
    return args.transitive
      ? filterDependentsTransitive(args.dependentsOf, index)
      : filterDependents(args.dependentsOf, index)
  return filterDependencies(args.dependenciesOf, index)
}

function filterFile(file, index) {
  const entry = index[file]
  return entry ? { [file]: entry } : {}
}

function filterDependents(target, index) {
  const filtered = {}
  const entry = index[target]
  if (!entry) return filtered
  for (const dep of entry.dependents || [])
    if (index[dep])
      filtered[dep] = index[dep]
  return filtered
}

function filterDependentsTransitive(target, index) {
  const result = {}
  const queue = [target]
  const visited = new Set([target])
  for (let i = 0; i < queue.length; i++) {
    const entry = index[queue[i]]
    if (!entry) continue
    for (const dep of entry.dependents || []) {
      if (!visited.has(dep)) {
        visited.add(dep)
        result[dep] = index[dep]
        queue.push(dep)
      }
    }
  }
  return result
}

function filterTestsFor(target, index) {
  if (!index[target]) return []
  const dependents = filterDependentsTransitive(target, index)
  const files = [target, ...Object.keys(dependents)]
  const tests = new Set()
  for (const file of files)
    for (const test of index[file].tests || [])
      tests.add(test)
  return [...tests]
}

function filterDependencies(dependenciesOf, index) {
  const entry = index[dependenciesOf]
  return entry ? { [dependenciesOf]: entry } : {}
}
