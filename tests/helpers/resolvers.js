import { spawn } from "node:child_process"
import { realpathSync } from "node:fs"
import { dirname, join } from "node:path"
import { json } from "node:stream/consumers"

import ts from "typescript"

import { remembering } from "../../src/remembering.js"
import { NODE } from "./node.js"

// The conditions that choose among the targets of exports and imports
const NODE_CONDITIONS = [[], ["browser"], ["development", "custom"]]

const { Bundler, NodeNext } = ts.ModuleResolutionKind
const TYPESCRIPT_MODES = [
  { name: "bundler", kind: Bundler },
  { name: "bundler for browsers", kind: Bundler, conditions: ["browser"] },
  { name: "bundler, require", kind: Bundler, mode: ts.ModuleKind.CommonJS },
  { name: "nodenext", kind: NodeNext, mode: ts.ModuleKind.ESNext },
  { name: "nodenext, require", kind: NodeNext, mode: ts.ModuleKind.CommonJS }
]

// Prints what import and require() find for each question, as JSON
const ASK_NODE = `
  import { statSync } from 'node:fs'
  import { createRequire } from 'node:module'
  import { json } from 'node:stream/consumers'
  import { fileURLToPath, pathToFileURL } from 'node:url'
  // Most questions have no answer, and each stack takes long to make
  Error.stackTraceLimit = 0
  const questions = await json(process.stdin)
  const fileOf = find => {
    try {
      const file = find()
      return statSync(file).isFile() ? file : undefined
    } catch {}
  }
  console.log(JSON.stringify(questions.map(({ importer, specifier }) => ({
    import: fileOf(() =>
      fileURLToPath(import.meta.resolve(specifier, pathToFileURL(importer)))),
    require: fileOf(() => createRequire(importer).resolve(specifier))
  }))))
`

// Asks Node, under several conditions, for the files that each question
// { importer, specifier } finds. Gives a list of { by, file } for each.
export async function askNode(questions) {
  const answers = await Promise.all(
    NODE_CONDITIONS.map(conditions => askNodeUnder(conditions, questions))
  )
  return questions.map((_, index) => answers.flatMap(found => found[index]))
}

async function askNodeUnder(conditions, questions) {
  const child = spawn(
    NODE,
    [
      "--experimental-import-meta-resolve",
      "--no-warnings",
      ...conditions.map(it => `--conditions=${it}`),
      "--input-type=module",
      "--eval",
      ASK_NODE
    ],
    { stdio: ["pipe", "pipe", "inherit"] }
  )
  child.stdin.end(JSON.stringify(questions))
  const answers = await json(child.stdout)
  return answers.map(fileByWay =>
    Object.entries(fileByWay).map(([way, file]) => ({
      by: ["Node", way, ...conditions].join(" "),
      file: real(file)
    }))
  )
}

// The same of TypeScript, as it looks for modules under moduleResolution
// bundler and nodenext
export function askTypeScript(questions) {
  const optionsOf = createOptionsReader()
  const host = rememberingHost()
  return questions.map(({ importer, specifier }) =>
    TYPESCRIPT_MODES.flatMap(({ name, kind, conditions, mode }) => {
      const options = {
        ...optionsOf(importer),
        moduleResolution: kind,
        module:
          kind === NodeNext ? ts.ModuleKind.NodeNext : ts.ModuleKind.ESNext,
        allowJs: true,
        resolveJsonModule: true,
        customConditions: conditions
      }
      const { resolvedModule } = ts.resolveModuleName(
        specifier,
        importer,
        options,
        host,
        undefined,
        undefined,
        mode
      )
      return resolvedModule
        ? [
            {
              by: `TypeScript ${name}`,
              file: real(resolvedModule.resolvedFileName)
            }
          ]
        : []
    })
  )
}

// Asks the disk each question once
function rememberingHost() {
  const questions = ["fileExists", "directoryExists", "readFile", "realpath"]
  return Object.fromEntries(
    questions.map(name => [name, remembering(ts.sys[name])])
  )
}

function createOptionsReader() {
  const optionsByFolder = new Map()
  const host = { ...ts.sys, readDirectory: () => [] }
  return importer => {
    const folder = dirname(importer)
    if (!optionsByFolder.has(folder)) {
      const path = ts.findConfigFile(folder, ts.sys.fileExists)
      const { config } = path
        ? ts.readConfigFile(path, ts.sys.readFile)
        : { config: {} }
      optionsByFolder.set(
        folder,
        ts.parseJsonConfigFileContent(
          config,
          host,
          path ? dirname(path) : folder
        ).options
      )
    }
    return optionsByFolder.get(folder)
  }
}

export function questionsIn(root, importers, specifiers) {
  return importers.flatMap(importer =>
    specifiers.map(specifier => ({ importer: join(root, importer), specifier }))
  )
}

function real(file) {
  return file && realpathSync.native(file)
}
