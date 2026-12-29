import { parentPort, workerData } from 'node:worker_threads'
import { downloadRuntimePackage, type RuntimeDownloadJob } from './marketplace/runtime-download'

void downloadRuntimePackage(workerData as RuntimeDownloadJob, (progress) => parentPort!.postMessage({ progress })).then(
  () => parentPort!.postMessage({ done: true }),
  (error: unknown) => parentPort!.postMessage({ error: error instanceof Error ? error.message : String(error) })
)
