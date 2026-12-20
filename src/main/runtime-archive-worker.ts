import { parentPort, workerData } from 'node:worker_threads'
import { extractRuntimeArchive } from './marketplace/runtime-archive-extract'
import type { RuntimeArchiveExtraction } from './marketplace/runtime-archive'

void extractRuntimeArchive(workerData as RuntimeArchiveExtraction).then(
  () => parentPort!.postMessage({ done: true }),
  (error: unknown) => parentPort!.postMessage({ error: error instanceof Error ? error.message : String(error) })
)
