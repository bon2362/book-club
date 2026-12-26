-- Участники, которые отключили личные сообщения бота об открытой записи (#654).
-- Строка есть — не писать; строки нет — писать. Пока таблицы нет, бот таких
-- сообщений не отправляет никому.
CREATE TABLE IF NOT EXISTS "telegram_notice_optouts" (
  "user_id" text PRIMARY KEY REFERENCES "user"("id") ON DELETE CASCADE,
  "created_at" timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TRIGGER audit_telegram_notice_optouts AFTER INSERT OR UPDATE OR DELETE ON "telegram_notice_optouts" FOR EACH ROW EXECUTE FUNCTION audit_capture();
