// A pattern here is a list of elements, for items in a row: the characters of
// a name, or the names in a path. An element is one of
//   { takes }                 for one item, when takes(item) holds
//   { takes, isMany: true }   for any number of such items, or none
//   { mark, choices }         for a group such as +(a|b), with patterns as its
//                             choices, and for the mark ! with takes as well
// With looks, it says how many looks at an item one takes(item) is, if not one.

// To make room for all the places at once is quicker than to add each
const PLACES_REMEMBERED_IN_A_STEP = 20

// Whether the elements, one after the other, take all the items.
// This goes from the end to the start, and always with all the places where
// the rest of the pattern can begin. Each element meets each place once at
// the most, so there are never more questions than elements times items.
//
// Hot path: runs for each file with each test pattern, and most do not fit at
// their last character. Making all the steps first took 2.5 times as long.
//
// onStep is given the steps of the work, for whoever wants to count it: the
// looks at items, one for each element, each choice and each place that either
// is given, since places are copied, and some for remembering places.
export function fits(pattern, items, onStep = () => {}) {
  const row = {
    countPlaces: places => onStep(1 + places.length),
    countMemory: () =>
      onStep(Math.ceil(items.length / PLACES_REMEMBERED_IN_A_STEP)),
    isTaken({ takes, looks = 1 }, place) {
      onStep(looks)
      return takes(items[place])
    }
  }
  let places = [items.length]
  for (let index = pattern.length - 1; index >= 0 && places.length; index--) {
    row.countPlaces(places)
    places = stepBack(pattern[index], row)(places)
  }
  return places.includes(0)
}

// Gives a function from the places where the pattern can end to those where
// it can begin. In a group that repeats it is called again and again, each
// time with new ends only, and gives only the starts it has not given before.
function stepsBack(pattern, row) {
  const steps = pattern.map(element => stepBack(element, row)).reverse()
  return ends => {
    row.countPlaces(ends)
    return steps.reduce((places, step) => {
      row.countPlaces(places)
      return step(places)
    }, ends)
  }
}

function stepBack(element, row) {
  if (element.isMany) return overMany(element, row)
  if (!element.choices) return overOne(element, row)
  const choices = element.choices.map(choice => stepsBack(choice, row))
  if (element.mark === "!") return overOthers(choices, element, row)
  const once = "*+".includes(element.mark)
    ? overRepeated(choices, row)
    : overOneOf(choices, row)
  return "*?".includes(element.mark) ? orNothing(once, row) : once
}

function overOne(element, row) {
  return ends =>
    ends
      .filter(end => end > 0 && row.isTaken(element, end - 1))
      .map(end => end - 1)
}

function overMany(element, row) {
  const isNew = firstTimes(row)
  return ends => {
    const starts = []
    for (const end of ends) {
      for (let start = end; isNew(start); start--) {
        starts.push(start)
        if (start === 0 || !row.isTaken(element, start - 1)) break
      }
    }
    return starts
  }
}

function overOneOf(choices, row) {
  const isNew = firstTimes(row)
  return ends => choices.flatMap(choice => choice(ends)).filter(isNew)
}

function orNothing(step, row) {
  const isNew = firstTimes(row)
  return ends => [...ends, ...step(ends)].filter(isNew)
}

function overRepeated(choices, row) {
  const oneTime = overOneOf(choices, row)
  const isNew = firstTimes(row)
  return ends => {
    const starts = []
    let latest = ends.filter(isNew)
    do {
      const begun = oneTime(latest)
      starts.push(...begun)
      latest = begun.filter(isNew)
    } while (latest.length)
    return starts
  }
}

// !(a) takes anything, but not from where an a and the rest of the pattern
// would take all that is left. In a group that repeats, the rest is what
// follows its last time, and that is what the first call is for.
function overOthers(choices, element, row) {
  const oneOf = overOneOf(choices, row)
  const anything = overMany(element, row)
  let shut
  return ends => {
    shut ??= new Set(oneOf(ends))
    return anything(ends).filter(start => !shut.has(start))
  }
}

function firstTimes(row) {
  row.countMemory()
  const seen = []
  return place => !seen[place] && (seen[place] = true)
}
