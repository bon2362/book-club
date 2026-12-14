import { db } from '@/lib/db'
import { books, bookSubmissions } from '@/lib/db/schema'
import { eq, sql } from 'drizzle-orm'
import crypto from 'node:crypto'

type DbClient = typeof db

interface SubmissionForPublish {
  id: string
  userId: string
  title: string
  author: string
  topic: string | null
  pages: number | null
  publishedDate: string | null
  textUrl: string | null
  description: string | null
  coverUrl: string | null
  whyRead: string
  recommendationLink?: string | null
}

/**
 * Promote an approved submission to a published row in `books` and link the
 * submission via book_submissions.book_id. Idempotent: re-running on an already
 * linked submission updates and returns the existing book_id.
 *
 * Also writes the submission author into signup_books via book_id.
 */
export async function publishSubmissionAsBook(
  submission: SubmissionForPublish,
  dbClient: DbClient = db,
): Promise<string> {
  // Already linked?
  const [existing] = await dbClient
    .select({ bookId: bookSubmissions.bookId })
    .from(bookSubmissions)
    .where(eq(bookSubmissions.id, submission.id))
    .limit(1)

  const recommendation = submission.recommendationLink
  // Catalog cards expect a link label followed by the URL.
  const recommendationLink = recommendation?.match(/^https?:\/\/\S+$/)
    ? `Читать рекомендацию ${recommendation}`
    : recommendation

  let bookId: string
  if (existing?.bookId) {
    bookId = existing.bookId
    // Sync title/author/etc. so the catalog reflects post-approval edits.
    await dbClient
      .update(books)
      .set({
        title: submission.title,
        author: submission.author,
        tags: submission.topic ? [submission.topic] : [],
        pages: submission.pages,
        publishedDate: submission.publishedDate ?? '',
        textUrl: submission.textUrl ?? '',
        description: submission.description ?? '',
        coverUrl: submission.coverUrl ?? null,
        whyRead: submission.whyRead || null,
        recommendationLink,
        updatedAt: new Date(),
      })
      .where(eq(books.id, bookId))
  } else {
    bookId = crypto.randomUUID()
    const now = new Date()
    await dbClient.insert(books).values({
      id: bookId,
      title: submission.title,
      author: submission.author,
      tags: submission.topic ? [submission.topic] : [],
      type: 'book',
      pages: submission.pages,
      publishedDate: submission.publishedDate ?? '',
      textUrl: submission.textUrl ?? '',
      description: submission.description ?? '',
      coverUrl: submission.coverUrl ?? null,
      whyRead: submission.whyRead || null,
      recommendationLink: recommendationLink ?? null,
      readingStatus: null,
      visibility: 'published',
      isNew: true,
      sortOrder: 0,
      source: 'submission',
      createdAt: now,
      updatedAt: now,
      publishedAt: now,
    })
  }

  await dbClient
    .update(bookSubmissions)
    .set({ bookId })
    .where(eq(bookSubmissions.id, submission.id))

  // Serialize with priority replacement for this user, including the empty-list case.
  await dbClient.execute(sql`SELECT id FROM "user" WHERE id = ${submission.userId} FOR UPDATE`)

  // Sign up the submitter when the author account still exists.
  // Admin approval should not fail if a test or deleted account removed it first.
  await dbClient.execute(sql`
    INSERT INTO signup_books (user_id, book_id)
    SELECT ${submission.userId}, ${bookId}
    WHERE EXISTS (SELECT 1 FROM "user" WHERE id = ${submission.userId})
    ON CONFLICT (user_id, book_id) DO NOTHING
  `)

  // Existing reading/read statuses stay untouched. Re-approval also leaves any
  // existing rank in place, while repairing an unranked wishlist entry.
  await dbClient.execute(sql`
    INSERT INTO book_priorities (user_id, book_id, rank, rank_source)
    SELECT ${submission.userId}, ${bookId},
      COALESCE((SELECT MAX(rank) FROM book_priorities WHERE user_id = ${submission.userId}), 0) + 1,
      'auto'
    WHERE EXISTS (
      SELECT 1 FROM signup_books
      WHERE user_id = ${submission.userId} AND book_id = ${bookId} AND personal_status IS NULL
    )
    ON CONFLICT (user_id, book_id) DO NOTHING
  `)

  return bookId
}
