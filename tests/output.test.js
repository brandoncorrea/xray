import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import output, {
  createConsoleOutput,
  createSilentOutput
} from "../src/output.js"

function mockWrite(spyOn) {
  return vi.spyOn(spyOn, "write").mockImplementation(() => true)
}

describe("Output", () => {
  let stdoutSpy, stderrSpy

  beforeEach(() => {
    stdoutSpy = mockWrite(process.stdout)
    stderrSpy = mockWrite(process.stderr)
  })

  afterEach(() => {
    output.configure(createSilentOutput())
    stdoutSpy.mockRestore()
    stderrSpy.mockRestore()
  })

  describe("Console", () => {
    beforeEach(() => {
      output.configure(createConsoleOutput())
    })

    it("log writes to stdout", () => {
      output.log("hello")
      expect(stdoutSpy.mock.calls[0][0]).toBe("hello")
    })

    it("error writes to stderr", () => {
      output.error("oops")
      expect(stderrSpy).toHaveBeenCalledWith("oops")
    })
  })

  describe("Silent", () => {
    beforeEach(() => {
      output.configure(createSilentOutput())
    })

    it("log does nothing", () => {
      output.log("hello")
      expect(stdoutSpy).not.toHaveBeenCalled()
      expect(stderrSpy).not.toHaveBeenCalled()
    })

    it("error does nothing", () => {
      output.error("oops")
      expect(stdoutSpy).not.toHaveBeenCalled()
      expect(stderrSpy).not.toHaveBeenCalled()
    })
  })
})
