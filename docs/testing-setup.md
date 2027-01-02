# Testing Setup

Testing conventions for xray. For general testing philosophy, see `/docs/testing-standards.md`.

## Framework

Vitest with ESM, configured in `vitest.config.js`. Its globals are off, so import what you
use from `vitest`. `tests/setup.js` silences xray's output for every test; a test of what is
printed spies on `output` or passes its own `write` to `main`.

## File Organization

`src/` is flat, and so is `tests/` but for its `integration/` folder. A test file is named for the module it tests. Among others:

```
src/
  args.js
  cli.js                        ← the entry point: hands the process to cli-core.js
  cli-core.js
  filter.js
  graph.js
  parser.js
  resolveImports.js
  scan.js
  testFiles.js
tests/
  args.test.js
  cli.test.js
  cli-core.test.js              ← flags, queries, errors and exit codes, through main and run
  cli-core-sort.test.js         ← the order of the output
  cli-pipe.test.js              ← the real command, on real pipes
  cli-projects.test.js          ← the real command, in the folder of a project
  compareCommands.test.js       ← scripts/compareCommands.js, which `bun run measure` uses
  filter.test.js
  parser.test.js
  resolvers.test.js             ← what Node and TypeScript find, against what xray finds
  scan.test.js                  ← scan, and graph.js and resolveImports.js through it
  scan-typescript.test.js       ← one of several for a part of scan
  scan-work.test.js             ← what a scan asks of the disk, counted
  testFiles.test.js
  windows.test.js               ← Windows' paths, on any system
  setup.js
  globalSetup.js                ← one temporary folder for a whole run
  helpers/
    fixtures.js                 ← setupFixture
    scanning.js                 ← scanProject: a fixture, its index and its warnings
    command.js                  ← startXray: the source, or the compiled command
  integration/
    compiled-command.test.js    ← what only the compiled command does
    installed-command.test.js   ← xray, installed in a project and started by its name
```

Not every source file needs a test file — see "Implicit Coverage Is Real Coverage" in `/docs/testing-standards.md`.

If a test file grows too large, split it by concern and name each part for it, as
`cli-core-sort.test.js` and `scan-typescript.test.js` are.

## Test Naming

```javascript
describe("scan", () => {
  it("returns empty object for directory with no JS files", () => {
    // Arrange
    // Act
    // Assert
  })
})
```

Use `describe` for the unit under test and `it` with a plain string describing the behavior.

## Fixtures

`setupFixture` writes a project to a new temp directory and returns its path. The test
removes it, and `tests/globalSetup.js` removes what a hung or stopped run leaves, and a day
later what a killed one does:

```javascript
import { rmSync } from "node:fs"

import { afterEach, describe, expect, it } from "vitest"

import { DEFAULTS } from "../src/config.js"
import { scan } from "../src/scan.js"
import { setupFixture } from "./helpers/fixtures.js"

describe("scan", () => {
  let root

  afterEach(() => rmSync(root, { recursive: true, force: true }))

  it("lists the files that import a file", () => {
    root = setupFixture({
      "src/math.js": "export const add = (a, b) => a + b",
      "src/calc.js": "import { add } from './math.js'"
    })

    const index = scan(root, {}, DEFAULTS)

    expect(index["src/math.js"].dependents).toEqual(["src/calc.js"])
  })
})
```

## Assertions

- Prefer truthiness checks when all you care about is truthy/falsy
- Use `toEqual` for lists of paths and exports: which ones, and in what order, is the behavior
- Paths in the index are relative to the scanned directory and use `/`

## Mocking

- Mock at the boundary: stdout, stderr and the process. `cli-core.test.js` has a
  `fakeProcess` for `run`.
- Don't mock the file system. Build a fixture, unless none can produce the case on every
  system, such as Windows' paths or a folder that can't be read.
- Don't mock the parsers. Give them real source, unless no real source can produce the case.
- Never mock the module under test.

## Tests That Start a Process

`cli-pipe.test.js` runs the real command, because only a real pipe shows whether the output
arrives whole and what the exit code is. `cli-projects.test.js` does so for what depends on
the folder it starts in, and for the packages that it loads at run time. A new test belongs
there only if it needs a real process. `resolvers.test.js` starts Node too, where there is
one, to ask what it finds for an import. Give each one a limit, as `HANG_LIMIT_MS` does, so
that a hang fails the test and leaves nothing running.

The tests run by `bun --bun vitest`, so that they and xray are on Bun. That puts a `node`
which is Bun first on the `PATH`; `tests/helpers/node.js` has the real one, and the
environment without the other.

## Integration Tests

`bun run test:integration` builds the compiled command in a temporary folder, and runs both
tests of the command on it. So a test that starts the command does it with `startXray` or
`COMMAND`, never by the path of `src/cli.js`. It also installs xray in a project, with what
Bun has in its cache or else from the registry.

`bun run measure` compares the compiled command with the source: what they print, and the
time and the memory they take, on xray itself and on its `node_modules`, or on the folders
you give it. It exits 1 when one of them fails or prints anything else. Run it when Bun
has a new version, since its compiler is experimental.

## Running Tests

```bash
bun install --frozen-lockfile         # Install the packages, once per checkout
bun run test                          # Run every test once, but the integration tests
bun run test tests/scan.test.js       # Run a single file
bun run test --changed                # Only tests affected by uncommitted changes
bun run test:integration              # The compiled and the installed command
bun run test:watch                    # Watch mode
bun run test:coverage                 # Coverage
bun run mutate                        # Mutation tests, with mutagen
bun run check                         # Lint and layout
```

`bun test`, without `run`, starts Bun's own test runner, which these tests are not for.
