# Качество: CI, Allure, Codecov

Локальная разработка использует focused gate: запускается только затронутый E2E без retry. Полный браузерный портфель остаётся nightly/manual и не блокирует merge. Matching-транзакции, cutover и audit дополнительно проверяются request-only suite на изолированной Neon-ветке без Chromium; браузер оставлен для golden paths, reload, realtime, focus и layout. Исполнители запускают focused checks, координатор — один полный финальный gate.

Проект проверяется на нескольких уровнях: статический анализ, unit-тесты, e2e-тесты, coverage и визуальная отчетность.

![Allure report](images/allure-report.png)

## Два пайплайна: быстрый merge-gate и ночной E2E

Проверки разделены на два независимых GitHub Actions workflow.

### `CI` — быстрый merge-gate (блокирует мерж)

Бежит на каждый pull request. Состоит из двух параллельных job (`quality`, `build`) и финального gate-job `ci`, который требует, чтобы оба прошли. Это единственная required-проверка branch protection — мерж ждёт только её (~80 секунд).

- **`quality`** — `npm ci`, ESLint, secret scan, TypeScript typecheck, Jest unit-тесты с coverage, загрузка coverage в Codecov. Codecov не является блокирующей проверкой: upload имеет короткий timeout и `continue-on-error`, чтобы внешний сервис не держал merge-gate.
- **`build`** — проверка, что `next build` проходит с прод-секретами.

### `E2E (nightly)` — Playwright, НЕ блокирует мерж

E2E вынесены из merge-gate в отдельный workflow `.github/workflows/e2e-nightly.yml`. Триггеры — **только расписание и ручной запуск**, никаких push/PR:

- `schedule: cron '0 0 * * *'` — раз в сутки в 00:00 UTC (03:00 МСК) по актуальному `main`;
- `workflow_dispatch` — кнопка «Run workflow» для прогона по требованию.

Job делает: `npm ci`, установка Playwright Chromium (с кэшем), синхронизация схемы e2e-ветки (`drizzle-kit push`), сборка production-билда (`next build`), запуск Playwright против production-сервера, генерация и публикация Allure на GitHub Pages.

**Telegram в ночном прогоне.** Имя бота и токен там выдуманные и заданы прямо в `e2e-nightly.yml`: тестам нужна кнопка привязки и одинаковая подпись на обеих сторонах, а не настоящий бот. Токен прода туда не подставлять — тесты смогли бы писать людям от имени бота.

**Почему так.** e2e-job платит ~100s фиксированного оверхеда (install + браузеры + schema + build) плюс ~270s на сами тесты — это держало мерж 6–7 минут на каждый PR. Для домашнего проекта с парой пользователей это не оправдано: быстрый gate ловит «не собирается / битый тип / утёк секрет» сразу, а E2E ловит регрессии сценариев ночью, постфактум. Красный ночной прогон → GitHub шлёт уведомление → чиним форвардом. Поднять/убрать триггеры или поменять час cron — правка `e2e-nightly.yml`.

### Почему E2E гоняет production-сервер, а не `next dev`

На CI Playwright поднимает `next start` по уже собранному `.next` (см. `playwright.config.ts → webServer`), а не `next dev`. Причина: dev-сервер компилирует роут лениво при первом обращении — первый хит каждой страницы платил за webpack-компиляцию (секунды-десятки секунд), иногда React-контекст не успевал подняться (`useContext of null` → таймаут → ретрай). Это давало и медленный suite, и регулярный флак. Прекомпилированный билд отдаётся сразу. Локально по-прежнему используется `next dev` для быстрого hot-reload.

`next start` поднимает сервер под `NODE_ENV=production`. Чтобы тестовые endpoints при этом работали, в env сервера инжектятся `E2E_ALLOW_PRODUCTION_SERVER=true` и `AUTH_TRUST_HOST=true` (NextAuth v5 в production требует доверенный хост) — детерминированно через `playwright.config.ts`, единый источник правды.

## Allure

Allure показывает результаты e2e-тестов в удобном интерфейсе:

[bon2362.github.io/book-club](https://bon2362.github.io/book-club/)

Тесты размечены по областям:

- Авторизация;
- Каталог книг;
- Администрирование;
- Профиль;
- UI.

Если e2e падает, Allure и Playwright trace помогают понять, где именно сломался сценарий.

### Что хранится и как долго

Сайт отчёта живёт на ветке `gh-pages` и всегда показывает **последний** прогон: скриншоты, видео и Playwright trace доступны только для него. Открыть отчёт недельной давности через браузер нельзя.

График Trend и статистика по каждому тесту хранятся отдельно, в папке `history/`, и переносятся из прогона в прогон (шаги `Get Allure history from gh-pages` → `Restore Allure history`). Глубина — **20 прогонов**, это встроенный лимит Allure: более старые точки он забывает сам.

Каждая публикация перезаписывает `gh-pages` одним orphan-коммитом (`force_orphan: true`). Раньше ветка копила по коммиту за ночь вместе с артефактами прогона, и репозиторий разросся до 610 МБ при 18 МБ полезного содержимого; в августе 2026 история ветки схлопнута в один коммит. Артефакты старых прогонов при этом не терялись — с сайта они и так были недоступны.

Практический вывод: если ночной прогон упал и нужны его скриншоты — смотреть их надо до следующей ночи, дальше отчёт затрётся свежим.

## Codecov

Codecov показывает покрытие unit-тестами:

[codecov.io/gh/bon2362/book-club](https://codecov.io/gh/bon2362/book-club)

Текущая конфигурация:

- project target: 80%;
- patch target: 70%;
- CI не падает, если сам Codecov временно недоступен или upload завис: обязательный gate держат Jest coverage thresholds, lint, secret scan, typecheck и build.

## Playwright E2E

E2E работают в `NEXTAUTH_TEST_MODE=true`. Это включает тестовые endpoints, чтобы создавать пользователей и сессии без реального OAuth.

Playwright запускает E2E последовательно (`workers: 1`). Причина: matching-флоу опирается на единственную active session в `matching_sessions` (`matching_sessions_single_active_idx`), а `/matching` всегда читает именно её. Параллельные спеки могут удалить или заменить active session друг у друга, поэтому последовательный запуск — часть контракта стабильности E2E.

### Изоляция от прод-БД

E2E **никогда не пишут в продакшен Neon**. Изоляция держится на трёх слоях:

1. **Отдельная Neon-ветка `e2e`.** Создаётся как child branch от `production` в Neon Console. Connection string лежит в локальном `.env.test.local` (см. `.env.test.local.example`); файл в `.gitignore`, в репо не попадает.
2. **`playwright.config.ts`** грузит `.env.test.local` и пробрасывает `DATABASE_URL` + safety-маркеры (`PROD_DB_HOST_MARKER`, `E2E_REQUIRE_DB_MARKER`) в `webServer.env`, чтобы Next.js не использовал прод-БД из `.env.local`.
3. **Guard в `lib/test-mode.ts`**: `/api/test/*` возвращает 403, если `DATABASE_URL` содержит `PROD_DB_HOST_MARKER` или не содержит `E2E_REQUIRE_DB_MARKER`. Под production-рантаймом (`next start` на CI) guard по умолчанию выключен и включается только при одновременном выполнении трёх условий: `E2E_ALLOW_PRODUCTION_SERVER=true` **и** оба маркера (`E2E_REQUIRE_DB_MARKER`, `PROD_DB_HOST_MARKER`) заданы и корректны. Любое отсутствующее условие fail-closed. На реальном Vercel-проде ничего из этого не задано, поэтому тестовые endpoints там отключены несколькими независимыми проверками. Покрыто 14 unit-тестами в `lib/test-mode.test.ts` (включая 6 `[SEC]`-кейсов на production-рантайм).

### Фикстуры с автоматическим cleanup

Любая мутация — через фикстуру в `e2e/fixtures.ts` (`loginAsUser`, `loginAsAdmin`, `createIntroSection`, `createTestBook`, `createMatchingSession`). Книги, intro-секции и matching-сессии удаляются fixture teardown. E2E users не удаляются внутри отдельных тестов: они живут до global cleanup, чтобы session cookies других шагов не получали FK-разрыв к таблице `user`.

Global setup/teardown вызывает `/api/test/cleanup-users`: он удаляет E2E users, identities, feedback/notifications и E2E matching sessions (`E2E Matching %`, `E2E Admin Satisfaction %`) — но только записи **старше 2 часов**. Ветка `e2e` общая для CI nightly и локальных прогонов; age-gate не даёт одному прогону удалить живых пользователей другого посреди теста. Тесты не редактируют существующие записи; вместо этого создают свою сущность, проверяют, fixture/global cleanup удаляет.

Когда нужна новая сущность — добавь фикстуру, не пиши inline-cleanup в теле теста.

Ключевые сценарии:

- вход;
- Telegram auth;
- запись на книги;
- профиль;
- админка;
- каталог;
- темы;
- UI-состояния.

## Важное правило для будущих изменений

Если изменение затрагивает:

- форму;
- модалку;
- auth flow;
- сохранение состояния;
- условный рендер;
- CSS-позиционирование;
- админский workflow;

то нужен релевантный e2e-тест. Для сохранения состояния тест должен делать reload и проверять, что состояние осталось.

## Где смотреть результаты

| Что нужно | Где смотреть |
| --- | --- |
| Все проверки CI | GitHub Actions |
| E2E-отчет | GitHub Pages Allure |
| Unit coverage | Codecov |
| Последний deploy | Vercel или footer админки |
| Ошибка конкретного теста | Allure + Playwright trace |
