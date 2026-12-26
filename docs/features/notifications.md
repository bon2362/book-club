# Уведомления (Digest)

## Что делает
Когда пользователь записывается в список читателей книги (signup), каждому уже записавшемуся участнику этой книги ставится в очередь email-уведомление. Раз в сутки cron job отправляет накопившиеся уведомления пакетами. Участники получают digest-письмо со списком новых записавшихся и их контактами.

## Как работает
- **Очередь** — таблица `notification_queue` в Neon Postgres; одна строка на каждое ожидающее уведомление администратору. Поля: `userName`, `userEmail`, `contacts`, `addedBooks` (JSON), `isNew`, `createdAt`, `processingAt`, `sentAt`
- **Постановка в очередь** — при signup пользователя `POST /api/signup` вставляет строки в `notification_queue` для всех текущих участников этой книги
- **Cron trigger** — GitHub Actions `digest.yml` вызывает `GET /api/cron/digest` с заголовком `Authorization: Bearer $CRON_SECRET` раз в сутки в **03:00 UTC**. Время намеренно совмещено с Vercel-кроном `telegram-preauth-cleanup` (тоже `0 3 * * *`): оба бьют в production-ветку Neon, поэтому compute просыпается один раз и обслуживает оба джоба. ⚠️ **Не учащать без нужды:** прежний `*/10` будил Neon-compute ~50% суток вхолостую (каждый вызов делает write даже на пустой очереди) и выжигал ~90 CU-час/мес — это вызвало паузу БД на Free-плане (июнь 2026). Сам digest всё равно дебаунсит отправку (cooling 30 мин / forced-flush 2 ч), так что частить смысла нет.
- **Обработка** — `/api/cron/digest` атомарно захватывает строки с `sentAt IS NULL` и `processingAt IS NULL`, выдерживает debounce, отправляет один digest на `ADMIN_EMAIL` через Resend и заполняет `sentAt`
- **Email** — HTML-шаблон в `lib/email-templates/`; содержит список новых участников и их контакты
- **DigestStatusWidget** — компонент только для админов, показывает размер очереди и время последней отправки. Опрашивает `/api/admin/digest-status` раз в 60с через `useVisibleInterval` — **только пока вкладка активна**. ⚠️ Это важно для расходов: endpoint читает `notificationQueue` в Neon, а раньше на голом `setInterval` фоновая `/admin`-вкладка держала Neon-compute бодрым 24/7 (scale-to-zero = 5 мин) и выжигала CU-часы (июль 2026, упёрлись в spend-лимит Launch). Пауза на скрытой вкладке даёт БД заснуть. Тем же хуком поправлены `AdminStatusBar` и `AllureWidget`.

## Ключевые файлы
- `lib/db/schema.ts` — таблица `notificationQueue`
- `app/api/cron/digest/route.ts` — digest endpoint (обрабатывает очередь, отправляет письма)
- `app/api/signup/route.ts` — ставит уведомления в очередь при signup
- `lib/email-templates/` — HTML-шаблоны для Resend
- `.github/workflows/digest.yml` — cron trigger (раз в сутки, 03:00 UTC, совмещён с telegram-preauth-cleanup)
- `components/nd/DigestStatusWidget.tsx` — UI статистики очереди для админов

# Сообщение в Telegram: на книгу открылась запись

## Что делает
Когда книга впервые за сессию появляется у трёх участников подбора, бот лично пишет тем, у кого она уже была в списке: теперь на неё можно записаться. Тот, чьё действие открыло запись, сообщения не получает: он видит результат на странице.

## Как работает
- **Где срабатывает** — `runMatchingTransition` (`lib/matching/session-transition-db.ts`), через который проходят все изменения списков в открытой сессии. Под блокировкой сессии сравниваются участники каждой книги до и после изменения. Отдельного расписания нет, лишний раз Neon не просыпается.
- **Кто считается участником книги** — как на странице подбора: книга в списке, запись или назначение; отправленные читать не считаются. Правила — `lib/matching/signup-opening.ts`, запросы — `lib/matching/signup-notice-db.ts`.
- **Одно сообщение о книге за сессию** — до отправки в `matching_events` пишется событие `signup_open_notified`. Если Telegram откажет, повторной попытки не будет.
- **Кому не пишем** — тем, у кого нет привязанного Telegram, кто уже окончательно записан или назначен на эту книгу и кто отключил сообщения. Если привязано два Telegram, пишем в последний использованный.
- **Отключение** — кнопка «Больше не присылать» под сообщением. Вебхук передаёт нажатие в `lib/telegram-notice-optout.ts`, отказ хранится в `telegram_notice_optouts`, кнопка меняется на «Снова присылать».
- **Сбои** — сообщение уходит после коммита, Telegram ждём не дольше 5 секунд. Ошибка отправки не влияет на сохранение списка.
- **Миграция `0069`** применяется вручную: `node --env-file=.env.local scripts/apply-migration.mjs drizzle/0069_telegram_notice_optouts.sql`. Пока таблицы нет, бот не пишет никому (в логах — `[signup-notice] apply drizzle/0069…`), а слияние аккаунтов в админке завершается ошибкой, поэтому миграцию лучше применить до мержа.

## Проверки
`lib/matching/__tests__/signup-opening.test.ts`, `lib/matching/__tests__/signup-notice-db.test.ts`, `lib/telegram-notice-optout.test.ts` и `e2e/integration/matching/signup-notice.spec.ts`.
