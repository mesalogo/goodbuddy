// @vitest-environment node
import { spawnSync } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { ApplicationSettingsStore } from '../application-settings-store'
import { resolveBundledRuntimePaths } from '../agent/bundled-runtimes'
import { buildExplicitProfileRuntimeEnvironment, buildLaunchUserEnvironment } from '../agent/process-environment'
import { LocalToolEnvironmentService } from './local-tool-environment-service'
import { launchEnvironmentKey } from './launch-environment-provider'
import spawn from 'cross-spawn'
import { afterEach, expect, it } from 'vitest'
import { createLocalToolEnvironment, resolveLocalTool } from './local-tool-environment'

const roots: string[] = []

it('saves private rules, invalidates reuse without PATH changes and runs bundled rg offline', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gb-env-'))
  roots.push(root)
  const file = join(root, 'settings.json')
  const cipher = { isAvailable: () => true, encrypt: (value: string) => Buffer.from(value), decrypt: (value: Buffer) => value.toString() }
  const store = new ApplicationSettingsStore(file, cipher)
  const bin = dirname(resolveBundledRuntimePaths({ packaged: false, appPath: process.cwd(), resourcesPath: '' }).ripgrep)
  const service = new LocalToolEnvironmentService({
    settingsStore: store, ripgrepDirectory: bin, binDirectory: join(root, 'bin'),
    managedPythonRoot: join(root, 'python'), pythonArtifactCatalogPath: join(process.cwd(), 'resources/tool-environment/managed-python-artifacts.json'),
    packagedNpmCliPath: join(root, 'npm.js'), packagedNpxCliPath: join(root, 'npx.js'),
    selectExecutable: async () => undefined, electronExecutablePath: process.execPath,
    baseEnvironment: { PATH: root, JAVA_HOME: 'jdk', GH_TOKEN: 'old', PRIVATE_TEST: 'hidden', GOODBUDDY_INTERNAL: 'internal', NODE_OPTIONS: 'unsafe', SystemRoot: process.env.SystemRoot }
  })
  await service.initialize()
  const provider = service.launchEnvironmentProvider
  const initial = buildLaunchUserEnvironment(provider)
  expect(initial.GH_TOKEN).toBeUndefined()
  expect(initial.JAVA_HOME).toBe('jdk')
  const settings = { ...(await service.getSnapshot()).settings,
    environmentVariables: `# tools\nGH_TOKEN=custom=value\nJAVA_BIN=\${JAVA_HOME}/bin\nPATH=\${JAVA_BIN}${delimiter}\${PATH}\nCOPY=\${PRIVATE_TEST}\${GOODBUDDY_INTERNAL}`,
    environmentBlacklist: '# exclude\nprivate_*\n*_TOKEN' }
  await service.updateSettings(settings)
  const key = launchEnvironmentKey(provider)
  const env = buildExplicitProfileRuntimeEnvironment({}, undefined, {}, provider)
  expect(env).toMatchObject({ JAVA_BIN: 'jdk/bin', GH_TOKEN: 'custom=value', COPY: '' })
  expect(env.NODE_OPTIONS).toBeUndefined()
  expect(env.PRIVATE_TEST).toBeUndefined()
  expect(env.PATH?.split(delimiter)[0]).toBe(bin)
  expect(env.PATH?.split(delimiter)).toContain('jdk/bin')
  const result = spawnSync('rg', ['--version'], { env, encoding: 'utf8', windowsHide: true })
  expect(result.stdout).toMatch(/^ripgrep /u)
  expect(await new ApplicationSettingsStore(file, cipher).getLocalToolSettings()).toEqual(settings)
  expect(await readFile(file, 'utf8')).not.toContain('custom=value')
  expect(JSON.stringify(await store.get())).not.toContain('custom=value')
  await service.updateSettings({ ...settings, environmentVariables: settings.environmentVariables + '\nFOO=bar' })
  expect(launchEnvironmentKey(provider)).not.toEqual(key)
  expect(buildLaunchUserEnvironment(provider)).toMatchObject({ PATH: env.PATH, FOO: 'bar' })
  expect(env.FOO).toBeUndefined()
  await service.dispose()
}, 30000)
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

/**
 * Runs the real wrappers through the operating system's PATH lookup. The
 * current Node.js stands in for the Electron binary because both honor
 * ELECTRON_RUN_AS_NODE harmlessly.
 */
it('falls back to the built-in node only when PATH has none', async () => {
  const root = await mkdtemp(join(tmpdir(), 'goodbuddy-real-tools-'))
  roots.push(root)
  const systemRoot = process.env.SystemRoot ?? process.env.SYSTEMROOT
  const minimalPath =
    process.platform === 'win32' ? join(systemRoot!, 'System32') : '/usr/bin:/bin'
  const base: NodeJS.ProcessEnv = {
    ...(process.platform === 'win32'
      ? {
          SystemRoot: systemRoot,
          COMSPEC: join(systemRoot!, 'System32', 'cmd.exe'),
          PATHEXT: '.COM;.EXE;.BAT;.CMD'
        }
      : {}),
    PATH: minimalPath
  }
  const hasSystemNode =
    spawnSync(process.platform === 'win32' ? 'where' : 'which', ['node'], {
      env: base,
      windowsHide: true
    }).status === 0
  const environment = await createLocalToolEnvironment(
    {
      binDirectory: join(root, 'bin'),
      nodeSelection: { source: 'auto' },
      pythonSelection: { source: 'auto' },
      packagedNpmCliPath: join(root, 'absent-npm-cli.js'),
      packagedNpxCliPath: join(root, 'absent-npx-cli.js'),
      baseEnvironment: base
    },
    { electronExecutablePath: process.execPath }
  )
  const result = spawn.sync('node', ['-p', 'process.execPath'], {
    env: { ...base, ...environment.environment },
    encoding: 'utf8',
    timeout: 10_000,
    windowsHide: true
  })
  expect(result.status, result.stderr).toBe(0)
  const resolved = await resolveLocalTool('node', environment, base)
  expect(resolved?.origin).toBe(hasSystemNode ? 'system' : 'managed')
  if (!hasSystemNode) {
    expect(result.stdout.trim().toLowerCase()).toBe(process.execPath.toLowerCase())
  }
}, 30_000)
