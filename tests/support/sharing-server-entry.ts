// Runs under tsx with the ShareServer checkout as the working directory.
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

// The isolated test server enables every licensed feature, as ShareServer's own in-process
// tests do (createApp's default license); offline license verification is not under test here.
const root = process.cwd()
const load = (path: string) => import(pathToFileURL(join(root, path)).href)
const { createApp } = await load('server/src/app.ts')
const { AuthService } = await load('server/src/auth/auth.ts')
const { acquireWriterLock, initializeDatabase } = await load('server/src/core/database.ts')
const { serve } = await import(pathToFileURL(createRequire(join(root, 'package.json')).resolve('@hono/node-server')).href)
const auth = new AuthService()
const app = createApp(undefined, undefined, undefined, auth)
await initializeDatabase()
await acquireWriterLock()
await auth.initialize()
const hostname = process.env.SHARESERVER_HOST ?? '127.0.0.1'
serve({ fetch: app.fetch, port: Number(process.env.SHARESERVER_PORT), hostname }, (info: { port: number }) => {
  console.log(`Test ShareServer listening on http://${hostname}:${info.port}`)
})
