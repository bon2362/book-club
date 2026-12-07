# Профиль пользователя

## Что делает
Авторизованные пользователи могут просматривать и редактировать профиль через выдвигающийся drawer. В drawer три вкладки: личные данные (имя, контакты), приоритеты книг (drag-to-rank) и языковые предпочтения.

## Как работает
- **ProfileDrawer** — client component (`components/nd/ProfileDrawer.tsx`); открывается кликом по аватарке в header
- **ContactsForm** — автоматически открывается для авторизованных пользователей без данных профиля (`isLoggedIn && !currentUser && !savedUser`); собирает имя и контактную информацию, пишет напрямую в `users.name` и `users.contacts`
- **Данные профиля** — пользовательские поля живут в таблице `users`: `name`, `contacts`, `languages`, `image`, `contact_email`. Поле `contacts` является тем Telegram/contact, который пользователь хочет показывать в профиле и админке. Технические auth-данные живут отдельно в `user_identities`; `user_identities.telegram_username` нужен для Telegram identity/auth и не показывается на сайте.
- **Приоритеты книг** — таблица `book_priorities` (`userId`, `bookId`, `rank`, `rankSource`, `updatedAt`); обновляется через `POST /api/priorities`; название для UI берётся join-ом из `books.title`; отображается как числа ранга рядом с книгами. Инвариант: у каждой `signup_books` строки с `personal_status IS NULL` всегда есть соответствующая строка `book_priorities` — записанная книга всегда участвует в матчинге, чисел-заглушек `—` больше нет. `rank_source` (`'auto' | 'manual'`) различает автоматически присвоенный ранг (добавление книги, возврат из «Читаю»/«Прочитал:а») от явной ручной пересортировки; подробности — `docs/features/matching.md#обязательные-ранги-rank_source`.
- **Удаление книги** — `POST /api/signup` проверяет ограничения только открытой сессии пользователя; закрытые сессии остаются историей. При ошибке сохранения личный список восстанавливает прежние порядок и ранги. Быстрые изменения объединяются; пока список сохраняется, показывается индикатор, а при закрытии или перезагрузке страницы браузер предупреждает о незавершённом сохранении.
- **Баннер приоритета** — над секцией «Хочу читать» (пока `!prioritiesSet`, `components/nd/ProfileDrawer.tsx`) показывает мягкую формулировку: «Порядок = твой приоритет: книги идут в порядке добавления. Перетащи их так, чтобы сверху были те, что хочется прочитать сильнее — если хочешь уточнить». Явный drag-реордер помечает выставленные ранги `rank_source='manual'` и переключает `users.priorities_set=true`
- **Языки** — `users.languages` (JSON-массив), редактируется через `/api/profile`
- **Фидбек** — `FeedbackForm` отправляет в `POST /api/feedback`, который и шлёт письмо админу через Resend, и сохраняет запись в таблицу `feedback` (`user_id` nullable — анонимные допустимы)
- **Выход** — доступен из drawer; вызывает `signOut()` из NextAuth
- **Удаление аккаунта** — `DELETE /api/profile` через `db.delete(users)` каскадом удаляет всё связанное (`user_identities`, `book_priorities`, `book_submissions`, `signup_books`); поле `feedback.user_id` обнуляется (`onDelete: 'set null'`), записи остаются

## Ключевые файлы
- `components/nd/ProfileDrawer.tsx` — оболочка drawer (вкладки, открытие/закрытие)
- `components/nd/ContactsForm.tsx` — форма имени и контактов (автооткрытие для новых пользователей)
- `components/nd/FeedbackForm.tsx` — форма обратной связи
- `app/api/profile/route.ts` — GET/PATCH данных профиля пользователя
- `app/api/priorities/route.ts` — GET/POST ранжирования книг
- `app/api/feedback/route.ts` — приём фидбека (email + БД)
- `lib/db/schema.ts` — таблицы `users` (профиль и contacts), `user_identities` (способы входа), `book_priorities`, `signup_books`, `feedback`
