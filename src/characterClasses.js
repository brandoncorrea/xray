const NAMED = {
  alnum: /[\p{L}\p{Nl}\p{Nd}]/u,
  alpha: /[\p{L}\p{Nl}]/u,
  ascii: /[\0-\x7f]/,
  blank: /[\p{Zs}\t]/u,
  cntrl: /\p{Cc}/u,
  digit: /\p{Nd}/u,
  graph: /[^\p{Z}\p{C}]/u,
  lower: /\p{Ll}/u,
  print: /\P{C}/u,
  punct: /\p{P}/u,
  space: /[\p{Z}\t\r\n\v\f]/u,
  upper: /\p{Lu}/u,
  word: /[\p{L}\p{Nl}\p{Nd}\p{Pc}]/u,
  xdigit: /[A-Fa-f0-9]/
}
const NAME = RegExp(`^\\[:(${Object.keys(NAMED).join("|")}):\\]`)
const LONGEST_NAME = "[:xdigit:]".length

// Gives a function that reads the class of characters at a place in a
// pattern, such as [abc], [a-z], [!a-z] or [[:alpha:]_]. A ] at the start of
// a class is in it. Without a class there it gives undefined, as for a [ that
// no ] closes. Otherwise it gives
//   length   how many characters of the pattern it is
//   only     the character, when the class is one alone: [*] is a * as text
//   has      whether a character is in it, given as a list of its forms, such
//            as ['a', 'A'] where upper and lower case are the same
//   looks    how many parts has(forms) looks at
export function classReader(characters) {
  const closings = closingsFrom(characters)

  return function readClass(start) {
    if (characters[start] !== "[") return undefined
    const isNegated = ["!", "^"].includes(characters[start + 1])
    const first = start + (isNegated ? 2 : 1)
    const end = closings[first + lengthAt(characters, first)]
    if (end === undefined) return undefined
    const members = membersOf(characters.slice(first, end))
    return {
      length: end + 1 - start,
      only: isNegated || members.length > 1 ? undefined : members[0].only,
      has: forms => isNegated !== members.some(({ has }) => forms.some(has)),
      looks: members.length
    }
  }
}

// For each place, that of the next ] which is not the end of a [:name:]
function closingsFrom(characters) {
  const closings = []
  for (let index = characters.length - 1; index >= 0; index--) {
    closings[index] =
      characters[index] === "]"
        ? index
        : closings[index + lengthAt(characters, index)]
  }
  return closings
}

function membersOf(characters) {
  const members = []
  for (let index = 0; index < characters.length;) {
    const member = memberAt(characters, index)
    members.push(member)
    index += member.length
  }
  return members
}

function memberAt(characters, index) {
  const name = nameAt(characters, index)
  if (name) {
    return {
      length: lengthAt(characters, index),
      has: it => NAMED[name].test(it)
    }
  }
  const [from, dash, to] = characters.slice(index, index + 3)
  if (dash === "-" && to && !nameAt(characters, index + 2)) {
    return { length: 3, has: it => isBetween(from, it, to) }
  }
  return { length: 1, only: from, has: it => it === from }
}

function isBetween(from, character, to) {
  const place = character.codePointAt()
  return from.codePointAt() <= place && place <= to.codePointAt()
}

// Of the [:name:] there, or of the one character
function lengthAt(characters, index) {
  const name = nameAt(characters, index)
  return name ? `[:${name}:]`.length : 1
}

function nameAt(characters, index) {
  return characters[index] === "["
    ? characters
        .slice(index, index + LONGEST_NAME)
        .join("")
        .match(NAME)?.[1]
    : undefined
}
