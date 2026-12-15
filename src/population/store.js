// Store large cohorts independently of the localStorage budget for the
// user's live connectome. Only completed trials are durable.
export function openPopulation() {
  return new Promise((resolve,reject)=>{
    const request = indexedDB.open('opentadpole.population',1)
    request.onupgradeneeded = () => request.result.createObjectStore('cohort')
    request.onerror = () => reject(request.error)
    request.onsuccess = () => resolve(request.result)
  })
}
export function loadPopulation(db) {
  return new Promise((resolve,reject)=>{
    const request = db.transaction('cohort').objectStore('cohort').get('current')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}
export function savePopulation(db,pool) {
  return new Promise((resolve,reject)=>{
    const tx = db.transaction('cohort','readwrite')
    tx.objectStore('cohort').put(pool,'current')
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error)
  })
}
