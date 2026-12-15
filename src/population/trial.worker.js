import { runTrial } from './trial.js'
self.onmessage = ({ data }) => runTrial(data, message => self.postMessage(message))
