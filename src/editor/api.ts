import { errorText } from '../i18n.js'
import { command, join, observe, persist } from '../client.js'
import { addGanglion, connectGanglia, arrange } from '../neural/topology.js'
import type { Topology } from './types'

type Project = { topology: Topology; revision: number; bindings: Record<string, string> }
type State = { session: number; version: number; inputs: Record<string, number>; tension: Record<string, number>;
  activity: { ids: string[]; counts: number[]; v: number[]; exc: number[]; inh: number[]; sampled: boolean } }

export class Connection extends EventTarget {
  project!: Project
  state?: State
  async refresh() {
    this.project = (await observe('project')).project
    persist(this.project)
    this.dispatchEvent(new Event('project'))
  }
  async init() {
    this.project = (await join()).project
    this.dispatchEvent(new Event('project'))
  }
  async command(action: string, data: any = {}, _refresh = true) {
    if (action === 'inject') return command('inject', data)
    const net = action === 'topology' ? data : structuredClone(this.project.topology)
    const before = this.project.topology.synapses.length
    if (action === 'ganglion') addGanglion(net, data)
    if (action === 'connect_ganglia') {
      connectGanglia(net, data)
      if (before === net.synapses.length) {
        toast('Нет новых пар, подходящих под условия')
        return { added_synapses: 0 }
      }
    }
    if (action === 'layout') arrange(net)
    if (!['topology','ganglion','connect_ganglia','layout'].includes(action))
      throw new Error('Неизвестная команда редактора')
    try {
      const result = await command('topology', { topology: net, revision: this.project.revision })
      this.project = result.project
      this.dispatchEvent(new Event('project'))
      return { added_synapses: net.synapses.length - before }
    } catch (e) {
      await this.refresh()
      throw e
    }
  }
}

export function escape(s: unknown) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[c]!)
}
export function uid(prefix: string) {
  return prefix + '_' + crypto.getRandomValues(new Uint32Array(2)).join('')
}
export function download(name: string, content: string, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
export function toast(message: string) {
  const el = document.getElementById('toast')!
  el.textContent = errorText(message)
  el.classList.add('show')
  clearTimeout(Number(el.dataset.timer))
  el.dataset.timer = String(setTimeout(() => el.classList.remove('show'), 4200))
}
export function handle(p: Promise<unknown>) {
  void p.catch(e => toast(e.message))
}
