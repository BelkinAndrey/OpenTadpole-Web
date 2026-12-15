import english from './en.json' with { type: 'json' }

const languageKey = 'opentadpole.language'
const normalize = value => value === 'ru' ? 'ru' : 'en'
function initialLanguage() {
  try { return normalize(globalThis.localStorage?.getItem(languageKey)) }
  catch { return 'en' }
}
let current = initialLanguage()
const listeners = new Set()
export const language = () => current
export function subscribe(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
function update(value) {
  const next = normalize(value)
  if (next === current) return
  current = next
  for (const listener of listeners) listener()
}
export function setLanguage(value) {
  update(value)
  try { globalThis.localStorage?.setItem(languageKey,current) } catch { /* use the choice for this tab */ }
}
if (typeof window !== 'undefined') window.addEventListener('storage', e=>{
  if (e.key===languageKey || e.key===null) update(e.newValue)
})

// Keep the existing Russian strings as stable keys, including editor templates.
export function t(text, ...args) {
  const message = current==='en' && Object.hasOwn(english,text) ? english[text] : text
  return args.length ? message.replace(/\{(\d+)\}/g, (_, i) => String(args[+i])) : message
}

const plurals = new Intl.PluralRules('ru')
export function geneCount(n) {
  const word = { one:'ген', few:'гена', many:'генов' }[plurals.select(n)]
  return n+' '+(current==='ru' ? word : n===1 ? 'gene' : 'genes')
}

export function networkCounts(net) {
  const cells = net?.neurons.length ?? 0
  const edges = net?.synapses.length ?? 0
  const groups = net?.ganglia.length ?? 0
  if (current==='ru') return `${cells} нейр. · ${edges} связ. · ${groups} гангл.`
  return [cells+(cells===1?' neuron':' neurons'), edges+(edges===1?' synapse':' synapses'),
    groups+(groups===1?' ganglion':' ganglia')].join(' · ')
}

// Localize the generated vocabulary only at display time. Coordinates, IDs,
// serialized labels and user-entered names do not depend on the active locale.
const names = new Set(['Ритм','Нос','Голод','Усталость','Отдых','Зажат','Торможение',
  'Ритм плавания','Ритм и касание','Поиск пищи','Новый геном','Без названия',
  'Ганглий','Нейрон','Функциональная группа'])
export function displayName(value) {
  if (typeof value !== 'string' || current==='ru') return value
  if (names.has(value)) return t(value)
  const sides = value.match(/^(Пища|Угроза|Кожа|Изгиб|Мышца|Ритм|Волна|Поиск|Уход|Касание|Поворот|Выход|Назад|Усиление|Разворот|Рефлекс)( \d+)? ([ЛП])$/)
  if (sides) return (sides[1]==='Поворот' ? 'Turn' : t(sides[1]))+(sides[2] || '')+' '+t(sides[3])
  const numbered = value.match(/^(.*)( \(\d+\))$/)
  if (numbered) return displayName(numbered[1])+numbered[2]
  if (value.endsWith(' · копия')) return displayName(value.slice(0,-' · копия'.length))+' '+t('· копия')
  const specimen = value.match(/^(№\d+ · )(.+)$/)
  if (specimen) return specimen[1]+displayName(specimen[2])
  if (/^Потомок №\d+ × №\d+$/.test(value)) return value.replace('Потомок №',t('Потомок №')).replace('× №','× #')
  if (value.includes(' × ')) return value.split(' × ').map(displayName).join(' × ')
  return value
}

export function errorText(message) {
  if (!message || current==='ru') return message
  if (message.startsWith('Ошибка импорта. ')) return t('Ошибка импорта.')+' '+errorText(message.slice('Ошибка импорта. '.length))
  let match = message.match(/^Проверьте поле «(.+)»$/)
  if (match) return t('Проверьте поле «{0}»',t(match[1]))
  match = message.match(/^Ожидается число от (.+) до (.+)$/)
  if (match) return t('Ожидается число от {0} до {1}',match[1],match[2])
  match = message.match(/^В популяции помещается до (\d+) особей$/)
  if (match) return t('В популяции помещается до {0} особей',match[1])
  for (const prefix of ['Конфликт канала','Не найден раздел','Закреплённый нейрон должен остаться на месте ·',
    'Знак связи противоречит полярности нейрона']) {
    if (message.startsWith(prefix+' ')) return t(prefix)+message.slice(prefix.length)
  }
  return t(message)
}
