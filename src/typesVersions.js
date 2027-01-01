import { posix } from "node:path"

import { isString } from "./isString.js"
import { typedMainOf } from "./manifest.js"
import { targetsOf } from "./packageExports.js"

// The files, as paths from its folder, that a package's typesVersions give
// TypeScript for a subpath such as '.' or './rules'. Which entry holds
// depends on TypeScript's version, so each is followed.
export function typesVersionTargets(manifest, subpath) {
  const paths =
    subpath === "."
      ? [typedMainOf(manifest), "index"].filter(isString)
      : [subpath]
  return Object.values(manifest.typesVersions ?? {}).flatMap(targetByPath =>
    paths.flatMap(path => targetsOf(targetByPath ?? {}, posix.normalize(path)))
  )
}
