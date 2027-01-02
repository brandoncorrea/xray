// The median of an even number of amounts is the lesser of the two in the
// middle, so that it is always an amount that was measured
export function spread(amounts) {
  const sorted = amounts.toSorted((a, b) => a - b)
  return {
    best: sorted[0],
    median: sorted[Math.floor((sorted.length - 1) / 2)],
    worst: sorted.at(-1)
  }
}
