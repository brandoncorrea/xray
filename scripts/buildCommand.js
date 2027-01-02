import { fileURLToPath } from "node:url"

const ENTRY = fileURLToPath(new URL("../src/cli.js", import.meta.url))
const MAKES_REQUIRE = "const require = createRequire(import.meta.url)"

// Astro's compiler looks for its program with a require that it makes
// itself, which the bundler does not follow. With the bundler's own, the
// program that is installed here goes into the command.
const astroProgram = {
  name: "astro-program",
  setup(build) {
    build.onLoad(
      { filter: /[\\/]compiler-binding[\\/]index\.js$/ },
      async ({ path }) => {
        const loader = await Bun.file(path).text()
        if (!loader.includes(MAKES_REQUIRE)) {
          throw new Error(`${path} no longer has: ${MAKES_REQUIRE}`)
        }
        return { contents: loader.replace(MAKES_REQUIRE, ""), loader: "js" }
      }
    )
  }
}

export const AHEAD_OF_TIME = {
  compile: {
    aot: true,
    // For xray.config.js, and what it imports
    aotAllowCodeFromDisk: true,
    // Bun advises more checks than it makes by itself for programs that
    // handle untrusted input, as xray does. This one holds every index
    // against the length where it is used. The other, proof-checks, checks
    // types again at every read. With it, scans of two projects took 1.5 and
    // 2.8 times the processor time, on Linux with Bun 1.5.0.
    aotHarden: "bounds-checks"
  }
}

// The other way that Bun has, for scripts/measure.js to tell whether the
// first is still the better one
export const WHILE_IT_RUNS = { format: "esm", bytecode: true }

// Builds the xray command with all that it needs in one file, for the kind
// of computer this runs on. Gives its path, which on Windows ends in .exe.
export async function buildCommand(
  outfile,
  { compile, ...options } = AHEAD_OF_TIME
) {
  const { outputs } = await Bun.build({
    entrypoints: [ENTRY],
    plugins: [astroProgram],
    ...options,
    compile: {
      outfile,
      ...compile,
      // As `bun --no-env-file` does for the source
      autoloadDotenv: false,
      // What a project has in its bunfig.toml is for its own programs
      autoloadBunfig: false,
      // For what xray.config.js imports, as Bun does for the source
      autoloadPackageJson: true,
      autoloadTsconfig: true
    }
  })
  return outputs[0].path
}
