import output from "./output.js"

const PLACES_NAMED = 20
export const LISTS_MAY_BE_SHORT =
  "so dependencies, dependents and tests may be short"

const WARNING_BY_KIND = {
  computed: `imports with a computed path cannot be followed, ${LISTS_MAY_BE_SHORT}`,
  missing: `some imports name no file that xray can find, ${LISTS_MAY_BE_SHORT}`,
  built:
    "some imports name a built file whose source " +
    `xray cannot find, ${LISTS_MAY_BE_SHORT}`,
  unknown:
    "some imports name no package or alias that xray can find " +
    `in a package.json or a tsconfig.json, ${LISTS_MAY_BE_SHORT}`,
  outside:
    "some imports name files outside the folder scanned, " +
    "which dependencies leaves out"
}

// Says on stderr which imports may leave the lists short, a line for each
// kind of reason
export function warnOfShortfalls(shortfalls) {
  const ordered = [
    ...shortfalls.filter(({ file }) => !isHidden(file)),
    ...shortfalls.filter(({ file }) => isHidden(file))
  ]
  for (const [kind, warning] of Object.entries(WARNING_BY_KIND)) {
    const places = ordered
      .filter(shortfall => shortfall.kind === kind)
      .map(({ place }) => place)
    if (places.length) {
      output.error(`xray: warning: ${warning}: ${listPlaces(places)}\n`)
    }
  }
}

// Says on stderr how many files of each kind were passed over that may
// import those listed
export function warnOfUnreadFiles(countByKind) {
  const kinds = Object.keys(countByKind)
    .sort()
    .sort((a, b) => countByKind[b] - countByKind[a])
  if (kinds.length) {
    output.error(
      "xray: warning: files of some kinds, which may import others, " +
        "are not read, so dependents and tests may be short: " +
        `${kinds.map(kind => `${kind} (${countByKind[kind]})`).join(", ")}\n`
    )
  }
}

// Hidden folders tend to hold copies, such as other checkouts, whose places
// should not crowd out those of the project itself
function isHidden(file) {
  return /(?:^|\/)\./.test(file)
}

export function listPlaces(places) {
  const named = places.slice(0, PLACES_NAMED).join(", ")
  const others = places.length - PLACES_NAMED
  return others > 0 ? `${named} and ${others} more` : named
}
