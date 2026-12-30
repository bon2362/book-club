export const dynamic = 'force-dynamic'

import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { sql } from 'drizzle-orm'
import { withAuditContext } from '@/lib/audit/with-audit-context'

// IDs are in display order. Ignore books hidden or pinned since the page loaded.
export async function PUT(req: NextRequest) {
  const session = await auth()
  if (!session?.user?.isAdmin) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const ids = (body as { ids?: unknown })?.ids
  if (!Array.isArray(ids) || ids.length === 0) {
    return NextResponse.json({ error: '`ids` must be a non-empty array of strings' }, { status: 400 })
  }
  if (!ids.every(id => typeof id === 'string' && id.length > 0)) {
    return NextResponse.json({ error: '`ids` must contain only non-empty strings' }, { status: 400 })
  }

  try {
    if (new Set(ids).size !== ids.length) {
      return NextResponse.json({ error: 'Duplicate ids' }, { status: 400 })
    }
    await withAuditContext(
      { actorUserId: session.user.id, actorLabel: session.user.name ?? session.user.contactEmail ?? null, source: 'admin' },
      async (tx) => {
        await tx.execute(sql`
          UPDATE books AS b
          SET sort_order = positions.rank::integer, updated_at = now()
          FROM jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb)
            WITH ORDINALITY AS positions(id, rank)
          WHERE b.id = positions.id AND b.visibility = 'published' AND NOT b.is_new
            AND b.sort_order <> positions.rank
        `)
      },
    )
    return NextResponse.json({ success: true })
  } catch (err) {
    console.error('[reorder] failed:', err)
    return NextResponse.json({ error: 'Internal error while reordering' }, { status: 500 })
  }
}
