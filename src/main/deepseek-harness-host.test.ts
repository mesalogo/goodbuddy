import { bundledDeepSeekHarnessVersion } from './agent/bundled-runtimes'
import { describe, expect, it, onTestFinished } from 'vitest'
import {
  createBoundedNdJsonStream,
  installHarnessDiagnosticGuard,
  startControlledDeepSeekHarnessHost
} from './deepseek-harness-host'
import { vi } from 'vitest'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import type {
  Agent,
  CreateAgentOptions
} from '@deepseek-ai/dsh-agent'
import { GoodBuddyHarnessAttachmentStore } from './agent/goodbuddy-harness-attachment-store'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { SessionId } from '@deepseek-ai/dsh-session'
import BasicCompaction from '@deepseek-ai/dsh-compaction-basic'
import { createCanvas } from '@napi-rs/canvas'

async function readAllMessages(
  readable: ReadableStream<unknown>
): Promise<unknown[]> {
  const values: unknown[] = []
  for await (const value of readable) {
    values.push(value)
  }
  return values
}

describe('controlled DeepSeek Harness host', () => {
  it('rejects unsupported endpoint protocols before Cordis starts', async () => {
    await expect(
      startControlledDeepSeekHarnessHost({
        workspace: process.cwd(),
        baseUrl: 'file:///private/config',
        api: 'openai-completions',
        provider: 'goodbuddy',
        model: 'deepseek-test',
        harnessVersion: bundledDeepSeekHarnessVersion,
        credentialRefs: ['GOODBUDDY_API_KEY'],
        dshHome: process.cwd(),
        skillPackages: []
      })
    ).rejects.toThrow(
      'HTTP or HTTPS OpenAI Chat Completions, OpenAI Responses or Anthropic Messages endpoint'
    )
  })

  it('suppresses console payloads instead of contaminating stdout', () => {
    const restore = installHarnessDiagnosticGuard()
    const originalWrite = process.stderr.write
    const writes: string[] = []
    process.stderr.write = ((value: string | Uint8Array) => {
      writes.push(String(value))
      return true
    }) as typeof process.stderr.write
    try {
      console.log('prompt and secret must not reach protocol stdout')
      expect(writes.join('')).toBe(
        'DeepSeek Harness diagnostic suppressed\n'
      )
      expect(writes.join('')).not.toContain('secret')
    } finally {
      process.stderr.write = originalWrite
      restore()
    }
  })

  it('starts the controlled host with local execution providers', async () => {
    const root = await realpath(
      await mkdtemp(join(tmpdir(), 'goodbuddy-harness-host-'))
    )
    onTestFinished(() => rm(root, { recursive: true, force: true }))
    const inbound = new TransformStream<
      Record<string, unknown>,
      Record<string, unknown>
    >()
    const outbound = new TransformStream<
      Record<string, unknown>,
      Record<string, unknown>
    >()
    const host = await startControlledDeepSeekHarnessHost({
      workspace: root,
      dshHome: root,
      baseUrl: 'https://gateway.example/openai/v1',
      api: 'openai-completions',
      provider: 'goodbuddy',
      model: 'qwen-plus',
      supportsImageInput: true,
      harnessVersion: bundledDeepSeekHarnessVersion,
      credentialRefs: ['GOODBUDDY_API_KEY'],
      skillPackages: [],
      stream: {
        readable: inbound.readable,
        writable: outbound.writable
      } as never
    })

    expect(host.context.fs.sandboxMode).toBeUndefined()
    expect(host.context.get('sessionProjections')).toBeDefined()
    const agent = await host.context.agents.create({
      sessionId: SessionId('host-startup-probe'),
      agentOptions: { provider: 'goodbuddy', model: 'qwen-plus' },
      meta: { cwd: root }
    })
    await agent.dispose()
    expect(host.context.shell.sandboxMode).toBeUndefined()
    expect(host.context.get('attachments')).toBeInstanceOf(
      GoodBuddyHarnessAttachmentStore
    )
    const attachments = host.context.get('attachments')!
    expect(attachments).toBeInstanceOf(GoodBuddyHarnessAttachmentStore)
    const source = createCanvas(1, 1).toBuffer('image/png')
    const ref = await attachments.saveImage({
      data: source,
      mediaType: 'image/png',
      name: 'probe.png'
    })
    const requestImage = await attachments.readImageRequest(ref, {
      width: 1,
      height: 1,
      maxImageBytes: 1024,
      imageTargetBytes: 1024
    })
    expect(requestImage).toMatchObject({
      attachment: ref,
      width: 1,
      height: 1,
      mediaType: 'image/png',
      depth: 'uchar',
      space: 'srgb'
    })
    expect(Buffer.from(requestImage.data).byteLength).toBeLessThanOrEqual(1024)
    expect(
      host.context.shell.resolve({
        command: 'echo goodbuddy-host-execution'
      }).workdir
    ).toBe(root)
    const processHandle = await host.context.shell.execute(
      host.context.shell.resolve({
        command:
          process.platform === 'win32'
            ? 'Write-Output goodbuddy-host-execution'
            : 'printf goodbuddy-host-execution'
      })
    )
    const execution = await processHandle.result()
    expect(execution).toMatchObject({
      exitCode: 0,
      timedOut: false,
      aborted: false
    })
    expect(execution.stdout.text).toContain(
      'goodbuddy-host-execution'
    )
    await host.dispose()
  })

  it('mounts native compaction at the Main-computed line', async () => {
    const root = await realpath(
      await mkdtemp(join(tmpdir(), 'goodbuddy-harness-compaction-'))
    )
    onTestFinished(() => rm(root, { recursive: true, force: true }))
    const inbound = new TransformStream<
      Record<string, unknown>,
      Record<string, unknown>
    >()
    const outbound = new TransformStream<
      Record<string, unknown>,
      Record<string, unknown>
    >()
    const host = await startControlledDeepSeekHarnessHost({
      workspace: root,
      dshHome: root,
      baseUrl: 'https://gateway.example/openai/v1',
      api: 'openai-completions',
      provider: 'goodbuddy',
      model: 'qwen-plus',
      harnessVersion: bundledDeepSeekHarnessVersion,
      credentialRefs: ['GOODBUDDY_API_KEY'],
      skillPackages: [],
      contextCompaction: {
        auto: true,
        contextWindowTokens: 1_000_000,
        thresholdTokens: 200_000,
        retainTokens: 32_000,
        summaryMaxTokens: 8_192
      },
      stream: {
        readable: inbound.readable,
        writable: outbound.writable
      } as never
    })
    onTestFinished(() => host.dispose())

    expect(host.context.get('compaction')).toBeInstanceOf(BasicCompaction)
    const info = await host.context.llm.resolveModelInfo(
      'goodbuddy',
      'qwen-plus'
    )
    expect(info.context?.contextWindow).toBe(1_000_000)
    expect(info.defaultMaxTokens).toBeUndefined()
  })

  it('rejects an invalid compaction policy before Cordis starts', async () => {
    await expect(
      startControlledDeepSeekHarnessHost({
        workspace: process.cwd(),
        baseUrl: 'https://gateway.example/openai/v1',
        api: 'openai-completions',
        provider: 'goodbuddy',
        model: 'deepseek-test',
        harnessVersion: bundledDeepSeekHarnessVersion,
        credentialRefs: ['GOODBUDDY_API_KEY'],
        dshHome: process.cwd(),
        skillPackages: [],
        contextCompaction: {
          auto: true,
          contextWindowTokens: 100_000,
          thresholdTokens: 80_000,
          retainTokens: 80_000,
          summaryMaxTokens: 8_192
        }
      })
    ).rejects.toThrow('context compaction policy is invalid')
  })

  it('canonicalizes workspace aliases before binding the host', async () => {
    const root = await realpath(
      await mkdtemp(join(tmpdir(), 'goodbuddy-harness-alias-'))
    )
    onTestFinished(() => rm(root, { recursive: true, force: true }))
    const alias = join(root, '..', basename(root))
    const inbound = new TransformStream<
      Record<string, unknown>,
      Record<string, unknown>
    >()
    const outbound = new TransformStream<
      Record<string, unknown>,
      Record<string, unknown>
    >()
    const host = await startControlledDeepSeekHarnessHost({
      workspace: alias,
      dshHome: alias,
      baseUrl: 'https://api.deepseek.com',
      api: 'openai-completions',
      provider: 'goodbuddy',
      model: 'deepseek-test',
      harnessVersion: bundledDeepSeekHarnessVersion,
      credentialRefs: ['GOODBUDDY_API_KEY'],
      skillPackages: [],
      stream: {
        readable: inbound.readable,
        writable: outbound.writable
      } as never
    })

    await host.dispose()
  })

  it('reports extension startup failures without failing the Host', async () => {
    const root = await realpath(
      await mkdtemp(join(tmpdir(), 'goodbuddy-harness-extensions-'))
    )
    onTestFinished(() => rm(root, { recursive: true, force: true }))
    const brokenEntrypoint = join(root, 'broken.mjs')
    await writeFile(
      brokenEntrypoint,
      'export const value = 1\n',
      'utf8'
    )
    const inbound = new TransformStream<
      Record<string, unknown>,
      Record<string, unknown>
    >()
    const outbound = new TransformStream<
      Record<string, unknown>,
      Record<string, unknown>
    >()
    const host = await startControlledDeepSeekHarnessHost({
      workspace: root,
      dshHome: root,
      baseUrl: 'https://api.deepseek.com',
      api: 'openai-completions',
      provider: 'goodbuddy',
      model: 'deepseek-test',
      harnessVersion: bundledDeepSeekHarnessVersion,
      credentialRefs: ['GOODBUDDY_API_KEY'],
      skillPackages: [],
      extensionPackages: [
        {
          id: 'broken',
          entrypoint: brokenEntrypoint,
          configuration: {}
        }
      ],
      stream: {
        readable: inbound.readable,
        writable: outbound.writable
      } as never
    })

    expect(host.failedExtensionIds).toEqual(['broken'])
    await host.dispose()
  })

  it('loads only explicitly supplied Skill packages into a session scope', async () => {
    const root = await realpath(
      await mkdtemp(join(tmpdir(), 'goodbuddy-harness-skill-'))
    )
    onTestFinished(() => rm(root, { recursive: true, force: true }))
    const skillDirectory = join(root, 'web-3d-game')
    await mkdir(skillDirectory)
    await writeFile(
      join(skillDirectory, 'SKILL.md'),
      [
        '---',
        'name: web-3d-game',
        'description: Build a playable browser 3D game.',
        '---',
        '',
        '# Web 3D game',
        '',
        'Create and validate a playable project.'
      ].join('\n'),
      'utf8'
    )
    const inbound = new TransformStream<
      Record<string, unknown>,
      Record<string, unknown>
    >()
    const outbound = new TransformStream<
      Record<string, unknown>,
      Record<string, unknown>
    >()
    const host = await startControlledDeepSeekHarnessHost({
      workspace: root,
      dshHome: root,
      baseUrl: 'https://api.deepseek.com',
      api: 'openai-completions',
      provider: 'goodbuddy',
      model: 'deepseek-test',
      harnessVersion: bundledDeepSeekHarnessVersion,
      credentialRefs: ['GOODBUDDY_API_KEY'],
      skillPackages: [
        { id: 'web-3d-game', directory: skillDirectory }
      ],
      stream: {
        readable: inbound.readable,
        writable: outbound.writable
      } as never
    })
    let createdContext: typeof host.context | undefined
    let createdAgent: Agent | undefined
    const create = vi
      .spyOn(host.context.agents, 'create')
      .mockImplementation(async (options?: CreateAgentOptions) => {
        const effectiveOptions = options ?? {}
        const agentContext = host.context.extend({
          isolate: ['skills', 'tools']
        })
        createdContext = agentContext
        // DSH 0.3 builds Sessions from Session data instead of `sessions.create`.
        const data = await host.context.sessionData.create(
          effectiveOptions.sessionId ?? SessionId('skill-test-session'),
          {
            cwd: effectiveOptions.meta?.cwd ?? root
          }
        )
        const agent = {
          options: effectiveOptions.agentOptions ?? {},
          session: host.context.sessions.prepare(data, { mode: 'create' }),
          ctx: agentContext,
          cancel: vi.fn()
        }
        await effectiveOptions.setup?.(agentContext, agent as never)
        createdAgent = agent as never
        return {
          agent,
          dispose: async () => {
            await agentContext.fiber.dispose()
          }
        } as never
      })

    const api = (
      host.controlPlane as unknown as {
        createAgentApi(): {
          newSession(params: {
            cwd: string
            mcpServers: never[]
          }): Promise<{ sessionId: string }>
        }
      }
    ).createAgentApi()
    const session = await api.newSession({
      cwd: root,
      mcpServers: []
    })

    expect(session.sessionId).toBeTruthy()
    expect(
      (
        await createdContext!.skills.list({
          cwd: root,
          scope: createdAgent
        })
      ).map((skill) => skill.name)
    ).toEqual(['web-3d-game'])
    expect(
      createdContext!.tools
        .getAll(createdAgent)
        .map((tool) => tool.name)
    ).toContain('skill')
    const loadedSkill = await createdContext!.tools.execute({
      calls: [{ type: 'tool_call', id: 'skill-call', name: 'skill', arguments: { name: 'web-3d-game' } }],
      agent: createdAgent,
      signal: new AbortController().signal
    } as never)
    expect(loadedSkill.results[0]?.result).toMatchObject({
      isError: false,
      value: {
        name: 'web-3d-game',
        content: expect.stringContaining(
          'Create and validate a playable project.'
        )
      }
    })
    expect(create).toHaveBeenCalledTimes(1)
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        agentOptions: {
          provider: 'goodbuddy',
          model: 'deepseek-test'
        }
      })
    )
    const assembly = await createdContext!.systemPrompt.assemble({
      agent: createdAgent,
      scope: createdAgent
    })
    expect(
      assembly.sections.find(
        (section) =>
          section.name === 'goodbuddy:controlled-execution'
      )?.text
    ).toContain('create or update the requested workspace files promptly')
    await host.dispose()
  })

  it('frames fragmented and coalesced ACP messages individually', async () => {
    const inbound = new TransformStream<Uint8Array, Uint8Array>()
    const outbound = new TransformStream<Uint8Array, Uint8Array>()
    const stream = createBoundedNdJsonStream(
      outbound.writable,
      inbound.readable,
      24
    )
    const reading = readAllMessages(stream.readable)
    const writer = inbound.writable.getWriter()
    const encoder = new TextEncoder()
    await writer.write(encoder.encode('{"text":"你'))
    await writer.write(
      encoder.encode('好"}\n{"value":"1234567890"}\n')
    )
    await writer.close()

    await expect(reading).resolves.toEqual([
      { text: '你好' },
      { value: '1234567890' }
    ])
  })

  it('rejects oversized ACP frames at EOF in both directions', async () => {
    const inbound = new TransformStream<Uint8Array, Uint8Array>()
    const outbound = new TransformStream<Uint8Array, Uint8Array>()
    const stream = createBoundedNdJsonStream(
      outbound.writable,
      inbound.readable,
      8
    )
    const reading = readAllMessages(stream.readable)
    const inputWriter = inbound.writable.getWriter()
    await inputWriter.write(
      new TextEncoder().encode('{"value":"too large"}')
    )
    await inputWriter.close()
    await expect(reading).rejects.toThrow('input frame exceeds')

    const outputWriter = stream.writable.getWriter()
    await expect(
      outputWriter.write({ value: 'too large' } as never)
    ).rejects.toThrow('output frame exceeds')
  })
})
