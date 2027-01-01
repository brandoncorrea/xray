import { rmSync } from "node:fs"
import { dirname, relative } from "node:path"

import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { realPath } from "../src/fileSystem.js"
import { createImportLocator } from "../src/locateImport.js"
import { shownPath } from "../src/shownPath.js"
import { HANG_LIMIT_MS } from "./helpers/hangLimit.js"
import { IMPORTERS, setupLayout, SPECIFIERS } from "./helpers/layouts.js"
import { NODE } from "./helpers/node.js"
import { askNode, askTypeScript, questionsIn } from "./helpers/resolvers.js"

const LAYOUTS = Array.from({ length: 8 }, (_, index) => index + 1)

// xray has its own resolver, since it lists every file an import may mean,
// whoever reads it, and those of builds that have not run. Node's and
// TypeScript's each give one. Here they check xray's, over workspaces drawn
// at random: what either finds in the project, xray must find.
describe.for(LAYOUTS)("the files an import names in workspace %i", seed => {
  let root
  let questions
  let foundByXray

  beforeAll(() => {
    root = setupLayout(seed)
    questions = questionsIn(root, IMPORTERS, SPECIFIERS)
    const locateImport = createImportLocator()
    foundByXray = questions.map(({ importer, specifier }) =>
      locateImport(specifier, dirname(importer)).files.map(realPath)
    )
  })

  afterAll(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it.runIf(NODE)(
    "include each that Node finds, which takes Node on the PATH",
    { timeout: HANG_LIMIT_MS },
    () => expectAllFound(askNode)
  )

  it("include each that TypeScript finds", () => expectAllFound(askTypeScript))

  async function expectAllFound(ask) {
    const answers = await ask(questions)
    expect(answers.flat().some(({ file }) => file)).toBe(true)
    expect(answers.flatMap(leftOut)).toEqual([])
  }

  // Says in one line each what xray has not found
  function leftOut(answer, index) {
    const { importer, specifier } = questions[index]
    const shown = file => shownPath(relative(realPath(root), file))
    return answer
      .filter(({ file }) => file && !foundByXray[index].includes(file))
      .map(
        ({ by, file }) =>
          `${shown(realPath(importer))}: ${specifier} is ` +
          `${shown(file)} to ${by}, and to xray ${foundByXray[index].map(shown)}`
      )
  }
})
