import { Writable } from "node:stream"

// What a write says when the reader has stopped before the end, as head
// does: on a pipe, and on a socket with output that it had yet to read
const READER_GONE = ["EPIPE", "ECONNRESET"]

// How to wait for the writes of each stream that is followed
const waits = new WeakMap()

// Code run before xray, such as a preload, may have put something else in
// place of stdout or stderr, which need not call back after a write
export function isStream(stream) {
  return stream instanceof Writable
}

// Settles once the stream has handed the text on, which on a pipe waits for
// the reader. Rejects when it cannot, unless that is the reader's choice. It
// asks for no callback, which a write that xray.config.js has put in place
// of the stream's own may not pass on.
export async function handOn(stream, text) {
  stream.write(text)
  const errors = (await waits.get(stream)?.()) ?? []
  const failure = errors.find(
    error => error && !READER_GONE.includes(error.code)
  )
  if (failure) throw failure
}

// Gives a function that waits until the stream has handed on all that
// anything has written to it by then, or has failed to, and gives what each
// write said of that: an error, or nothing. Each is followed for that: Bun
// calls back at once for an empty one, whatever goes before it. Nor is the
// stream ended, since a write after its end would destroy it with what it
// still holds.
export function followWrites(stream) {
  const writes = []
  const write = stream.write.bind(stream)
  stream.write = (chunk, ...rest) => {
    const done = typeof rest.at(-1) === "function" ? rest.pop() : undefined
    const { promise, resolve } = Promise.withResolvers()
    const hasRoom = write(chunk, ...rest, error => {
      resolve(error)
      done?.(error)
    })
    writes.push(promise)
    return hasRoom
  }
  // Whoever writes learns of a failure from the write. Without this, it
  // would also be an error that nobody has caught.
  stream.on("error", () => {})
  const wait = () => Promise.all(writes)
  waits.set(stream, wait)
  return wait
}
