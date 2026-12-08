// The Settings `run` reports a failed action on the error line and resolves false, so a
// batch that only awaited it could not tell which item failed. This keeps the failure.
export async function settleAction(run, make) {
  let failure = null
  const task = Promise.resolve().then(make).catch((error) => {
    failure = error ?? new Error('Unknown error')
    throw failure
  })
  try {
    await run(task)
  } catch (error) {
    if (failure === null) failure = error ?? new Error('Unknown error')
  }
  return failure
}

export const failureText = failure => failure?.message ?? String(failure)
