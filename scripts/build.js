import { fileURLToPath } from "node:url"

import { buildCommand } from "./buildCommand.js"

const OUTFILE = fileURLToPath(new URL("../dist/xray", import.meta.url))

console.log(await buildCommand(OUTFILE))
