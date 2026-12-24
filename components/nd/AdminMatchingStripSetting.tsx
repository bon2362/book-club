'use client'

import { useEffect, useState } from 'react'
import { quietText } from './admin-matching-shared'

const endpoint = '/api/admin/matching/strip'

async function requestSetting(options?: RequestInit): Promise<boolean> {
  const response = await fetch(endpoint, options)
  if (!response.ok) throw new Error('Ошибка настройки матчинга')
  const { enabled } = await response.json()
  if (typeof enabled !== 'boolean') throw new Error('Некорректная настройка матчинга')
  return enabled
}

export default function AdminMatchingStripSetting() {
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    requestSetting({ signal: controller.signal }).then(setEnabled).catch(() => {
      if (!controller.signal.aborted) setError('Не удалось загрузить настройку. Обновите страницу.')
    })
    return () => controller.abort()
  }, [])

  async function save(next: boolean) {
    setSaving(true)
    setError('')
    try {
      setEnabled(await requestSetting({
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: next }),
      }))
    } catch {
      setError('Не удалось сохранить настройку. Попробуйте ещё раз.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div style={{ marginTop: '1rem' }}>
      <label className="inline-flex items-center gap-2 font-medium">
        <input type="checkbox" checked={enabled === true} disabled={enabled === null || saving}
          aria-describedby="matching-strip-hint" style={{ accentColor: 'var(--text)' }}
          onChange={event => save(event.target.checked)} />
        Показывать плашку «Идёт матчинг» на главной
      </label>
      <p id="matching-strip-hint" style={quietText}>
        Только для вошедших участников, пока открыт матчинг. Настройка действует на все сезоны.
      </p>
      {saving && <span role="status">Сохраняем…</span>}
      {error && <span role="alert" style={{ color: 'var(--accent)' }}>{error}</span>}
    </div>
  )
}
