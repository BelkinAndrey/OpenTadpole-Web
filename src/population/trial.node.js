import { parentPort, workerData } from 'node:worker_threads'
import { runTrial } from './trial.js'
runTrial(workerData, message => parentPort.postMessage(message))
