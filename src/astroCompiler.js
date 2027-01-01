import { createRequire } from "node:module"

import output from "./output.js"
import { remembering } from "./remembering.js"

const require = createRequire(import.meta.url)

// There is no compiler for this kind of computer, or it is not installed
export class MissingCompilerError extends Error {}

const load = remembering(name => {
  try {
    return require(name)
  } catch ({ message }) {
    const [reason] = message.split("\n")
    output.error(
      "xray: warning: Astro's compiler cannot be loaded, so .astro " +
        `files are not read: ${reason}\n`
    )
  }
})

// Astro's compiler is a program built for each kind of computer. It is
// loaded for the first .astro file, so that all else works where there is
// none, which is said once.
export function loadAstroCompiler() {
  const compiler = load("@astrojs/compiler-rs")
  if (!compiler) throw new MissingCompilerError()
  return compiler
}
