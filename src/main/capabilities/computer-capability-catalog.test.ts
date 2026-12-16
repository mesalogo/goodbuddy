import { describe, expect, it } from 'vitest'
import {
  computerCapabilityCatalog,
  getComputerCapability,
  isComputerCapabilitySupported
} from './computer-capability-catalog'

describe('computer capability catalog', () => {
  it('defines immutable, disabled curated capabilities without launch overrides', () => {
    expect(computerCapabilityCatalog.map(({ id }) => id)).toEqual([
      'host-browser-control'
    ])
    for (const capability of computerCapabilityCatalog) {
      expect(capability.enabledByDefault).toBe(false)
      expect(capability.requiredDiagnostics.length).toBeGreaterThan(0)
      expect(capability).not.toHaveProperty('executable')
      expect(capability).not.toHaveProperty('args')
      expect(capability).not.toHaveProperty('env')
    }
    expect(Object.isFrozen(computerCapabilityCatalog)).toBe(true)
  })

  it('rejects unsupported platform and architecture combinations', () => {
    const browser = getComputerCapability('host-browser-control')

    expect(isComputerCapabilitySupported(browser, 'win32', 'x64')).toBe(true)
    expect(isComputerCapabilitySupported(browser, 'linux', 'arm64')).toBe(true)
    expect(isComputerCapabilitySupported(browser, 'win32', 'ia32')).toBe(false)
    expect(isComputerCapabilitySupported(browser, 'freebsd', 'x64')).toBe(false)
    expect(isComputerCapabilitySupported(browser, 'win32', 'x64', new Set())).toBe(false)
    expect(browser.name).toBe('内置浏览器')
    expect(browser.description).toContain('不会控制客户端已安装的浏览器')
    expect(browser.riskSummary).toContain('已分配的 Runtime 可直接读取网页并操作网站')
  })
})
