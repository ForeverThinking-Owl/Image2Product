import {workerData,parentPort} from 'node:worker_threads'
import {dispatch} from './dispatch.mjs'

parentPort.postMessage(dispatch('i2p_compute',workerData))
