export class TooManySteps extends Error {}

// Gives a function that counts the steps of some work, as they are done, and
// stops the work with TooManySteps when they are more than this many
export function createStepCounter(most) {
  let done = 0
  return (steps = 1) => {
    done += steps
    if (done > most) throw new TooManySteps()
  }
}
