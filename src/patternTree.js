import { alikeName } from './folders.js'
import { readNamePattern } from './namePatterns.js'

// To read a pattern takes memory above all: some 900 bytes for each place, as
// in a/a/a, and up to 400 for each character in one long part. So the most
// that the limit of a workspace has room for takes 600 MB.
const STEPS_TO_READ_A_CHARACTER = 20

// A place in a pattern stands before one of its parts, or at its end. Patterns
// that begin with the same parts share their places there: {1..9} after **/
// makes nine of one, and what is written twice is there once. A place has
//   isEnd      whether a pattern ends here, so that a folder here is found
//   isDeep     whether it is after **, so that all below a folder are here too
//   met        the real paths of the folders that have been here
// and the places that the next part leads to:
//   above      after ..
//   deeper     after **
//   named      after a name: lists of { name, place }, by alikeName(name)
//   fitting    after a pattern for names: a list of { fits, place }
// Gives the first place, with none before it.
export function placesIn(patterns, onStep) {
  const first = createPlace()
  for (const pattern of patterns) {
    onStep(pattern.length * STEPS_TO_READ_A_CHARACTER)
    partsOf(pattern).reduce(placeAfter, first).isEnd = true
  }
  return first
}

function createPlace(isDeep = false) {
  return {
    isEnd: false,
    isDeep,
    met: new Set(),
    named: new Map(),
    fitting: [],
    after: new Map()
  }
}

function placeAfter(place, part) {
  if (!place.after.has(part))
    place.after.set(part, addPlace(place, part))
  return place.after.get(part)
}

function addPlace(place, part) {
  const next = createPlace(part === '**')
  if (part === '**') place.deeper = next
  else if (part === '..') place.above = next
  else addNamePlace(place, part, next)
  return next
}

function addNamePlace({ named, fitting }, part, place) {
  const { name, fits } = readNamePattern(part)
  if (fits) {
    fitting.push({ fits, place })
    return
  }
  const alike = named.getOrInsertComputed(alikeName(name), () => [])
  alike.push({ name, place })
}

// A name and the .. after it cancel each other, whether or not there is such
// a folder. After ** a .. counts, since ** can be no folder at all.
function partsOf(pattern) {
  const parts = []
  for (const part of pattern.split('/')) {
    const isNamedBefore = ![undefined, '**', '..'].includes(parts.at(-1))
    if (part === '..' && isNamedBefore) parts.pop()
    else if (part !== '' && part !== '.') parts.push(part)
  }
  return parts
}
