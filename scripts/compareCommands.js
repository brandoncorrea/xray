import { spread } from "./spread.js"

const HANG_LIMIT_MS = 10 * 60 * 1000
const MICROSECONDS = 1e6
const MEGABYTE = 2 ** 20

// Starts each command on the folder, in turns, so that whatever else the
// computer does slows them all. Gives for each what it took, and how it
// failed or printed other than the first did, if so.
export function compareCommands(commands, folder, runs) {
  const names = Object.keys(commands)
  const rounds = Array.from({ length: runs }, () =>
    names.map(name => start(commands[name], folder))
  )
  const [expected] = rounds[0]
  return names.map((name, position) => {
    const ends = rounds.map(round => round[position])
    return {
      name,
      seconds: spread(ends.map(end => end.seconds)),
      cpuSeconds: spread(ends.map(end => end.cpuSeconds)),
      megabytes: spread(ends.map(end => end.megabytes)),
      problem: ends
        .map(end => end.failure ?? differenceOf(end, expected, names[0]))
        .find(Boolean)
    }
  })
}

function start(command, folder) {
  const begin = performance.now()
  const { stdout, stderr, exitCode, signalCode, resourceUsage } = Bun.spawnSync(
    [...command, folder],
    { stdout: "pipe", stderr: "pipe", timeout: HANG_LIMIT_MS }
  )
  return {
    seconds: (performance.now() - begin) / 1000,
    cpuSeconds: Number(resourceUsage.cpuTime.total) / MICROSECONDS,
    megabytes: resourceUsage.maxRSS / MEGABYTE,
    // Not what it printed itself: on Linux, a command is never said to take
    // less memory than the process that started it
    stdout: digest(stdout),
    stderr: digest(stderr),
    failure: failureOf(exitCode ?? signalCode, stderr)
  }
}

const digest = bytes => Bun.CryptoHasher.hash("sha256", bytes, "hex")

function failureOf(status, stderr) {
  if (status !== 0) return `ended with ${status}: ${stderr.toString().trim()}`
}

function differenceOf(end, expected, expectedName) {
  const stream = ["stdout", "stderr"].find(name => end[name] !== expected[name])
  if (stream) return `another ${stream} than ${expectedName}`
}
