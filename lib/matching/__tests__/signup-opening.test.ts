import { canOpenSignup, openedBookIds, signupOpenRecipients } from '../signup-opening'

function holders(entries: Record<string, string[]>) {
  return new Map(Object.entries(entries).map(([bookId, userIds]) => [bookId, new Set(userIds)]))
}

const noneFormed = new Set<string>()

describe('openedBookIds', () => {
  it('открывает запись, когда книга появилась у третьего участника', () => {
    expect(openedBookIds(
      holders({ b1: ['anna', 'boris'] }),
      holders({ b1: ['anna', 'boris', 'vera'] }),
      noneFormed,
    )).toEqual(['b1'])
  })

  it('не сообщает повторно о четвёртом участнике', () => {
    expect(openedBookIds(
      holders({ b1: ['anna', 'boris', 'vera'] }),
      holders({ b1: ['anna', 'boris', 'vera', 'gleb'] }),
      noneFormed,
    )).toEqual([])
  })

  it('не считает открытием уход участника', () => {
    expect(openedBookIds(
      holders({ b1: ['anna', 'boris', 'vera'] }),
      holders({ b1: ['anna', 'boris'] }),
      noneFormed,
    )).toEqual([])
  })

  it('не считает открытием книгу, на которую запись уже открыта сформированным кругом', () => {
    expect(openedBookIds(
      holders({ b1: ['anna', 'boris'] }),
      holders({ b1: ['anna', 'boris', 'vera'] }),
      new Set(['b1']),
    )).toEqual([])
  })

  it('замечает книгу, у которой сразу появилось больше трёх участников', () => {
    expect(openedBookIds(
      holders({}),
      holders({ b1: ['anna', 'boris', 'vera', 'gleb'] }),
      noneFormed,
    )).toEqual(['b1'])
  })

  it('возвращает каждую книгу, открытую одним изменением', () => {
    expect(openedBookIds(
      holders({ b1: ['anna', 'boris'], b2: ['anna', 'gleb'], b3: ['anna'] }),
      holders({ b1: ['anna', 'boris', 'vera'], b2: ['anna', 'gleb', 'vera'], b3: ['anna', 'vera'] }),
      noneFormed,
    )).toEqual(['b1', 'b2'])
  })
})

describe('signupOpenRecipients', () => {
  const base = {
    holders: new Set(['anna', 'boris', 'vera']),
    subjectUserId: 'vera',
    hardUserIds: new Set<string>(),
    assignedUserIds: new Set<string>(),
  }

  it('пишет всем, кроме того, чьё действие открыло запись', () => {
    expect(signupOpenRecipients(base)).toEqual(['anna', 'boris'])
  })

  it('пишет всем, если изменение не связано с одним участником', () => {
    expect(signupOpenRecipients({ ...base, subjectUserId: null })).toEqual(['anna', 'boris', 'vera'])
  })

  it('пропускает тех, кто уже окончательно записан на эту книгу', () => {
    expect(signupOpenRecipients({ ...base, hardUserIds: new Set(['anna']) })).toEqual(['boris'])
  })

  it('пропускает тех, кто уже назначен на эту книгу', () => {
    expect(signupOpenRecipients({ ...base, assignedUserIds: new Set(['boris']) })).toEqual(['anna'])
  })
})

describe('canOpenSignup', () => {
  it.each([
    'self_join', 'admin_add', 'change_book', 'change_status', 'replace_signup',
    'admin_assign_book', 'admin_return_circle', 'admin_return_participant', 'self_return_participant',
  ] as const)('%s может добавить книге участника', (type) => {
    expect(canOpenSignup(type)).toBe(true)
  })

  it.each([
    'change_rank', 'reorder_priorities', 'leave', 'admin_remove', 'set_hard', 'close_session',
  ] as const)('%s не добавляет книге участников', (type) => {
    expect(canOpenSignup(type)).toBe(false)
  })
})
