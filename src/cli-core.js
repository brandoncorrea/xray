import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createRequire } from 'node:module'
import { Writable } from 'node:stream'
import { parseArgs } from './args.js'
import { isFile } from './fileSystem.js'
import { filterIndex } from './filter.js'
import { findScannedFile } from './findScannedFile.js'
import output from './output.js'
import { loadConfig } from './config.js'
import { scan } from './scan.js'
import { withSlashes } from './scanPaths.js'
import { shownPath } from './shownPath.js'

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

// Exits once each of stdout and stderr that anything has fetched, even
// without writing to it, has flushed what was written. Writes to a pipe
// are asynchronous, so exiting at once would cut them off, and waiting for
// the process to end by itself would wait on anything xray.config.js left
// open. Each stream is listened on from the moment anything creates it,
// xray.config.js included. run itself creates neither, because creating a
// stream makes a pipe non-blocking, and `-o /dev/stdout` would then fail
// with EAGAIN; on macOS, creating one on a terminal that has gone blocks
// for ever.
export async function run(proc) {
  const streams = listenFromCreation(proc)
  const exitCode = await main(proc.argv.slice(2))
  await Promise.all(streams.map(flushed))
  proc.exit(exitCode)
}

// Puts the listener on proc.stdout and proc.stderr the moment anything
// first fetches them, and returns the list of those fetched so far. Code
// run before xray, such as a preload, may have redefined either one. A
// plain value holds a stream already created, so it is listened on and
// listed at once. A getter that cannot be redefined cannot be wrapped, and
// fetching it could create its stream, so it is left alone, as is a
// property that is missing or holds no stream.
function listenFromCreation(proc) {
  const streams = []
  const listenOn = stream => {
    if (stream instanceof Writable) {
      ignoreFailedWrites(stream)
      streams.push(stream)
    }
  }
  for (const name of ['stdout', 'stderr']) {
    const descriptor = Object.getOwnPropertyDescriptor(proc, name)
    const { get, configurable } = descriptor ?? {}
    if (get && configurable)
      listenOnFirstFetch(proc, name, get, listenOn)
    else if (!get)
      listenOn(proc[name])
  }
  return streams
}

function listenOnFirstFetch(proc, name, getStream, listenOn) {
  let stream
  Object.defineProperty(proc, name, {
    get() {
      if (!stream) {
        stream = getStream.call(proc)
        listenOn(stream)
      }
      return stream
    }
  })
}

// An empty write calls back once every earlier write has been handled, or
// at once with an error if the stream has failed
function flushed(stream) {
  return new Promise(resolve => stream.write('', resolve))
}

// A write that fails, because the reader has stopped early as `head` does or
// the descriptor refuses writes, has lost its output. As in 0.1.0, that
// prints no stack trace and leaves the exit code as it was.
function ignoreFailedWrites(stream) {
  stream.on('error', () => {})
}

export async function main(argv, { write = defaultWrite } = {}) {
  let args
  try {
    args = parseArgs(argv)
  } catch (err) {
    output.error(err.message + '\n')
    return 1
  }
  if (args.unknown.length) {
    output.error(`Unknown flag${args.unknown.length > 1 ? 's' : ''}: ${args.unknown.join(', ')}\n`)
    return 1
  }
  const conflict = findConflictingQueries(args)
  if (conflict) {
    output.error(`Conflicting query flags: ${conflict}. Use only one of --file, --dependents-of, --dependencies-of, --tests-for.\n`)
    return 1
  }
  if (args.help)
    write(HELP + '\n')
  else if (args.version)
    write(getVersion() + '\n')
  else
    return doScan(args, write)
  return 0
}

function getVersion() {
  const require = createRequire(import.meta.url)
  const { version } = require('../package.json')
  return version
}

async function doScan(args, write) {
  const directory = resolve(args.dir || '.')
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
  if (!query)
    return writeOutput(index, args, write)
  const file = findScannedFile(args[query], directory, index)
  if (!file)
    return reportUnknownFile(args[query], directory)
  const result = filterIndex({ ...args, [query]: file }, index)
  return writeOutput(result, args, write)
}

// Returns the exit code
function reportUnknownFile(path, directory) {
  output.error(`No such file in the scan: ${path}\n`)
  output.error(isFile(resolve(directory, withSlashes(path)))
    ? 'The file is there, but the scan leaves it out: '
      + 'see --include, --exclude and xray.config.js.\n'
    : `Paths are read from ${shownPath(directory)}.\n`)
  return 1
}

// Returns the exit code
function writeOutput(data, args, write) {
  const indent = shouldPrettyPrint(args) ? 2 : undefined
  const sorted = sortResult(data, args)
  const json = JSON.stringify(sorted, null, indent) + '\n'
  return writeOrReportFailure(json, args.output, write)
}

// Returns the exit code. A write that fails, such as -o into a missing
// directory, is reported here, after the warnings already queued on stderr.
// Thrown, it would end xray before they flush, and Node's report of it,
// written straight to the descriptor, would be lost to a slow reader too.
// Only the write is caught: an error in preparing the output is a bug, and
// Node's full report of it, with its class and stack, is what fixing it
// needs.
function writeOrReportFailure(json, outputPath, write) {
  try {
    write(json, outputPath)
    return 0
  } catch (error) {
    output.error(`${error.message}\n`)
    return 1
  }
}

function defaultWrite(json, outputPath) {
  if (outputPath)
    writeFileSync(outputPath, json)
  else
    output.log(json)
}

function sortResult(result, args) {
  return Array.isArray(result) ? result.sort()
    : args.filesOnly ? Object.keys(result).sort()
    : sortKeys(result)
}

const QUERY_FLAGS = ['file', 'dependentsOf', 'dependenciesOf', 'testsFor']

function findConflictingQueries(args) {
  const active = queriesIn(args)
  if (active.length > 1)
    return active.map(normalizeFlag).join(', ')
}

function queriesIn(args) {
  return QUERY_FLAGS.filter(flag => args[flag] !== undefined)
}

function normalizeFlag(flag) {
  const normal = flag
    .replace(/([A-Z])/, '-$1')
    .toLowerCase()
  return '--' + normal
}

function sortKeys(obj) {
  const sorted = {}
  for (const key of Object.keys(obj).sort())
    sorted[key] = obj[key]
  return sorted
}

function shouldPrettyPrint(args) {
  if (args.pretty) return true
  if (args.compact) return false
  return args.output || process.stdout.isTTY
}
