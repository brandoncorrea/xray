import { delimiter } from "node:path"

// This process's environment without the folder that `bun --bun`, which runs
// these tests, puts before all others on the PATH. In it, node is Bun.
// Windows may write Path for PATH.
export const ENVIRONMENT = Object.fromEntries(
  Object.entries(process.env).map(([name, value]) => [
    name,
    /^path$/i.test(name) ? withoutBunAsNode(value) : value
  ])
)

// The Node on the PATH, or null where there is none
export const NODE = Bun.which("node", {
  PATH: withoutBunAsNode(process.env.PATH)
})

function withoutBunAsNode(path) {
  return path
    .split(delimiter)
    .filter(folder => !/[\\/]bun-node/.test(folder))
    .join(delimiter)
}
