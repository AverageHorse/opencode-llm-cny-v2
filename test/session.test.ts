import type {
  CredentialEntry,
  ProviderInfo,
  SessionMessageAssistant,
  SessionMessageInfo,
  SessionMessageModelSelected,
} from "@opencode/client"
import { expect, test } from "bun:test"
import {
  activeTrackedProviders,
  adaptMessage,
  adaptMessages,
  hasCopilotOAuthProvider,
  hasCopilotUsage,
  hasOpenAIApiKeyProvider,
  hasOpenAIOAuthProvider,
  hasOpenAIUsage,
  mergeMessages,
  providerTokens,
  usageRecords,
  type ProviderSnapshot,
} from "../src/tui/session.js"

const tokens = { input: 10, output: 20, reasoning: 0, cache: { read: 0, write: 0 } }

function assistantMessage(input: {
  providerID: string
  modelID: string
  completed?: number
  withTokens?: boolean
}): SessionMessageAssistant {
  return {
    id: `${input.providerID}-${input.modelID}-${input.completed ?? "stream"}`,
    type: "assistant",
    agent: "build",
    model: { id: input.modelID, providerID: input.providerID },
    time: input.completed === undefined ? { created: 1 } : { created: 1, completed: input.completed },
    content: [],
    tokens: input.withTokens === false ? undefined : tokens,
  }
}

function modelSwitched(providerID: string, modelID = "m"): SessionMessageModelSelected {
  return {
    id: `model-${providerID}-${modelID}`,
    type: "model-switched",
    time: { created: 1 },
    model: { id: modelID, providerID },
  }
}

function provider(id: string, input: { integrationID?: string; apiKey?: string } = {}): ProviderInfo {
  return {
    id,
    name: id,
    activation: "enabled",
    package: "test-provider",
    ...(input.integrationID ? { integrationID: input.integrationID } : {}),
    ...(input.apiKey ? { settings: { apiKey: input.apiKey } } : {}),
  }
}

function keyCredential(integrationID: string, key = "sk-test", active = true): CredentialEntry {
  return {
    id: `cred-${integrationID}-${active ? "on" : "off"}`,
    integrationID,
    label: integrationID,
    active,
    value: { type: "key", key },
  }
}

function oauthCredential(integrationID: string): CredentialEntry {
  return {
    id: `cred-${integrationID}-oauth`,
    integrationID,
    label: integrationID,
    active: true,
    value: { type: "oauth", methodID: "oauth", access: "access", refresh: "refresh", expires: 0 },
  }
}

function snapshot(input: Partial<ProviderSnapshot> = {}): ProviderSnapshot {
  return {
    providers: [],
    credentials: [],
    ...input,
  }
}

function withEnv(name: string, value: string | undefined, run: () => void) {
  const original = process.env[name]
  if (value === undefined) delete process.env[name]
  else process.env[name] = value
  try {
    run()
  } finally {
    if (original === undefined) delete process.env[name]
    else process.env[name] = original
  }
}

test("流式中的受支持回复不会激活 provider", () => {
  const providers = activeTrackedProviders(
    adaptMessages([
      assistantMessage({
        providerID: "deepseek",
        modelID: "deepseek-v4-flash",
      }),
    ]),
  )

  expect(providers).toEqual([])
})

test("完成后的受支持回复会激活 provider", () => {
  const providers = activeTrackedProviders(
    adaptMessages([
      assistantMessage({
        providerID: "deepseek",
        modelID: "deepseek-v4-flash",
        completed: 1,
      }),
    ]),
  )

  expect(providers.map((item) => item.id)).toEqual(["deepseek"])
})

test("完成后的 Xiaomi MiMo 回复会激活 provider", () => {
  const providers = activeTrackedProviders(
    adaptMessages([
      assistantMessage({
        providerID: "xiaomi",
        modelID: "mimo-v2.5",
        completed: 1,
      }),
    ]),
  )

  expect(providers.map((item) => item.id)).toEqual(["xiaomi"])
})

test("完成后的 MiniMax M3 回复会激活 provider", () => {
  const providers = activeTrackedProviders(
    adaptMessages([
      assistantMessage({
        providerID: "minimax-cn",
        modelID: "minimax-m3",
        completed: 1,
      }),
    ]),
  )

  expect(providers.map((item) => item.id)).toEqual(["minimax-cn"])
})

test("V2 用户消息与模型切换消息可以转换为内部消息结构", () => {
  const user: SessionMessageInfo = {
    id: "user-1",
    type: "user",
    time: { created: 5 },
    text: "hello",
  }
  const switched = modelSwitched("openai", "gpt-5.4")

  expect(adaptMessage(user)).toEqual({
    id: "user-1",
    role: "user",
    providerID: "",
    modelID: "",
    time: { created: 5 },
  })
  expect(adaptMessage(switched)).toEqual({
    id: "model-openai-gpt-5.4",
    role: "user",
    providerID: "openai",
    modelID: "gpt-5.4",
    time: { created: 1 },
  })
  expect(adaptMessage({ id: "idle", type: "idle", outcome: "succeeded", time: { created: 1 } })).toBeUndefined()
})

test("assistant 消息从 V2 的 model 与 tokens 字段读取用量", () => {
  const adapted = adaptMessage(
    assistantMessage({ providerID: "DeepSeek", modelID: "DeepSeek-V4-Flash", completed: 9 }),
  )

  expect(adapted?.providerID).toBe("DeepSeek")
  expect(adapted?.modelID).toBe("DeepSeek-V4-Flash")
  expect(adapted?.tokens).toEqual(tokens)
  expect(adapted?.time.completed).toBe(9)

  const records = usageRecords(adaptMessages([assistantMessage({ providerID: "DeepSeek", modelID: "DeepSeek-V4-Flash" })]))
  expect(records).toEqual([
    {
      providerID: "deepseek",
      modelID: "deepseek-v4-flash",
      time: { created: 1, completed: undefined },
      tokens,
    },
  ])
})

test("缺少 tokens 的 assistant 消息不会进入费用统计", () => {
  const records = usageRecords(
    adaptMessages([assistantMessage({ providerID: "deepseek", modelID: "deepseek-v4-flash", withTokens: false })]),
  )
  expect(records).toEqual([])
})

test("mergeMessages 按 id 去重并保留最后一条", () => {
  const first = adaptMessages([assistantMessage({ providerID: "deepseek", modelID: "deepseek-v4-flash" })])[0]!
  const replacement = { ...first, time: { created: 1, completed: 2 } }
  expect(mergeMessages([first], [replacement])).toEqual([replacement])
})

test("OpenAI OAuth provider 会激活 Codex 面板", () => {
  withEnv("OPENAI_API_KEY", undefined, () => {
    expect(
      hasOpenAIOAuthProvider(
        snapshot({
          providers: [provider("openai")],
          credentials: [oauthCredential("openai")],
        }),
      ),
    ).toBe(true)
  })
})

test("凭证尚未加载时，无 API Key 的 OpenAI provider 仍按 OAuth 处理", () => {
  withEnv("OPENAI_API_KEY", undefined, () => {
    expect(hasOpenAIOAuthProvider(snapshot({ providers: [provider("openai")] }))).toBe(true)
  })
})

test("OpenAI API Key 模式不会激活 Codex 面板", () => {
  withEnv("OPENAI_API_KEY", undefined, () => {
    const state = snapshot({
      providers: [provider("openai")],
      credentials: [keyCredential("openai", "sk-test")],
    })
    expect(hasOpenAIOAuthProvider(state)).toBe(false)
    expect(hasOpenAIApiKeyProvider(state)).toBe(true)
  })
})

test("V2 provider settings 中的 API Key 会启用 OpenAI 价格统计", () => {
  withEnv("OPENAI_API_KEY", undefined, () => {
    const state = snapshot({ providers: [provider("openai", { apiKey: "sk-settings" })] })
    expect(hasOpenAIApiKeyProvider(state)).toBe(true)
    expect(hasOpenAIOAuthProvider(state)).toBe(false)
  })
})

test("环境变量中的 OpenAI API Key 会启用价格统计", () => {
  withEnv("OPENAI_API_KEY", "sk-env", () => {
    expect(hasOpenAIApiKeyProvider(snapshot())).toBe(true)
  })
})

test("环境变量占位符未解析时不会被视为 API Key", () => {
  withEnv("OPENAI_API_KEY", undefined, () => {
    const state = snapshot({ providers: [provider("openai", { apiKey: "{env:OPENAI_API_KEY}" })] })
    expect(hasOpenAIApiKeyProvider(state)).toBe(false)
  })
})

test("OpenAI OAuth 模式不会启用 OpenAI 价格统计", () => {
  withEnv("OPENAI_API_KEY", "", () => {
    expect(
      hasOpenAIApiKeyProvider(
        snapshot({
          providers: [provider("openai")],
          credentials: [oauthCredential("openai")],
        }),
      ),
    ).toBe(false)
  })
})

test("旧版 config provider.options.apiKey 仍可被识别", () => {
  withEnv("OPENAI_API_KEY", undefined, () => {
    const state = snapshot({
      config: [
        {
          type: "document",
          info: {
            provider: {
              openai: {
                options: { apiKey: "sk-legacy" },
              },
            },
          },
        },
      ] as unknown as ProviderSnapshot["config"],
    })
    expect(hasOpenAIApiKeyProvider(state)).toBe(true)
  })
})

test("余额 provider 会优先使用 V2 凭证库中的激活 Key", () => {
  withEnv("MOONSHOT_API_KEY", "", () => {
    const result = providerTokens(
      snapshot({
        providers: [provider("deepseek", { integrationID: "deepseek" })],
        credentials: [
          keyCredential("deepseek", "sk-old", false),
          keyCredential("deepseek", "sk-active", true),
        ],
      }),
    )
    expect(result.deepseek).toBe("sk-active")
    expect(result["moonshotai-cn"]).toBeUndefined()
  })
})

test("余额 provider 会回退到环境变量与 legacy auth.json", () => {
  withEnv("MOONSHOT_API_KEY", "sk-moonshot-env", () => {
    const result = providerTokens(
      snapshot({
        legacyAuth: {
          deepseek: { type: "api", key: "sk-legacy-auth" },
        },
      }),
    )
    expect(result.deepseek).toBe("sk-legacy-auth")
    expect(result["moonshotai-cn"]).toBe("sk-moonshot-env")
  })
})

test("没有 Copilot 对话时不检测到 Copilot 额度", () => {
  expect(hasCopilotUsage([])).toBe(false)
  expect(
    hasCopilotUsage(
      adaptMessages([
        assistantMessage({ providerID: "openai", modelID: "gpt-4o", completed: 1 }),
        modelSwitched("openai"),
      ]),
    ),
  ).toBe(false)
})

test("Copilot 助手回复会激活 Copilot 额度检测", () => {
  expect(
    hasCopilotUsage(
      adaptMessages([assistantMessage({ providerID: "github-copilot", modelID: "gpt-4o", completed: 1 })]),
    ),
  ).toBe(true)
})

test("模型切换到 Copilot provider 也会激活", () => {
  expect(hasCopilotUsage(adaptMessages([modelSwitched("github-copilot")]))).toBe(true)
})

test("OpenAI 与 Copilot OAuth 凭证会激活对应面板", () => {
  const state = snapshot({
    providers: [provider("github-copilot", { integrationID: "github-copilot" })],
    credentials: [oauthCredential("github-copilot")],
  })
  expect(hasCopilotOAuthProvider(state)).toBe(true)
  expect(hasCopilotOAuthProvider(snapshot({ credentials: [keyCredential("github-copilot")] }))).toBe(false)
  expect(hasOpenAIUsage(adaptMessages([modelSwitched("openai")]))).toBe(true)
})
