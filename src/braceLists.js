const RANGE = /^(?:(-?\d+)\.\.(-?\d+)|([a-z])\.\.([a-z]))(?:\.\.-?(\d+))?$/i

// The patterns that one with lists in braces stands for, one by one, in the
// order a shell has them: {a,b}/{c,{d,e}} stands for 6, and {1..9} for 9.
// There can be more than fit in memory, so stop when there are too many. What
// several of them begin with is put together once, so the work grows with the
// pattern and with what is taken, and with nothing else.
export function* writtenOut(pattern) {
  const begun = [{ start: "", entries: [linked(pattern)].values() }]
  while (begun.length) {
    const { start, entries } = begun.at(-1)
    const { value: rest, done } = entries.next()
    if (done) {
      begun.pop()
    } else if (rest.entries) {
      begun.push({ start: start + rest.text, entries: rest.entries() })
    } else {
      yield start + rest.text
    }
  }
}

// The text up to the first list in the pattern, and what gives the entries of
// that list. Each entry has all that follows it, in the same form.
function linked(pattern) {
  const pieces = pattern.split(/([{},])/)
  const lists = listsIn(pieces)
  const open = []
  return pieces.reduceRight(
    (rest, piece, index) => {
      const list = lists.get(index)
      if (!list) return { ...rest, text: piece + rest.text }
      if (piece === "}") open.push({ after: rest, entries: [] })
      const { after, entries } = open.at(-1)
      if (piece === "}") return after
      entries.push(rest)
      if (piece === ",") return after
      open.pop()
      const inOrder = entries.reverse()
      return {
        text: "",
        entries: () =>
          list.range ? inRange(list.range, after) : inOrder.values()
      }
    },
    { text: "" }
  )
}

// By the place of each { and , and } that belongs to a list. Braces go
// together as brackets in a formula do. Two are a list when there is a comma
// between them that is in no others, or only a range. All others are text.
function listsIn(pieces) {
  const lists = new Map()
  const open = []
  pieces.forEach((piece, index) => {
    if (piece === "{") open.push([index])
    if (piece === ",") open.at(-1)?.push(index)
    if (piece !== "}" || !open.length) return
    const marks = [...open.pop(), index]
    const range = marks[0] + 2 === index && pieces[index - 1].match(RANGE)
    if (range || marks.length > 2) {
      marks.forEach(mark => lists.set(mark, { range }))
    }
  })
  return lists
}

function* inRange([, low, high, first, last, by], rest) {
  const from = first ? first.charCodeAt() : Number(low)
  const to = last ? last.charCodeAt() : Number(high)
  const step = (Number(by) || 1) * (from > to ? -1 : 1)
  for (let value = from; step > 0 ? value <= to : value >= to; value += step) {
    const entry = first ? String.fromCharCode(value) : padded(value, low, high)
    yield { ...rest, text: entry + rest.text }
  }
}

// {01..10} has a 0 before each number that is shorter than the others
function padded(value, low, high) {
  const isPadded = [low, high].some(number => /^-?0\d/.test(number))
  const width = isPadded ? Math.max(low.length, high.length) : 0
  const sign = value < 0 ? "-" : ""
  return sign + String(Math.abs(value)).padStart(width - sign.length, "0")
}
