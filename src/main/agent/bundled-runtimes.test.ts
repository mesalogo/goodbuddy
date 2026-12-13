import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { resolveBundledRuntimePaths } from './bundled-runtimes'

describe('bundled runtime paths', () => {
  it('resolves development runtimes from fixed npm packages', () => {
    const paths = resolveBundledRuntimePaths({
      appPath: join('workspace', 'app'),
      resourcesPath: join('electron', 'resources'),
      packaged: false,
      platform: 'linux',
      arch: 'x64'
    })

    expect(paths).toEqual({
      opencode: join(
        'workspace',
        'app',
        'node_modules',
        'opencode-ai',
        'bin',
        'opencode.exe'
      ),
      ripgrep: join(
        'workspace',
        'app',
        'node_modules',
        '@vscode',
        'ripgrep-linux-x64',
        'bin',
        'rg'
      ),
      continue: join(
        'workspace',
        'app',
        'node_modules',
        '@continuedev',
        'cli',
        'dist',
        'cn.js'
      ),
      deepseekHarness: join(
        'workspace',
        'app',
        'out',
        'main',
        'deepseek-harness-host-bootstrap.js'
      ),
      piHost: join('workspace', 'app', 'out', 'main', 'pi-host-bootstrap.js')
    })
  })

  it('resolves packaged runtimes outside the application archive', () => {
    const paths = resolveBundledRuntimePaths({
      appPath: join('installed', 'app.asar'),
      resourcesPath: join('installed', 'resources'),
      packaged: true,
      platform: 'win32'
    })

    expect(paths).toEqual({
      opencode: join(
        'installed',
        'resources',
        'runtimes',
        'opencode',
        'opencode.exe'
      ),
      opencodeConfig: join(
        'installed',
        'resources',
        'runtimes',
        'opencode-config'
      ),
      ripgrep: join(
        'installed',
        'resources',
        'runtimes',
        'opencode',
        'rg.exe'
      ),
      continue: join(
        'installed',
        'resources',
        'runtimes',
        'continue',
        'dist',
        'cn.js'
      ),
      deepseekHarness: join(
        'installed',
        'resources',
        'app.asar.unpacked',
        'out',
        'main',
        'deepseek-harness-host-bootstrap.js'
      ),
      // Started as a UtilityProcess, so it must live outside app.asar like the DSH Host.
      piHost: join('installed', 'resources', 'app.asar.unpacked', 'out', 'main', 'pi-host-bootstrap.js')
    })
  })
})
