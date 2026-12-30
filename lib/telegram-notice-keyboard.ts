import type { TelegramReplyMarkup } from '@/lib/telegram-bot'

export const NOTICE_CALLBACK_PREFIX = 'signup-notices:'
// Адрес постоянный: Telegram не принимает в кнопках ссылки на localhost.
const MATCHING_PAGE_URL = 'https://www.slowreading.club/matching'

/** Кнопки под сообщением об открытой записи: переход на сайт и отключение таких сообщений. */
export function signupNoticeKeyboard(optedOut: boolean): TelegramReplyMarkup {
  return { inline_keyboard: [
    [{ text: 'Перейти к записи', url: MATCHING_PAGE_URL }],
    [optedOut
      ? { text: 'Снова присылать', callback_data: `${NOTICE_CALLBACK_PREFIX}on` }
      : { text: 'Больше не присылать', callback_data: `${NOTICE_CALLBACK_PREFIX}off` }],
  ] }
}
