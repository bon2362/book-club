/** Отдельная функция, чтобы в тестах подменять перезагрузку: `window.location` в jsdom не подменить. */
export function reloadPage(): void {
  window.location.reload()
}
