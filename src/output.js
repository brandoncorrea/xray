import { handOn } from "./streams.js"

let impl = createConsoleOutput()

export function createConsoleOutput() {
  return {
    log: message => handOn(process.stdout, message),
    error: message => process.stderr.write(message)
  }
}

export function createSilentOutput() {
  return {
    log: () => {},
    error: () => {}
  }
}

export default {
  // Settles once the message has been handed on, or rejects when it cannot
  log(message) {
    return impl.log(message)
  },
  error(message) {
    impl.error(message)
  },
  configure(output) {
    impl = output
  }
}
