import { sep } from 'node:path'

// A path as xray prints it, with / on every system
export function shownPath(path) {
  return path.replaceAll(sep, '/')
}
