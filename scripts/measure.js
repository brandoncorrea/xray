import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

import { compareCommands } from "./compareCommands.js"

const REPOSITORY = fileURLToPath(new URL("..", import.meta.url))
const CLI = join(REPOSITORY, "src", "cli.js")
const BUILD = join(REPOSITORY, "scripts", "build.js")
// A small project and a large one that every checkout has
const SAMPLES = [REPOSITORY, join(REPOSITORY, "node_modules")]
const RUNS = 7

const given = process.argv.slice(2)
const workshop = mkdtempSync(join(tmpdir(), "xray-measure-"))
try {
  const commands = {
    source: [process.execPath, "--no-env-file", CLI],
    "compiled while it runs": [
      build(join(workshop, "while-it-runs"), "--while-it-runs")
    ],
    "compiled ahead of time": [build(join(workshop, "ahead-of-time"))]
  }
  for (const folder of given.length ? given : SAMPLES) {
    report(folder, compareCommands(commands, folder, RUNS))
  }
} finally {
  // Windows may hold on to a program for a moment after it has ended
  rmSync(workshop, { recursive: true, force: true, maxRetries: 10 })
}

// In a process of its own, since it takes much memory: on Linux, a command is
// never said to take less than the process that started it
function build(...args) {
  return execFileSync(process.execPath, [BUILD, ...args], {
    encoding: "utf8"
  }).trim()
}

function report(folder, results) {
  console.log(`\n${folder}, best / median / worst of ${RUNS} runs`)
  for (const { name, seconds, cpuSeconds, megabytes, problem } of results) {
    console.log(
      `${name.padEnd(24)}${shown(seconds, 2)} s, ` +
        `${shown(cpuSeconds, 2)} s of CPU, ${shown(megabytes, 0)} MB`
    )
    if (!problem) continue
    console.error(`${name}: ${problem}`)
    process.exitCode = 1
  }
}

function shown({ best, median, worst }, digits) {
  return [best, median, worst].map(amount => amount.toFixed(digits)).join(" / ")
}
