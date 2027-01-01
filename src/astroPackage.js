// Apart from the code that uses it, so that a test can stand in for a
// computer without it. Named in full, so that the bundler finds it.
export function requireAstroPackage() {
  return require("@astrojs/compiler-rs")
}
