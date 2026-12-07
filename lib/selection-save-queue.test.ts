import { createSelectionSaveQueue } from './selection-save-queue'

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>(done => { resolve = done })
  return { promise, resolve }
}

test('быстрые изменения объединяются в последнее сохранение после текущего запроса', async () => {
  const first = deferred()
  const second = deferred()
  const save = jest.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
  const onPending = jest.fn()
  const queue = createSelectionSaveQueue(save, onPending)
  const a = queue.enqueue(['a', 'b'])
  await Promise.resolve()
  const b = queue.enqueue(['b'])
  const c = queue.enqueue([])
  expect(save).toHaveBeenCalledTimes(1)
  first.resolve()
  await a
  await Promise.resolve()
  expect(save).toHaveBeenCalledTimes(2)
  expect(save).toHaveBeenLastCalledWith([])
  expect(queue.isPending()).toBe(true)
  second.resolve()
  await Promise.all([b, c])
  expect(queue.isPending()).toBe(false)
  expect(onPending.mock.calls.map(([value]) => value)).toEqual([true, false])
})

test('если первый запрос не удался, последнее изменение повторно сохраняет весь список', async () => {
  let fail!: (error: Error) => void
  const first = new Promise<void>((_, reject) => { fail = reject })
  const save = jest.fn().mockReturnValueOnce(first).mockResolvedValueOnce(undefined)
  const queue = createSelectionSaveQueue(save, jest.fn())
  const a = queue.enqueue(['a'])
  const b = queue.enqueue([])
  fail(new Error('network'))
  await expect(Promise.all([a, b])).resolves.toEqual([undefined, undefined])
  expect(save).toHaveBeenLastCalledWith([])
  expect(queue.isPending()).toBe(false)
})

test('ошибка последнего сохранения сообщается всем ожидающим действиям', async () => {
  const first = deferred()
  const save = jest.fn().mockReturnValueOnce(first.promise).mockRejectedValueOnce(new Error('network'))
  const queue = createSelectionSaveQueue(save, jest.fn())
  const a = queue.enqueue(['a'])
  const b = queue.enqueue(['b'])
  const c = queue.enqueue([])
  first.resolve()
  await a
  await expect(Promise.all([b, c])).rejects.toThrow('network')
  expect(queue.isPending()).toBe(false)
})
