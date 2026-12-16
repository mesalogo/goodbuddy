import {
  computerCapabilityIdSchema,
  type ComputerCapabilityId
} from '../../shared/capability-contracts'

export const computerCapabilityIds = computerCapabilityIdSchema.options
export type { ComputerCapabilityId }
export type ComputerCapabilityPlatform = 'win32' | 'darwin' | 'linux'
export type ComputerCapabilityArchitecture = 'x64' | 'arm64'
export type ComputerCapabilityImplementationKind = 'managed-browser-driver'

const PRODUCTION_IMPLEMENTATIONS: ReadonlySet<ComputerCapabilityImplementationKind> =
  new Set(['managed-browser-driver'])

export type ComputerCapabilityCatalogEntry = Readonly<{
  id: ComputerCapabilityId
  name: string
  description: string
  enabledByDefault: false
  implementationKind: ComputerCapabilityImplementationKind
  supportedTargets: readonly Readonly<{
    platform: ComputerCapabilityPlatform
    architectures: readonly ComputerCapabilityArchitecture[]
  }>[]
  riskSummary: string
  requiredDiagnostics: readonly string[]
}>

const ARCHITECTURES = Object.freeze(['x64', 'arm64'] as const)

export const computerCapabilityCatalog: readonly ComputerCapabilityCatalogEntry[] =
  Object.freeze([
    Object.freeze({
      id: 'host-browser-control',
      name: '内置浏览器',
      description:
        '使用 GoodBuddy 内置的临时隔离浏览器执行网页操作，不会控制客户端已安装的浏览器。',
      enabledByDefault: false,
      implementationKind: 'managed-browser-driver',
      supportedTargets: Object.freeze([
        Object.freeze({
          platform: 'win32',
          architectures: ARCHITECTURES
        }),
        Object.freeze({
          platform: 'darwin',
          architectures: ARCHITECTURES
        }),
        Object.freeze({
          platform: 'linux',
          architectures: ARCHITECTURES
        })
      ]),
      riskSummary:
        '总开关关闭时不会向任何 Runtime 提供浏览器工具，但不影响你在浏览器工作栏中手动操作；开启后，已分配的 Runtime 可直接读取网页并操作网站。',
      requiredDiagnostics: Object.freeze([
        'browser-executable',
        'managed-profile-root'
      ])
    })
  ] satisfies ComputerCapabilityCatalogEntry[])

export function getComputerCapability(
  id: ComputerCapabilityId
): ComputerCapabilityCatalogEntry {
  const capability = computerCapabilityCatalog.find((entry) => entry.id === id)
  if (!capability) {
    throw new Error(`Unknown computer capability: ${id}`)
  }
  return capability
}

export function isComputerCapabilitySupported(
  capability: ComputerCapabilityCatalogEntry,
  platform: NodeJS.Platform,
  architecture: string,
  availableImplementations: ReadonlySet<ComputerCapabilityImplementationKind> =
    PRODUCTION_IMPLEMENTATIONS
): boolean {
  return (
    availableImplementations.has(capability.implementationKind) &&
    capability.supportedTargets.some(
      (target) =>
        target.platform === platform &&
        target.architectures.some((candidate) => candidate === architecture)
    )
  )
}
