import { fileURLToPath } from "node:url"
import { parseArgs } from "node:util"

import { AHEAD_OF_TIME, buildCommand, WHILE_IT_RUNS } from "./buildCommand.js"

const OUTFILE = fileURLToPath(new URL("../dist/xray", import.meta.url))

const { values, positionals } = parseArgs({
  options: { "while-it-runs": { type: "boolean" } },
  allowPositionals: true
})
const [outfile = OUTFILE] = positionals
const way = values["while-it-runs"] ? WHILE_IT_RUNS : AHEAD_OF_TIME

console.log(await buildCommand(outfile, way))
