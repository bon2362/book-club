import { mergeParticipantActivity } from './participant-activity'

const visit = { lastActivityAt: new Date('2026-12-07T12:00:00Z'), lastActivityType: 'site_visit' }
const event = { subjectUserId: 'u1', actorUserId: 'u1', source: 'matching', eventType: 'hard_set', occurredAt: new Date('2026-12-09T12:00:00Z'), metadata: null }

test('uses the latest personal matching action with its own timestamp and type', () => {
  expect(mergeParticipantActivity('u1', visit, [event])).toEqual({ lastActivityAt: event.occurredAt, lastActivityType: 'hard_set', lastActivitySource: 'matching' })
})

test('keeps a later site activity and handles missing activity', () => {
  expect(mergeParticipantActivity('u1', visit, [{ ...event, occurredAt: new Date('2026-12-01T12:00:00Z') }])).toMatchObject({ ...visit, lastActivitySource: 'site' })
  expect(mergeParticipantActivity('u1', { lastActivityAt: null, lastActivityType: null }, [])).toMatchObject({ lastActivityAt: null, lastActivityType: null })
})

test('ignores actions by admins, other actors and automatic system effects, even if later', () => {
  const excluded = [
    { ...event, source: 'admin' },
    { ...event, actorUserId: 'u2' },
    { ...event, eventType: 'participant_auto_assigned' },
    { ...event, metadata: { automatic: true } },
    { ...event, subjectUserId: 'u2' },
  ]
  expect(mergeParticipantActivity('u1', visit, excluded)).toMatchObject({ ...visit, lastActivitySource: 'site' })
})

test('considers all eligible events, independently of their order', () => {
  const earlier = { ...event, eventType: 'conditional_set', occurredAt: new Date('2026-12-08T12:00:00Z') }
  expect(mergeParticipantActivity('u1', visit, [earlier, event])).toMatchObject({ lastActivityType: 'hard_set', lastActivityAt: event.occurredAt })
})
