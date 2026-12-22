import { describe, expect, it } from 'vitest'
import {
  deepSeekHarnessCompactionPluginConfig,
  deepSeekHarnessContextCompactionSchema,
  resolveDeepSeekHarnessContextCompaction
} from './deepseek-harness-control-protocol'

describe('DeepSeek Harness context compaction policy', () => {
  it('uses the shared trigger against an undeclared 1M window', () => {
    const policy = resolveDeepSeekHarnessContextCompaction({
      enabled: true,
      triggerTokens: 200_000,
      recentRawTokens: 32_000
    })
    expect(policy).toEqual({
      auto: true,
      contextWindowTokens: 1_000_000,
      thresholdTokens: 200_000,
      retainTokens: 32_000,
      summaryMaxTokens: 8_192
    })
    expect(deepSeekHarnessContextCompactionSchema.parse(policy)).toEqual(policy)
    expect(deepSeekHarnessCompactionPluginConfig(policy)).toEqual({
      auto: true,
      thresholdRatio: 0.2,
      headroomTokens: 0,
      retainTokens: 32_000,
      maxTokens: 8_192
    })
  })

  it('caps the line by a small declared window and keeps retention below it', () => {
    const policy = resolveDeepSeekHarnessContextCompaction({
      enabled: false,
      triggerTokens: 200_000,
      recentRawTokens: 32_000,
      contextWindowTokens: 32_000,
      maximumOutputTokens: 8_000
    })
    expect(policy).toEqual({
      auto: false,
      contextWindowTokens: 32_000,
      thresholdTokens: 20_000,
      retainTokens: 10_000,
      summaryMaxTokens: 8_000
    })
    expect(deepSeekHarnessCompactionPluginConfig(policy).thresholdRatio)
      .toBeCloseTo(0.625)
  })

  it('extends an undeclared window past a trigger above 1M', () => {
    expect(resolveDeepSeekHarnessContextCompaction({
      enabled: true,
      triggerTokens: 1_500_000,
      recentRawTokens: 32_000
    })).toMatchObject({
      contextWindowTokens: 1_500_000,
      thresholdTokens: 1_500_000
    })
  })

  it('rejects retention at or above the threshold', () => {
    expect(deepSeekHarnessContextCompactionSchema.safeParse({
      auto: true,
      contextWindowTokens: 100_000,
      thresholdTokens: 50_000,
      retainTokens: 50_000,
      summaryMaxTokens: 8_192
    }).success).toBe(false)
  })
})
