import { writeFileSync } from "node:fs"
import { resolve } from "node:path"

import { version } from "../package.json"
import { parseArgs } from "./args.js"
import { loadConfig } from "./config.js"
import { isFile } from "./fileSystem.js"
import { filterIndex } from "./filter.js"
import { findScannedFile } from "./findScannedFile.js"
import output from "./output.js"
import { scan } from "./scan.js"
import { withSlashes } from "./scanPaths.js"
import { shownPath } from "./shownPath.js"
import { followWrites, isStream } from "./streams.js"

const HELP = `xray - dependency analysis tool

Usage: xray [dir] [options]

Only the files in [dir] are read, so give the root of the project: files
elsewhere that import them are not listed. A <path> starts from [dir] or is
absolute, and one that was not scanned is an error. Warnings on stderr say
when a list may be short, and why.

Options:
  [dir]                     Root directory to scan (default: current directory)
  -o, --output <file>       Write JSON to file instead of stdout
  --file <path>             Show detail for a single source file
  --dependents-of <path>    List files that import the given module
  --transitive              Expand --dependents-of to full transitive closure
  --tests-for <path>        List test files for target and its transitive dependents
  --dependencies-of <path>  List modules imported by the given file
  (--file, --dependents-of, --dependencies-of, --tests-for are mutually exclusive)
  --include <dir>           Scan only this directory (repeatable)
  --exclude <dir>           Skip directory during scan (repeatable)
  --files-only              Output only file paths as a JSON array
  --compact                 Force compact (single-line) JSON output
  --pretty                  Force pretty-printed JSON output
  --help, -h                Show this help message
  --version, -v             Show version

Config: xray.config.js (extensions, exclude, include, testPatterns)`

// Exits once stdout and stderr have handed on all that was written to them.
// Writes to a pipe are asynchronous, so exiting at once would cut them off,
// and waiting for the process to end by itself would wait on anything
// xray.config.js left open. Bun tells of a warning that it raised, and of a
// promise that it let fail, once it has done all that is ready to run, so
// that goes first.
export async function run(proc) {
  const streams = [proc.stdout, proc.stderr].filter(isStream)
  const waits = streams.map(followWrites)
  const exitCode = await main(proc.argv.slice(2))
  await new Promise(resolve => setImmediate(resolve))
  await Promise.all(waits.map(wait => wait()))
  // An explicit 0 would hide an error that the config has thrown since it
  // was loaded, and the exit code that it may have set
  proc.exit(exitCode || undefined)
}

export async function main(argv, { write = defaultWrite } = {}) {
  let args
  try {
    args = parseArgs(argv)
  } catch (err) {
    output.error(`${err.message}\n`)
    return 1
  }
  if (args.unknown.length) {
    output.error(
      `Unknown flag${args.unknown.length > 1 ? "s" : ""}: ${args.unknown.join(", ")}\n`
    )
    return 1
  }
  const conflict = findConflictingQueries(args)
  if (conflict) {
    output.error(
      `Conflicting query flags: ${conflict}. Use only one of --file, --dependents-of, --dependencies-of, --tests-for.\n`
    )
    return 1
  }
  if (args.help) return writeOrReportFailure(`${HELP}\n`, write)
  if (args.version) return writeOrReportFailure(`${version}\n`, write)
  return doScan(args, write)
}

async function doScan(args, write) {
  const directory = resolve(args.dir || ".")
  const config = await loadConfig(directory)
  const [query] = queriesIn(args)
  const options = {
    exclude: args.exclude,
    include: args.include,
    filesOnly: args.filesOnly && !query
  }
  let index
  try {
    index = scan(directory, options, config)
  } catch (error) {
    output.error(`Cannot scan directory: ${shownPath(directory)}\n`)
    output.error(`${error.message}\n`)
    return 1
  }
  if (!query) return writeOutput(index, args, write)
  const file = findScannedFile(args[query], directory, index)
  if (!file) return reportUnknownFile(args[query], directory)
  const result = filterIndex({ ...args, [query]: file }, index)
  return writeOutput(result, args, write)
}

// Returns the exit code
function reportUnknownFile(path, directory) {
  output.error(`No such file in the scan: ${path}\n`)
  output.error(
    isFile(resolve(directory, withSlashes(path)))
      ? "The file is there, but the scan leaves it out: " +
          "see --include, --exclude and xray.config.js.\n"
      : `Paths are read from ${shownPath(directory)}.\n`
  )
  return 1
}

// Returns the exit code
function writeOutput(data, args, write) {
  const indent = shouldPrettyPrint(args) ? 2 : undefined
  const sorted = sortResult(data, args)
  const json = `${JSON.stringify(sorted, null, indent)}\n`
  return writeOrReportFailure(json, write, args.output)
}

// Returns the exit code. A write that fails, such as -o into a missing
// directory or to a stdout on a full disk, is reported here, after the
// warnings already queued on stderr. Thrown, it would end xray before they
// are handed on.
// Only the write is caught: an error in preparing the output is a bug, and
// Bun's full report of it, with its class and stack, is what fixing it
// needs.
async function writeOrReportFailure(text, write, outputPath) {
  try {
    await write(text, outputPath)
    return 0
  } catch (error) {
    const place = outputPath ? "" : "Cannot write to stdout: "
    output.error(`${place}${error.message}\n`)
    return 1
  }
}

async function defaultWrite(text, outputPath) {
  if (outputPath) writeFileSync(outputPath, text)
  else await output.log(text)
}

function sortResult(result, args) {
  return Array.isArray(result)
    ? result.sort()
    : args.filesOnly
      ? Object.keys(result).sort()
      : sortKeys(result)
}

const QUERY_FLAGS = ["file", "dependentsOf", "dependenciesOf", "testsFor"]

function findConflictingQueries(args) {
  const active = queriesIn(args)
  if (active.length > 1) return active.map(normalizeFlag).join(", ")
}

function queriesIn(args) {
  return QUERY_FLAGS.filter(flag => args[flag] !== undefined)
}

function normalizeFlag(flag) {
  const normal = flag.replace(/([A-Z])/, "-$1").toLowerCase()
  return `--${normal}`
}

function sortKeys(obj) {
  const sorted = {}
  for (const key of Object.keys(obj).sort()) sorted[key] = obj[key]
  return sorted
}

function shouldPrettyPrint(args) {
  if (args.pretty) return true
  if (args.compact) return false
  return args.output || process.stdout.isTTY
}
