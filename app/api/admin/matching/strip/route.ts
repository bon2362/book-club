import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { withAuditContext } from '@/lib/audit/with-audit-context'
import { getSiteSetting, setSiteSetting } from '@/lib/site-settings'

export const dynamic = 'force-dynamic'

export async function GET() {
  const session = await auth()
  if (!session?.user?.isAdmin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  return NextResponse.json({ enabled: await getSiteSetting('matching_strip_enabled') })
}

export async function PATCH(request: Request) {
  const session = await auth()
  if (!session?.user?.isAdmin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const body = await request.json().catch(() => null)
  const enabled = body?.enabled
  if (typeof enabled !== 'boolean') {
    return NextResponse.json({ error: 'Expected boolean enabled' }, { status: 400 })
  }

  await withAuditContext({
    actorUserId: session.user.id,
    actorLabel: session.user.name ?? session.user.contactEmail ?? null,
    source: 'admin',
  }, (tx) => setSiteSetting(tx, 'matching_strip_enabled', enabled))
  return NextResponse.json({ enabled })
}
