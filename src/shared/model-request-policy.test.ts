import { describe, expect, it } from 'vitest'
import {
  assertTextModelRequestPolicy,
  type TextModelRequestPolicy
} from './model-request-policy'

const gemini: TextModelRequestPolicy = {
  protocol: 'gemini-generate-content',
  model: 'gemini-2.5-flash',
  supportsImageInput: false
}

const text = { contents: [{ role: 'user', parts: [{ text: 'Hi' }] }] }

describe('Gemini text model request policy', () => {
  it('accepts text requests with caller-executed functions', () => {
    expect(() =>
      assertTextModelRequestPolicy(gemini, {
        ...text,
        tools: [{
          functionDeclarations: [{
            name: 'read',
            parameters: { type: 'object', properties: { inlineData: { type: 'string' } } }
          }]
        }],
        generationConfig: { responseModalities: ['TEXT'], maxOutputTokens: 10 }
      })
    ).not.toThrow()
  })

  it.each([
    [{ tools: [{ googleSearch: {} }] }],
    [{ tools: [{ codeExecution: {} }] }],
    [{ tools: [{ functionDeclarations: [], urlContext: {} }] }],
    [{ generationConfig: { responseModalities: ['TEXT', 'IMAGE'] } }],
    [{ generationConfig: { speechConfig: {} } }],
    [{ cachedContent: 'cachedContents/abc' }]
  ])('rejects %j', (extra) => {
    expect(() => assertTextModelRequestPolicy(gemini, { ...text, ...extra })).toThrow()
  })

  it('treats inline and file media as image input', () => {
    for (const part of [
      { inlineData: { mimeType: 'image/png', data: 'AAAA' } },
      { fileData: { mimeType: 'application/pdf', fileUri: 'gs://b/f' } }
    ]) {
      const value = { contents: [{ role: 'user', parts: [part] }] }
      expect(() => assertTextModelRequestPolicy(gemini, value)).toThrow()
      expect(() =>
        assertTextModelRequestPolicy({ ...gemini, supportsImageInput: true }, value)
      ).not.toThrow()
    }
  })
})
