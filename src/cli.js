#!/usr/bin/env -S bun --no-env-file

const refusal = reasonNotToStart()
if (refusal) {
  console.error(refusal)
  process.exitCode = 1
} else {
  const { run } = await import("./cli-core.js")
  await run(process)
}

// Asked before anything else is loaded, which Node or an older Bun may not be
// able to do
function reasonNotToStart() {
  const { bun } = process.versions
  if (!bun) {
    return "xray runs on Bun (https://bun.com), not on Node: start it as `xray`, or as `bun xray` in a project that has it."
  }
  const { engines } = require("../package.json")
  if (!Bun.semver.satisfies(bun, engines.bun)) {
    return `xray needs Bun ${engines.bun}, and found ${bun}: update Bun.`
  }
}
