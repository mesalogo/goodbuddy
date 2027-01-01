import { describe, expect, it } from 'vitest'
import {
  deepSeekHarnessApiForProtocol,
  deepSeekHarnessProviderBaseUrl,
  isDeepSeekHarnessCompatibleBaseUrl,
  isDeepSeekHarnessModelProfile
} from './deepseek-harness-compatibility'

describe('DeepSeek Harness model compatibility', () => {
  it.each([
    'https://api.deepseek.com',
    'https://gateway.example/openai/v1',
    'https://gateway.example:8443/v1',
    'http://gateway.example/v1',
    'http://192.168.1.50:11434/v1',
    'http://127.0.0.1:11434/v1',
    'http://localhost:1234/v1',
    'http://[::1]:8080/v1',
    'https://gateway.example/v1?api-version=2025-01-01',
    'https://gateway.example/v1#chat',
    'http://user:password@gateway.example/v1'
  ])('accepts OpenAI-compatible base URL %s', (baseUrl) => {
    expect(isDeepSeekHarnessCompatibleBaseUrl(baseUrl)).toBe(true)
    expect(
      isDeepSeekHarnessModelProfile({
        baseUrl,
        protocol: 'openai-chat-completions',
        authentication: 'api-key'
      })
    ).toBe(true)
  })

  it.each([
    'file:///private/config',
    'ftp://gateway.example/v1',
    'not-a-url'
  ])('rejects unsupported base URL %s', (baseUrl) => {
    expect(isDeepSeekHarnessCompatibleBaseUrl(baseUrl)).toBe(false)
  })

  it('accepts API-key Responses, Anthropic Messages and Gemini connections and rejects the rest', () => {
    for (const protocol of ['openai-responses', 'anthropic-messages', 'gemini-generate-content']) {
      expect(
        isDeepSeekHarnessModelProfile({
          baseUrl: 'https://gateway.example/v1',
          protocol,
          authentication: 'api-key'
        })
      ).toBe(true)
    }
    for (const protocol of ['openai-images-generations', 'system-one']) {
      expect(
        isDeepSeekHarnessModelProfile({
          baseUrl: 'https://gateway.example/v1',
          protocol,
          authentication: 'api-key'
        })
      ).toBe(false)
    }
    expect(
      isDeepSeekHarnessModelProfile({
        baseUrl: 'https://gateway.example/v1',
        protocol: 'openai-chat-completions',
        authentication: 'none'
      })
    ).toBe(false)
  })

  it('maps GoodBuddy protocols to DSH APIs', () => {
    expect(deepSeekHarnessApiForProtocol('openai-chat-completions')).toBe('openai-completions')
    expect(deepSeekHarnessApiForProtocol('openai-responses')).toBe('openai-responses')
    expect(deepSeekHarnessApiForProtocol('anthropic-messages')).toBe('anthropic-messages')
    expect(deepSeekHarnessApiForProtocol('gemini-generate-content')).toBe('google-generative-ai')
    expect(deepSeekHarnessApiForProtocol('openai-images-generations')).toBeUndefined()
  })

  it('keeps OpenAI base URLs and drops /v1 from Anthropic ones', () => {
    expect(deepSeekHarnessProviderBaseUrl('https://gateway.example/openai/v1?api-version=1', 'openai-completions'))
      .toBe('https://gateway.example/openai/v1?api-version=1')
    expect(deepSeekHarnessProviderBaseUrl('https://api.openai.com/v1', 'openai-responses'))
      .toBe('https://api.openai.com/v1')
    expect(deepSeekHarnessProviderBaseUrl('https://api.anthropic.com/v1/', 'anthropic-messages'))
      .toBe('https://api.anthropic.com')
    expect(deepSeekHarnessProviderBaseUrl('https://api.anthropic.com', 'anthropic-messages'))
      .toBe('https://api.anthropic.com')
    expect(deepSeekHarnessProviderBaseUrl('https://gateway.example/claude/v1?team=a', 'anthropic-messages'))
      .toBe('https://gateway.example/claude?team=a')
  })

  it('gives pi-ai a versioned Gemini base', () => {
    expect(deepSeekHarnessProviderBaseUrl('https://generativelanguage.googleapis.com', 'google-generative-ai'))
      .toBe('https://generativelanguage.googleapis.com/v1beta')
    expect(deepSeekHarnessProviderBaseUrl('https://gateway.example/gemini/v1beta/', 'google-generative-ai'))
      .toBe('https://gateway.example/gemini/v1beta')
  })
})
