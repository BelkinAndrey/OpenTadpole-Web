import test, { afterEach } from 'node:test'
import assert from 'node:assert/strict'
import english from '../src/en.json' with { type: 'json' }
import { displayName, errorText, geneCount, language, networkCounts, setLanguage, subscribe, t } from '../src/i18n.js'
import { modes } from '../src/sim/fields.js'
import { createTopology } from '../src/neural/anatomy.js'
import { createForager } from '../src/neural/example.js'
import { examples } from '../src/genetics/examples.js'
import { axonFields, cellFields, groupFields, kinds, polarities, targets, synthesize } from '../src/genetics/genome.js'

afterEach(() => setLanguage('en'))

test('English is the default even without browser storage, and changes notify views once', () => {
  assert.equal(language(), 'en')
  assert.equal(t('Симуляция'), 'Simulation')
  const changes = []
  const unsubscribe = subscribe(() => changes.push(language()))
  setLanguage('ru')
  setLanguage('ru')
  assert.equal(t('Симуляция'), 'Симуляция')
  assert.equal(t('Порт · {0}', 'A'), 'Порт · A')
  setLanguage('unknown')
  unsubscribe()
  assert.equal(t('Порт · {0}', 'A'), 'Port · A')
  assert.deepEqual(changes, ['ru','en'])
})

test('English covers the dynamic simulation and genetics controls and preserves placeholders', () => {
  const labels = [
    ...modes.flatMap(m => [m.name, m.low, m.high]),
    ...[kinds, polarities, targets].flatMap(Object.values),
    ...[cellFields, groupFields, axonFields].flatMap(schema => Object.values(schema).map(([label]) => label)),
  ]
  for (const label of labels) assert.doesNotMatch(t(label), /[а-яё]/i)
  const slots = text => (text.match(/\{\d+\}/g) || []).sort()
  for (const [original, translation] of Object.entries(english)) {
    assert.ok(translation.trim(), original)
    assert.doesNotMatch(translation, /[а-яё]/i)
    assert.deepEqual(slots(translation), slots(original), original)
  }
})

test('built-in names change for display without rewriting the genome or circuit', () => {
  const genomes = examples()
  const circuits = [createTopology(), createForager(), ...genomes.map(g => synthesize(g).net)]
  const original = JSON.stringify([genomes, circuits])
  const names = [
    ...genomes.flatMap(g => [g.name, ...g.genes.map(gene => gene.label)]),
    ...circuits.flatMap(net => [...net.neurons, ...net.ganglia, ...net.groups].map(n => n.label)),
  ]
  for (const name of names) assert.doesNotMatch(displayName(name), /[а-яё]/i)
  assert.equal(displayName('Мышца 8 П'), 'Muscle 8 R')
  assert.equal(displayName('Ритм · копия (2)'), 'Rhythm · copy (2)')
  assert.equal(displayName('Тестовый геном'), 'Тестовый геном')
  assert.equal(displayName('Пауза'), 'Пауза')
  setLanguage('ru')
  for (const name of names) assert.equal(displayName(name), name)
  assert.equal(JSON.stringify([genomes, circuits]), original)
})

test('counts and validation errors follow the current language', () => {
  const net = { neurons: [1,2], synapses: [1], ganglia: [1] }
  assert.equal(networkCounts(net), '2 neurons · 1 synapse · 1 ganglion')
  assert.equal(geneCount(21), '21 genes')
  const error = 'Ошибка импорта. Проверьте поле «Порог»'
  assert.equal(errorText(error), 'Import failed. Check the “Threshold” field')
  assert.equal(errorText('Ожидается число от -1 до 2'), 'Expected a number from -1 to 2')
  setLanguage('ru')
  assert.equal(errorText(error), error)
  assert.deepEqual([1, 2, 5, 21].map(geneCount), ['1 ген','2 гена','5 генов','21 ген'])
  assert.equal(networkCounts(net), '2 нейр. · 1 связ. · 1 гангл.')
})
