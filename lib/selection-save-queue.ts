type Waiter = { resolve: () => void; reject: (error: unknown) => void }

/** Saves one snapshot at a time, replacing waiting snapshots with the latest one. */
export function createSelectionSaveQueue<T>(save: (value: T) => Promise<void>, onPending: (pending: boolean) => void) {
  let running = false
  let pending: { value: T; waiters: Waiter[] } | null = null

  async function drain() {
    while (pending) {
      const batch = pending
      pending = null
      try {
        await save(batch.value)
        batch.waiters.forEach(waiter => waiter.resolve())
      } catch (error) {
        if (pending) {
          ;(pending as { value: T; waiters: Waiter[] }).waiters.unshift(...batch.waiters)
        } else {
          batch.waiters.forEach(waiter => waiter.reject(error))
        }
      }
    }
    running = false
    onPending(false)
  }

  return {
    isPending: () => running,
    enqueue(value: T): Promise<void> {
      const promise = new Promise<void>((resolve, reject) => {
        if (pending) {
          pending.value = value
          pending.waiters.push({ resolve, reject })
        } else {
          pending = { value, waiters: [{ resolve, reject }] }
        }
      })
      if (!running) {
        running = true
        onPending(true)
        void drain()
      }
      return promise
    },
  }
}
