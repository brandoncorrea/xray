import { writtenOut } from "./braceLists.js"

// Of all the patterns together that a workspace's lists in braces stand for,
// such as 2500 patterns of 20 characters. Until they are written out, nobody
// knows how many there are.
const MOST_CHARACTERS = 50_000

// Finding out that a pattern is too long takes some time as well. After this
// many, only those without lists are looked for.
const MOST_TOO_LONG = 10

// Of one pattern as it is in the file. Reading its lists takes memory before
// the first pattern is written out, and the steps that a workspace may take
// have no room for a longer one, with lists or without.
const LONGEST_PATTERN = 500_000

// The patterns of a workspace, each with those that its lists stand for, and
// whether they are too long to be written out. The project's own files name
// them, whoever wrote those, and one line there can stand for more than fit in
// memory.
export function writtenPatterns(patterns) {
  let left = MOST_CHARACTERS
  let tooLong = 0
  return patterns.map(pattern => {
    const isTakenAway = pattern.startsWith("!")
    const limit = tooLong < MOST_TOO_LONG ? left : 0
    const { written, length } = writtenWithin(
      limit,
      pattern.slice(isTakenAway ? 1 : 0)
    )
    const isTooLong = length > limit
    if (isTooLong) tooLong++
    else left -= length
    return { pattern, isTakenAway, isTooLong, written }
  })
}

// No patterns when they are longer than that. One without lists, as the file
// itself has it, counts for nothing.
function writtenWithin(limit, pattern) {
  if (pattern.length > LONGEST_PATTERN) return { written: [], length: Infinity }
  const written = []
  let length = 0
  for (const one of writtenOut(pattern)) {
    written.push(one)
    length += one.length + 1
    if (written.length > 1 && length > limit) return { written: [], length }
  }
  return { written, length: written.length > 1 ? length : 0 }
}
