import { describe, expect, it } from 'vitest'
import {
  createGeminiApiBaseUrl,
  createGeminiGenerateContentUrl,
  createGeminiServiceRootUrl,
  GEMINI_MODEL_CALL_PATH_PATTERN,
  geminiApiKeyHeaders,
  isGeminiStreamingPath
} from '../../shared/gemini-endpoint'
import {
  aggregateGeminiResponse,
  createGeminiRequestBody,
  getGeminiFunctionCalls,
  getGeminiIncompleteReason,
  getGeminiTextDelta,
  geminiResponseStopped,
  toGeminiContents,
  toGeminiFunctionParameters
} from './gemini-protocol'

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

  it('answers parallel tool calls by function name in one user turn', () => {
    const contents = toGeminiContents([
      { role: 'user', content: 'Read both.' },
      {
        role: 'assistant',
        parts: [
          { functionCall: { name: 'read_file', args: { path: 'a' } }, thoughtSignature: 'sig' },
          { functionCall: { name: 'list_dir', args: {} } }
        ]
      },
      { role: 'tool', tool_call_id: 'call_1', tool_name: 'read_file', content: 'A' },
      { role: 'tool', tool_call_id: 'call_2', tool_name: 'list_dir', content: 'B' },
      { role: 'user', content: [{ type: 'text', text: '' }] }
    ])
    expect(contents).toEqual([
      { role: 'user', parts: [{ text: 'Read both.' }] },
      {
        role: 'model',
        parts: [
          { functionCall: { name: 'read_file', args: { path: 'a' } }, thoughtSignature: 'sig' },
          { functionCall: { name: 'list_dir', args: {} } }
        ]
      },
      {
        role: 'user',
        parts: [
          { functionResponse: { name: 'read_file', response: { result: 'A' } } },
          { functionResponse: { name: 'list_dir', response: { result: 'B' } } }
        ]
      }
    ])
  })

  it('reduces JSON Schema to the OpenAPI subset Gemini accepts', () => {
    expect(toGeminiFunctionParameters({ type: 'object', properties: {} })).toBeUndefined()
    const parameters = toGeminiFunctionParameters({
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      type: 'object',
      additionalProperties: false,
      properties: {
        path: { type: 'string', minLength: 1 },
        limit: { type: ['integer', 'null'] }
      },
      required: ['path']
    })
    expect(parameters).not.toHaveProperty('$schema')
    expect(parameters).not.toHaveProperty('additionalProperties')
    expect(parameters).toMatchObject({
      type: 'object',
      properties: { path: { type: 'string' }, limit: { type: 'integer', nullable: true } },
      required: ['path']
    })
  })

  it('separates thoughts, detects unusable finishes and aggregates JSON chunks', () => {
    const chunks = [
      { candidates: [{ content: { parts: [{ text: 'plan', thought: true }, { text: 'Hi' }] } }] },
      {
        candidates: [{
          content: { parts: [{ functionCall: { name: 'f', args: {} }, thoughtSignature: 's' }] },
          finishReason: 'STOP'
        }],
        usageMetadata: { promptTokenCount: 4, candidatesTokenCount: 2, thoughtsTokenCount: 3 }
      }
    ]
    expect(getGeminiTextDelta(chunks[0])).toBe('Hi')
    expect(aggregateGeminiResponse(chunks)).toMatchObject({
      text: 'Hi',
      reasoning: 'plan',
      functionCallParts: [{ functionCall: { name: 'f', args: {} }, thoughtSignature: 's' }],
      usage: { inputTokens: 4, outputTokens: 5 },
      stopped: true,
      incompleteReason: undefined
    })
    expect(getGeminiIncompleteReason({ candidates: [{ finishReason: 'SAFETY' }] })).toBe('SAFETY')
    expect(getGeminiIncompleteReason({ promptFeedback: { blockReason: 'OTHER' } })).toBe('OTHER')
  })
})

describe('Gemini endpoint helpers', () => {
  it('derives the service root for @google/genai', () => {
    expect(createGeminiServiceRootUrl('https://gateway.example/gemini/v1beta/')).toBe(
      'https://gateway.example/gemini'
    )
    expect(createGeminiServiceRootUrl('https://generativelanguage.googleapis.com')).toBe(
      'https://generativelanguage.googleapis.com'
    )
  })

  it('never sends a bearer API key to Google hosts', () => {
    expect(geminiApiKeyHeaders('https://generativelanguage.googleapis.com', 'k')).toEqual({
      'x-goog-api-key': 'k'
    })
    expect(geminiApiKeyHeaders('https://gateway.example', 'k')).toEqual({
      'x-goog-api-key': 'k',
      authorization: 'Bearer k'
    })
  })

  it('recognizes native model-call paths', () => {
    expect(GEMINI_MODEL_CALL_PATH_PATTERN.test('/v1beta/models/gemini-2.5-pro:generateContent')).toBe(true)
    expect(GEMINI_MODEL_CALL_PATH_PATTERN.test('/v1beta/models/m:streamGenerateContent?alt=sse')).toBe(true)
    expect(GEMINI_MODEL_CALL_PATH_PATTERN.test('/v1beta/models/m:streamGenerateContent?key=x')).toBe(false)
    expect(GEMINI_MODEL_CALL_PATH_PATTERN.test('/v1beta/models/../x:generateContent')).toBe(false)
    expect(isGeminiStreamingPath('/v1beta/models/m:streamGenerateContent?alt=sse')).toBe(true)
    expect(isGeminiStreamingPath('/v1beta/models/m:generateContent')).toBe(false)
  })
})
