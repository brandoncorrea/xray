import { existsSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"

import { DEFAULT_TEST_PATTERNS } from "./testFiles.js"

export const DEFAULTS = {
  extensions: [
    ".js",
    ".jsx",
    ".mjs",
    ".cjs",
    ".ts",
    ".tsx",
    ".mts",
    ".cts",
    ".astro"
  ],
  exclude: [],
  include: [],
  testPatterns: DEFAULT_TEST_PATTERNS
}

// Only the command that is compiled ahead of time has read-only ones
const READ_ONLY_REASON = "built-in objects are read-only"
const READ_ONLY_ADVICE =
  "xray.config.js, or something that it loads, made that change, which the compiled xray command does not allow. " +
  "Take the change out, or add xray to the project from github:brandoncorrea/xray, and start it there as `bun xray`, which allows it."

export async function loadConfig(dir) {
  const configPath = join(dir, "xray.config.js")
  if (!existsSync(configPath)) return { ...DEFAULTS }

  const userConfig = await buildUserConfig(configPath)

  return { ...DEFAULTS, ...userConfig }
}

async function buildUserConfig(configPath) {
  const url = pathToFileURL(configPath).href
  try {
    const mod = await import(url)
    return mod.default
  } catch (error) {
    if (changesReadOnlyObject(error)) error.message += `\n${READ_ONLY_ADVICE}`
    throw error
  }
}

function changesReadOnlyObject(error) {
  return error instanceof TypeError && error.message.includes(READ_ONLY_REASON)
}
