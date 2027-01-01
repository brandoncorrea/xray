// Far more than any config needs that people write
const MOST_LOOKUPS = 10_000

// get-tsconfig follows `extends` anew on each way to a config, and two ways
// at each step double the time. It asks its cache before it reads, so this
// one gives the text of a config on the first way only, and then an empty
// one. Nothing is lost by that: what a config has goes before what is
// followed later, so a second time it could add nothing.
export function cacheForOneConfig(shared) {
  const extended = new Set()
  let lookups = 0

  return {
    get(key) {
      lookups++
      if (lookups > MOST_LOOKUPS) {
        throw new Error("It extends others in too many ways.")
      }
      const isGivenAgain = extended.has(key)
      // The first is the config it starts from. Given again, that one leads
      // get-tsconfig round the circle, which is an error.
      if (lookups > 1 && isConfigText(key)) extended.add(key)
      return isGivenAgain ? "{}" : shared.get(key)
    },
    has: key => shared.has(key),
    set: (key, found) => shared.set(key, found)
  }
}

// A package.json is read for each path in the package that a config extends
function isConfigText(key) {
  return key.startsWith("readFileSync:") && !/[\\/]package\.json:/.test(key)
}
