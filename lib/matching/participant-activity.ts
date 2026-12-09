/** Only actions performed by the participant themselves count as their activity. */
const PERSONAL_EVENT_TYPES = new Set([
  'self_join', 'welcome_name_changed', 'change_book', 'change_rank', 'change_status',
  'replace_signup', 'reorder_priorities', 'hard_set', 'hard_cancelled',
  'conditional_set', 'conditional_unset', 'participant_returned_to_matching',
])
const PERSONAL_SOURCES = new Set(['matching', 'catalog', 'profile'])

type MatchingActivity = {
  subjectUserId: string | null
  actorUserId: string | null
  source: string
  eventType: string
  occurredAt: Date
  metadata: Record<string, unknown> | null
}

type SiteActivity = { lastActivityAt: Date | null; lastActivityType: string | null }

export function mergeParticipantActivity(userId: string, site: SiteActivity, events: MatchingActivity[]) {
  let latest = { ...site, lastActivitySource: 'site' as 'site' | 'matching' }
  for (const event of events) {
    if (event.subjectUserId !== userId || event.actorUserId !== userId ||
        !PERSONAL_SOURCES.has(event.source) || !PERSONAL_EVENT_TYPES.has(event.eventType) ||
        event.metadata?.automatic === true) continue
    if (!latest.lastActivityAt || event.occurredAt > latest.lastActivityAt) {
      latest = { lastActivityAt: event.occurredAt, lastActivityType: event.eventType, lastActivitySource: 'matching' }
    }
  }
  return latest
}
