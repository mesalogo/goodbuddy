import { describe, expect, it } from 'vitest'
import { createGeminiGenerateContentUrl } from './gemini-endpoint'
import {
  createGeminiRequestBody,
  getGeminiFunctionCalls,
  getGeminiTextDelta,
  geminiResponseStopped
} from './gemini-protocol'
import { createGeminiApiBaseUrl } from './gemini-endpoint'

describe('Gemini endpoint normalization', () => {
  it.each([
    ['https://generativelanguage.googleapis.com', 'https://generativelanguage.googleapis.com/v1beta'],
    ['https://gateway.example/gemini/', 'https://gateway.example/gemini/v1beta'],
    ['https://gateway.example/v1beta', 'https://gateway.example/v1beta'],
    ['https://gateway.example/v1', 'https://gateway.example/v1']
  ])('normalizes %s to %s', (input, expected) => {
    expect(createGeminiApiBaseUrl(input)).toBe(expected)
  })
})

describe('Gemini protocol adapter', () => {
  it('builds native generateContent streaming URLs', () => {
    expect(
      createGeminiGenerateContentUrl(
        'https://generativelanguage.googleapis.com',
        'gemini-2.5-flash',
        true
      ).toString()
    ).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:streamGenerateContent?alt=sse'
    )
  })

  it('converts messages, system instructions, images and tools', () => {
    const body = createGeminiRequestBody({
      model: 'gemini-2.5-flash',
      system: 'Be concise.',
      messages: [
        { role: 'user', content: 'Look at this.' },
        {
          role: 'assistant',
          content: [{ type: 'text', text: 'I see it.' }]
        },
        {
          role: 'user',
          content: [{
            type: 'image_url',
            image_url: { url: 'data:image/png;base64,AAAA' }
          }]
        }
      ],
      tools: [{
        name: 'read_file',
        description: 'Read one file.',
        inputSchema: { type: 'object' }
      }]
    })

    expect(body).toMatchObject({
      systemInstruction: { parts: [{ text: 'Be concise.' }] },
      tools: [{ functionDeclarations: [{ name: 'read_file' }] }]
    })
    expect(body.contents).toEqual([
      { role: 'user', parts: [{ text: 'Look at this.' }] },
      { role: 'model', parts: [{ text: 'I see it.' }] },
      { role: 'user', parts: [{ inlineData: { mimeType: 'image/png', data: 'AAAA' } }] }
    ])
  })

  it('reads streamed text, function calls and finish state', () => {
    const event = {
      candidates: [{
        content: {
          role: 'model',
          parts: [
            { text: 'Hello' },
            { functionCall: { name: 'read_file', args: { path: 'a.txt' } } }
          ]
        },
        finishReason: 'STOP'
      }],
      usageMetadata: { promptTokenCount: 2, candidatesTokenCount: 3 }
    }
    expect(getGeminiTextDelta(event)).toBe('Hello')
    expect(getGeminiFunctionCalls(event)).toEqual([
      { name: 'read_file', args: { path: 'a.txt' } }
    ])
    expect(geminiResponseStopped(event)).toBe(true)
  })
})
