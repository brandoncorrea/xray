import { classReader } from "./characterClasses.js"
import { fits } from "./sequenceMatching.js"

// Keeps a hostile pattern from being deeper than functions can call each other
const MOST_NESTED_GROUPS = 100

// Stands for the dot of a hidden name. Only a dot that a pattern begins with
// takes it. No name has a / in it.
const HIDING_DOT = "/"

const isShown = forms => !forms.includes(HIDING_DOT)
const ONE_CHARACTER = { takes: isShown }
const ANY_CHARACTERS = { takes: isShown, isMany: true }
const OPENING_DOT = {
  text: ".",
  takes: forms => forms.includes(".") || forms.includes(HIDING_DOT)
}

// What a pattern without a / in it stands for, with the forms * ? [a-z] and
// the groups @(a|b) ?(a) *(a) +(a) !(a). Gives { name } when it is the
// name itself, and otherwise { fits }, which tells whether a name fits, given
// as charactersOf(name), and gives onStep the steps of that.
export function readNamePattern(text) {
  const pattern = grouped(tokensOf([...text]))
  return pattern.every(element => element.text)
    ? { name: pattern.map(element => element.text).join("") }
    : { fits: (characters, onStep) => fits(pattern, characters, onStep) }
}

// A name as patterns read it: each character as a list of its forms. There is
// more than one where upper and lower case are the same.
export function charactersOf(name, { ignoresCase }) {
  const characters = [...name]
  if (name.startsWith(".")) characters[0] = HIDING_DOT
  return characters.map(character =>
    ignoresCase
      ? [character, character.toLowerCase(), character.toUpperCase()]
      : [character]
  )
}

// The elements of the pattern, with a { mark } for each +( and | and ) that
// may make a group of them
function tokensOf(characters) {
  const readClass = classReader(characters)
  const tokens = []
  for (let index = 0; index < characters.length;) {
    const token = readClass(index) ??
      markAt(characters, index) ?? {
        ...elementFor(characters[index]),
        length: 1
      }
    tokens.push(token.has ? elementForClass(token) : token)
    index += token.length
  }
  return tokens
}

function markAt(characters, index) {
  const [first, second] = characters.slice(index, index + 2)
  if ("!?@+*".includes(first) && second === "(") {
    return { mark: `${first}(`, length: 2 }
  }
  if ("|)".includes(first)) return { mark: first, length: 1 }
}

function elementFor(character) {
  if (character === "*") return ANY_CHARACTERS
  if (character === "?") return ONE_CHARACTER
  return exactly(character)
}

function elementForClass({ only, has, looks }) {
  return only
    ? exactly(only)
    : { takes: forms => isShown(forms) && has(forms), looks }
}

function exactly(character) {
  return { text: character, takes: forms => forms.includes(character) }
}

function grouped(tokens) {
  const open = [{ choices: [[]] }]
  for (const token of tokens) {
    if (token.mark) addMark(open, token.mark)
    else if (token.text === "." && isAtStart(open)) add(open, OPENING_DOT)
    else add(open, token)
  }
  while (open.length > 1) addUnclosed(open, open.pop())
  return open[0].choices[0]
}

// A | or ) in no group is text
function addMark(open, mark) {
  const isOpening = mark.length > 1
  const group = open.at(-1)
  if (isOpening && open.length <= MOST_NESTED_GROUPS) {
    open.push({ opening: mark, choices: [[]] })
  } else if (isOpening || !group.opening) {
    addText(open, mark)
  } else if (mark === "|") {
    group.choices.push([])
  } else {
    open.pop()
    const {
      opening: [mark],
      choices
    } = group
    add(open, { mark, choices, takes: isShown })
  }
}

// What opened a group that nothing closes is text, and so are its |
function addUnclosed(open, { opening, choices }) {
  choices.forEach((choice, index) => {
    addText(open, index ? "|" : opening)
    choice.forEach(element => add(open, element))
  })
}

function addText(open, text) {
  for (const character of text) add(open, elementFor(character))
}

function add(open, element) {
  open.at(-1).choices.at(-1).push(element)
}

function isAtStart(open) {
  return open.every(({ choices }) => !choices.at(-1).length)
}
