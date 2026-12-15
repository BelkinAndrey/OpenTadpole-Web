import { t } from './i18n.js'
import React from 'react'
import { limits } from './sim/settings.js'

const { min, max, step } = limits.tempo
const speeds = Array.from({ length: 1 + (max - min) / step }, (_, i) => min + i * step)

export default function TempoSelect({ value, change }) {
  return <select aria-label={t('Темп симуляции')} title={t('Темп симуляции')} value={value}
    onChange={e => change(Number(e.target.value))}>
    {speeds.map(n => <option key={n} value={n}>{n}×</option>)}
  </select>
}
