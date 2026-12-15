import { t, errorText } from './i18n.js'
import React, { useState } from 'react'
import { Fish, Undo2 } from 'lucide-react'
import { command, observe } from './client.js'
import { createForager } from './neural/example.js'
import { createTopology } from './neural/anatomy.js'

const backupKey = 'opentadpole.beforeForager'
export default function ExampleButton({ active, compact = false }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function switchNetwork() {
    setBusy(true)
    setError('')
    try {
      const { project, settings, example } = await observe('project')
      if (example !== active) return
      let topology, manual = false
      if (example) {
        const previous = JSON.parse(localStorage.getItem(backupKey))
        topology = previous?.topology ?? createTopology()
        manual = previous?.manual ?? false
      } else {
        // Keep a separate copy even when the example is edited or reloaded.
        localStorage.setItem(backupKey, JSON.stringify({ topology: project.topology, manual: settings.manual }))
        topology = createForager()
      }
      await command('topology', { topology, revision: project.revision })
      if (settings.manual !== manual) await command('settings', { manual })
    } catch (e) {
      setError(e.name === 'QuotaExceededError' ? 'Не хватает места для копии сети в браузере.' : e.message)
    } finally { setBusy(false) }
  }
  const title = active ? t('Вернуть предыдущую сеть') : t('Открыть пример «Поиск пищи» и включить управление сетью')
  const Icon = active ? Undo2 : Fish
  return <>
    <button className="example-button" type="button" disabled={busy || active === undefined}
      aria-label={title} title={title} onClick={switchNetwork}>
      <Icon size={16} /><span>{active ? t('Моя сеть') : compact ? t('Пример') : t('Пример · Поиск пищи')}</span>
    </button>
    {error && <button className="example-error" onClick={()=>setError('')} role="alert">{errorText(error)} ×</button>}
  </>
}
