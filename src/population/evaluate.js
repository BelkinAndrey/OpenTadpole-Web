import { trialStream } from '../client.js'

function inBrowser(data, signal, progress) {
  return new Promise((resolve,reject)=>{
    const worker = new Worker(new URL('./trial.worker.js', import.meta.url), {type:'module'})
    const stop = error => {
      signal.removeEventListener('abort',cancel)
      worker.terminate()
      if (error) reject(error)
    }
    const cancel = () => stop(signal.reason)
    signal.addEventListener('abort',cancel,{once:true})
    if (signal.aborted) return cancel()
    worker.onerror = event => stop(Error(event.message || 'Ошибка запуска испытания'))
    worker.onmessage = ({data})=>{
      if (data.error) return stop(Error(data.error))
      if (data.done) { stop(); resolve(data) }
      else progress(data)
    }
    worker.postMessage(data)
  })
}

export async function evaluate(data, signal, progress) {
  const stream = await trialStream(data,signal)
  if (!stream) return inBrowser(data,signal,progress)
  const reader = stream.getReader(), decoder = new TextDecoder()
  let text = ''
  try {
    while (true) {
      const {value,done} = await reader.read()
      if (done) throw Error('Связь с испытанием потеряна')
      text += decoder.decode(value,{stream:true})
      const lines = text.split('\n')
      text = lines.pop()
      for (const line of lines) {
        const sample = JSON.parse(line)
        if (sample.error) throw Error(sample.error)
        if (sample.done) return sample
        progress(sample)
      }
    }
  } finally { reader.cancel().catch(()=>{}) }
}
