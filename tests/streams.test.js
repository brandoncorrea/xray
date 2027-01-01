import { Writable } from "node:stream"

import { describe, expect, it, vi } from "vitest"

import { followWrites, handOn } from "../src/streams.js"

// A stream that hands a write on, or fails to, when the test says so
function streamInHand() {
  const handlers = []
  const stream = new Writable({
    highWaterMark: 4,
    write: (chunk, encoding, done) => handlers.push(done)
  })
  return { stream, settle: error => handlers.shift()(error) }
}

const failure = code => Object.assign(new Error(`${code}: failed`), { code })

async function isSettled(promise) {
  let settled = false
  promise.then(() => (settled = true))
  await new Promise(resolve => setImmediate(resolve))
  return settled
}

describe("handOn", () => {
  it("settles once the stream has handed the text on", async () => {
    const { stream, settle } = streamInHand()
    followWrites(stream)
    const handedOn = handOn(stream, "index")
    expect(await isSettled(handedOn)).toBe(false)
    settle()
    expect(await isSettled(handedOn)).toBe(true)
  })

  it.for(["EPIPE", "ECONNRESET"])(
    "settles when the reader has stopped, which a write tells by %s",
    async code => {
      const { stream, settle } = streamInHand()
      followWrites(stream)
      const handedOn = handOn(stream, "index")
      settle(failure(code))
      await expect(handedOn).resolves.toBeUndefined()
    }
  )

  it("rejects when the stream cannot hand the text on", async () => {
    const { stream, settle } = streamInHand()
    followWrites(stream)
    const handedOn = handOn(stream, "index")
    settle(failure("ENOSPC"))
    await expect(handedOn).rejects.toThrow("ENOSPC: failed")
  })

  it("waits for the stream, whatever write has been put in place of its own", async () => {
    const { stream, settle } = streamInHand()
    followWrites(stream)
    const write = stream.write.bind(stream)
    stream.write = chunk => write(chunk)
    const handedOn = handOn(stream, "index")
    expect(await isSettled(handedOn)).toBe(false)
    settle()
    expect(await isSettled(handedOn)).toBe(true)
  })

  it("waits for nothing when something else is in the stream's place", async () => {
    const place = { write: vi.fn() }
    await handOn(place, "index")
    expect(place.write).toHaveBeenCalledWith("index")
  })
})

describe("followWrites", () => {
  it("waits for every write, and not for those that come after", async () => {
    const { stream, settle } = streamInHand()
    const wait = followWrites(stream)
    stream.write("a")
    stream.write("b")
    const waiting = wait()
    stream.write("late")
    settle()
    expect(await isSettled(waiting)).toBe(false)
    settle()
    expect(await isSettled(waiting)).toBe(true)
  })

  it("waits no longer for a write that fails, and raises nothing", async () => {
    const { stream, settle } = streamInHand()
    const wait = followWrites(stream)
    stream.write("a")
    settle(failure("EIO"))
    expect(await isSettled(wait())).toBe(true)
  })

  it.for([
    ["a callback", done => [done]],
    ["an encoding and a callback", done => ["hex", done]]
  ])(
    "leaves a write with %s as it is, and waits for it",
    async ([, argumentsWith]) => {
      const { stream, settle } = streamInHand()
      const wait = followWrites(stream)
      const done = vi.fn()
      expect(stream.write("4c", ...argumentsWith(done))).toBe(true)
      expect(stream.write("4c4c4c4c")).toBe(false)
      expect(done).not.toHaveBeenCalled()
      settle()
      expect(await isSettled(wait())).toBe(false)
      expect(done).toHaveBeenCalledOnce()
      settle()
      expect(await isSettled(wait())).toBe(true)
    }
  )

  it("lets a write that no stream takes throw, and does not wait for it", async () => {
    const { stream } = streamInHand()
    const wait = followWrites(stream)
    expect(() => stream.write(5)).toThrow(TypeError)
    expect(await isSettled(wait())).toBe(true)
  })
})
