# Каталог книг

## Что делает
Отображает список книг клуба. Каждая книга показывает название, автора, теги, описание (раскрывающееся), обложку и статус чтения. Каталог полностью управляется через сайт.

## Как работает
- **Источник данных** — таблица `books` в Postgres (Neon). Чтение через `lib/books.ts` (`fetchBooksWithCovers`, `fetchBooksForAdmin`, `fetchBookById`, `fetchBookBySlug`). Google Sheets больше не участвует в runtime каталога.
- **Видимость** — публичный каталог показывает только `visibility='published'`. Админка показывает все книги, включая `hidden`.
- **Управление каталогом** — админская вкладка «Каталог» (`AdminBooksCatalog.tsx` + `/api/admin/books`): создание, редактирование, публикация/скрытие.
- **Approved-заявки** — при approval в `/api/admin/submissions/:id` создаётся `books` row с `source='submission'`, `visibility='published'` (см. `lib/book-publish.ts`).
- **Рекомендация в заявке** — `book_submissions.recommendation_link` хранит ссылку с необязательным комментарием. При одобрении она переносится в `books.recommendation_link`. Перед первым деплоем примените `drizzle/0068_submission_recommendation_link.sql` через `scripts/apply-migration.mjs`.
- **Обложки** — `cover_url` хранится прямо на `books`. Загружается админом при создании/редактировании.
- **CoverImage** — client component (`components/nd/CoverImage.tsx`); показывает обложку если задан `coverUrl`, при ошибке загрузки показывает инициалы автора (`onError`).
- **BookCard / BookCardMobile** — кнопка «Читать далее» появляется, только если описание фактически обрезано (`scrollHeight > clientHeight`, пересчёт через `ResizeObserver`, хук `components/nd/useDescriptionOverflow.ts`). Порог в 120 символов — лишь догадка до первого замера: сколько текста влезает в строки, зависит от ширины колонки.
- **Красивые URL саммари** — nullable и уникальный `books.slug` назначается администратором при первой модерации саммари. Он используется в `/books/{slug}/summaries` и `/books/{slug}/my-summary/edit`; UUID-маршруты остаются fallback для старых ссылок и периода до первой модерации.
- **Числа приоритета** — отображаются из `book_priorities` по `book_id`; пока пользователь не выставил приоритеты — `—`.

## Ключевые файлы
- `lib/books.ts` — чтение из БД (`fetchBooksWithCovers`, `fetchBooksForAdmin`, `fetchBookById`, `fetchBookBySlug`); CRUD-хелперы (`createBook`, `updateBook`) и валидация slug
- `lib/books-with-covers.ts` — backward-compat shim, re-export из `lib/books.ts`
- `lib/book-publish.ts` — promote approved submission → published book
- `app/api/admin/books/` — admin CRUD API
- `components/nd/AdminBooksCatalog.tsx` — админская вкладка каталога
- `components/nd/CoverImage.tsx` — отображение обложки с fallback на инициалы
- `components/nd/BookCard.tsx` — карточка книги
- `components/nd/BooksPage.tsx` — layout, поиск, фильтрация
- `lib/search.ts` — client-side поиск
- `lib/db/schema.ts` — таблица `books` (см. поля в `docs/planning-artifacts/books-catalog-db-refactor-plan.md`)

## Историческое
- Google Sheets helper и миграционные one-shot скрипты удалены после переноса каталога в БД.
- `/api/sync` (ручная синхронизация с Google Sheets) удалён — каталог теперь полностью в БД, отдельная синхронизация не нужна.

При одобрении заявки `publishSubmissionAsBook` добавляет книгу автору в `signup_books` и автоматически присваивает ей следующий ранг в `book_priorities`. Существующий ранг или статус чтения при повторном сохранении заявки не меняется; обе записи создаются в аудируемой транзакции одобрения.

## Порядок каталога

Главная и режим перестановки используют byCatalogOrder из lib/catalog-order.ts. Сначала идут is_new по убыванию published_at (при отсутствии даты берём created_at), далее остальные по sort_order, затем по дате. Равенство дат разрешает id. Кнопка «По дате добавления» применяет byPublication к обычным книгам. Перемешивание исключает прежнюю первую книгу из первого выбора.

PUT /api/admin/books/reorder принимает уникальные ids в порядке показа. Внутри withAuditContext один UPDATE с WITH ORDINALITY назначает позиции от единицы, пропускает скрытые книги, новинки и неизменившиеся позиции. После успешной записи сбрасывается кэш главной.
