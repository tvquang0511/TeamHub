import crypto from "crypto";
import { z } from "zod";
import env from "../../config/env";
import { ApiError } from "../../common/errors/ApiError";
import type { ToolCallingMessage, ToolCallingStepResult } from "../agent/agent.types";
import { IAiProvider } from "./providers/ai-provider.interface";
import { GeminiProvider } from "./providers/gemini.provider";
import { FitAiProvider } from "./providers/fitai.provider";
import { GroqProvider } from "./providers/groq.provider";
import { OpenAiProvider } from "./providers/openai.provider";
import { OpenRouterProvider } from "./providers/openrouter.provider";
import { DeepSeekProvider } from "./providers/deepseek.provider";
import { TogetherProvider } from "./providers/together.provider";

export class AiService {
  private providers: Map<string, IAiProvider> = new Map();

  constructor() {
    this.registerProvider(new FitAiProvider());
    this.registerProvider(new GeminiProvider());
    this.registerProvider(new GroqProvider());
    this.registerProvider(new OpenAiProvider());
    this.registerProvider(new OpenRouterProvider());
    this.registerProvider(new DeepSeekProvider());
    this.registerProvider(new TogetherProvider());
  }

  registerProvider(provider: IAiProvider) {
    this.providers.set(provider.name.toLowerCase(), provider);
  }

  getProvider(name: string): IAiProvider | undefined {
    return this.providers.get(name.toLowerCase());
  }

  /**
   * Phân rã tiêu đề & mô tả của Card thành sub-tasks nhỏ với cơ chế linh hoạt & tự động chuyển Provider
   */
  async generateSubtasks(title: string, description?: string | null): Promise<{ subtasks: string[]; provider: string; fallbackErrors: Record<string, string> }> {
    const selectedProviderName = (
      env.AI_PROVIDER ||
      process.env.AI_PROVIDER ||
      "auto"
    ).toLowerCase();

    const customModel = env.AI_MODEL || process.env.AI_MODEL;

    // Mode Explicit: Dùng duy nhất 1 Provider được chỉ định
    if (selectedProviderName !== "auto") {
      const provider = this.getProvider(selectedProviderName);
      if (!provider) {
        throw new ApiError(
          400,
          "AI_CONFIG_ERROR",
          `AI Provider '${selectedProviderName}' không được hỗ trợ. Vui lòng chọn một trong các provider: auto, gemini, groq, openai, openrouter.`
        );
      }

      if (!provider.isConfigured()) {
        throw new ApiError(
          400,
          "AI_CONFIG_ERROR",
          `Provider '${selectedProviderName}' chưa được cấu hình API Key. Vui lòng bổ sung ${selectedProviderName.toUpperCase()}_API_KEY trong Environment Variables.`
        );
      }

      const subtasks = await provider.generateSubtasks(title, description, customModel);
      return { subtasks, provider: provider.name, fallbackErrors: {} };
    }

    // Mode 'auto': Ưu tiên FIT-AI trước, sau đó tự động fallback qua các provider khác
    const fallbackOrder = ["fitai", "deepseek", "gemini", "groq", "together", "openai", "openrouter"];
    const configuredProviders: IAiProvider[] = [];

    for (const name of fallbackOrder) {
      const p = this.getProvider(name);
      if (p && p.isConfigured()) {
        configuredProviders.push(p);
      }
    }

    if (configuredProviders.length === 0) {
      throw new ApiError(
        400,
        "AI_CONFIG_ERROR",
        "Chưa có AI Provider nào được cấu hình API Key. Vui lòng thêm GEMINI_API_KEY hoặc GROQ_API_KEY trên Render Environment Variables."
      );
    }

    let lastErrorMsg = "";
    const fallbackErrors: Record<string, string> = {};

    for (const provider of configuredProviders) {
      try {
        const subtasks = await provider.generateSubtasks(title, description, customModel);
        return { subtasks, provider: provider.name, fallbackErrors };
      } catch (err: any) {
        // eslint-disable-next-line no-console
        console.warn(`[AiService] Fallback trigger: Provider '${provider.name}' failed:`, err?.message || err);
        lastErrorMsg = err?.message || `Provider '${provider.name}' bị lỗi`;
        fallbackErrors[provider.name] = lastErrorMsg;
      }
    }

    const isQuotaError =
      lastErrorMsg.includes("Quota exceeded") ||
      lastErrorMsg.includes("RESOURCE_EXHAUSTED") ||
      lastErrorMsg.includes("limit: 0");

    if (isQuotaError) {
      throw new ApiError(
        400,
        "AI_QUOTA_EXCEEDED",
        "Tất cả các AI Provider khả dụng đều bị vượt hạn ngạch (Quota limit). Vui lòng thêm GROQ_API_KEY (từ https://console.groq.com) hoặc tạo API Key Gemini mới.",
        { fallbackErrors }
      );
    }

    throw new ApiError(
      400,
      "AI_GENERATION_FAILED",
      `Không thể phân rã công việc bằng AI. Tất cả provider đều thất bại.`,
      { fallbackErrors }
    );
  }

  private extractJsonObject(rawText: string): unknown {
    const cleaned = rawText.replace(/```json\s*|```\s*/gi, "").trim();
    try {
      return JSON.parse(cleaned);
    } catch {
      const start = cleaned.indexOf("{");
      const end = cleaned.lastIndexOf("}");
      if (start >= 0 && end > start) {
        return JSON.parse(cleaned.slice(start, end + 1));
      }
      throw new Error("AI không trả về JSON hợp lệ");
    }
  }

  private async callJsonProvider(
    providerName: string,
    systemPrompt: string,
    userPrompt: string,
    options: { maxOutputTokens: number; temperature: number; customModel?: string },
  ): Promise<string> {
    const { maxOutputTokens, temperature, customModel } = options;

    if (providerName === "gemini") {
      const apiKey = (env.GEMINI_API_KEY || process.env.GEMINI_API_KEY || "").trim();
      const models = customModel
        ? [customModel]
        : ["gemini-2.5-flash", "gemini-2.0-flash", "gemini-1.5-flash"];
      let lastErr = "Gemini call failed";

      for (const model of models) {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: systemPrompt }] },
              contents: [{ role: "user", parts: [{ text: userPrompt }] }],
              generationConfig: {
                temperature,
                maxOutputTokens,
                responseMimeType: "application/json",
              },
            }),
          },
        );
        if (!res.ok) {
          lastErr = await res.text();
          continue;
        }
        const json = (await res.json()) as any;
        const text = json?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text) return String(text);
      }
      throw new Error(lastErr);
    }

    const fitaiBaseUrl = (env.FITAI_BASE_URL || process.env.FITAI_BASE_URL || "https://api-fit.hcmus.edu.vn/v1")
      .trim()
      .replace(/\/+$/, "");
    const fitaiModel = (env.FITAI_MODEL || process.env.FITAI_MODEL || "Qwen-27B").trim();

    const openaiConfigs: Record<string, { endpoint: string; apiKey: string; models: string[] }> = {
      fitai: {
        endpoint: `${fitaiBaseUrl}/chat/completions`,
        apiKey: (env.FITAI_API_KEY || process.env.FITAI_API_KEY || "").trim(),
        models: [fitaiModel],
      },
      deepseek: {
        endpoint: "https://api.deepseek.com/chat/completions",
        apiKey: (env.DEEPSEEK_API_KEY || process.env.DEEPSEEK_API_KEY || "").trim(),
        models: ["deepseek-chat"],
      },
      groq: {
        endpoint: "https://api.groq.com/openai/v1/chat/completions",
        apiKey: (env.GROQ_API_KEY || process.env.GROQ_API_KEY || "").trim(),
        models: ["llama-3.3-70b-versatile", "llama-3.1-8b-instant"],
      },
      together: {
        endpoint: "https://api.together.xyz/v1/chat/completions",
        apiKey: (env.TOGETHER_API_KEY || process.env.TOGETHER_API_KEY || "").trim(),
        models: ["meta-llama/Llama-3.3-70B-Instruct-Turbo", "meta-llama/Meta-Llama-3.1-8B-Instruct-Turbo"],
      },
      openai: {
        endpoint: "https://api.openai.com/v1/chat/completions",
        apiKey: (env.OPENAI_API_KEY || process.env.OPENAI_API_KEY || "").trim(),
        models: ["gpt-4o-mini", "gpt-4o"],
      },
      openrouter: {
        endpoint: "https://openrouter.ai/api/v1/chat/completions",
        apiKey: (env.OPENROUTER_API_KEY || process.env.OPENROUTER_API_KEY || "").trim(),
        models: ["google/gemini-2.0-flash-001", "openai/gpt-4o-mini"],
      },
    };

    const cfg = openaiConfigs[providerName];
    if (!cfg || !cfg.apiKey) {
      throw new Error(`Provider '${providerName}' chưa cấu hình API key`);
    }

    const models = customModel ? [customModel] : cfg.models;
    let lastErr = `${providerName} call failed`;

    for (const model of models) {
      const attemptBody = (useJsonFormat: boolean) => ({
        model,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        temperature,
        max_tokens: maxOutputTokens,
        ...(useJsonFormat ? { response_format: { type: "json_object" } } : {}),
      });

      let res = await fetch(cfg.endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${cfg.apiKey}`,
        },
        body: JSON.stringify(attemptBody(true)),
      });

      // Some OpenAI-compatible gateways (e.g., vLLM / Qwen) reject response_format
      if (!res.ok && res.status === 400) {
        res = await fetch(cfg.endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${cfg.apiKey}`,
          },
          body: JSON.stringify(attemptBody(false)),
        });
      }

      if (!res.ok) {
        lastErr = await res.text();
        continue;
      }
      const json = (await res.json()) as any;
      const text = json?.choices?.[0]?.message?.content;
      if (text) return String(text);
    }

    throw new Error(lastErr);
  }

  /**
   * Gọi LLM trả về Structured JSON (validated bằng Zod), tự động fallback qua các provider đã cấu hình.
   */
  async generateStructuredJson<T>(
    systemPrompt: string,
    userPrompt: string,
    schema: z.ZodType<T>,
    options?: { maxOutputTokens?: number; temperature?: number },
  ): Promise<{ data: T; provider: string }> {
    const selectedProviderName = (env.AI_PROVIDER || process.env.AI_PROVIDER || "auto").toLowerCase();
    const customModel = env.AI_MODEL || process.env.AI_MODEL;
    const maxOutputTokens = options?.maxOutputTokens ?? 8192;
    const temperature = options?.temperature ?? 0.2;

    const candidates =
      selectedProviderName !== "auto"
        ? [selectedProviderName]
        : ["fitai", "deepseek", "gemini", "groq", "together", "openai", "openrouter"];

    const configured = candidates.filter((name) => this.getProvider(name)?.isConfigured());
    if (configured.length === 0) {
      throw new ApiError(
        400,
        "AI_CONFIG_ERROR",
        "Chưa có AI Provider nào được cấu hình API Key.",
      );
    }

    const fallbackErrors: Record<string, string> = {};
    for (const name of configured) {
      try {
        const raw = await this.callJsonProvider(name, systemPrompt, userPrompt, {
          maxOutputTokens,
          temperature,
          customModel,
        });
        const parsed = this.extractJsonObject(raw);
        const validated = schema.parse(parsed);
        return { data: validated, provider: name };
      } catch (err: any) {
        fallbackErrors[name] = err?.message || String(err);
      }
    }

    throw new ApiError(
      400,
      "AI_GENERATION_FAILED",
      "AI Agent không thể tạo kế hoạch hợp lệ. Vui lòng thử lại hoặc kiểm tra API Key.",
      { fallbackErrors },
    );
  }

  private splitThinkAndContent(raw: string): { thought?: string; content: string } {
    const thinkMatches = [...raw.matchAll(/<think>([\s\S]*?)<\/think>/gi)];
    if (thinkMatches.length === 0) {
      return { content: raw.trim() };
    }
    const thought = thinkMatches
      .map((m) => m[1].trim())
      .filter(Boolean)
      .join("\n");
    const content = raw.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
    return { thought: thought || undefined, content };
  }

  private getOpenAiCompatibleConfigs(): Record<string, { endpoint: string; apiKey: string; models: string[] }> {
    const fitaiBaseUrl = (env.FITAI_BASE_URL || process.env.FITAI_BASE_URL || "https://api-fit.hcmus.edu.vn/v1")
      .trim()
      .replace(/\/+$/, "");
    const fitaiModel = (env.FITAI_MODEL || process.env.FITAI_MODEL || "Qwen-27B").trim();

    return {
      fitai: {
        endpoint: `${fitaiBaseUrl}/chat/completions`,
        apiKey: (env.FITAI_API_KEY || process.env.FITAI_API_KEY || "").trim(),
        models: [fitaiModel],
      },
      deepseek: {
        endpoint: "https://api.deepseek.com/chat/completions",
        apiKey: (env.DEEPSEEK_API_KEY || process.env.DEEPSEEK_API_KEY || "").trim(),
        models: ["deepseek-chat"],
      },
      groq: {
        endpoint: "https://api.groq.com/openai/v1/chat/completions",
        apiKey: (env.GROQ_API_KEY || process.env.GROQ_API_KEY || "").trim(),
        models: ["llama-3.3-70b-versatile", "llama-3.1-8b-instant"],
      },
      together: {
        endpoint: "https://api.together.xyz/v1/chat/completions",
        apiKey: (env.TOGETHER_API_KEY || process.env.TOGETHER_API_KEY || "").trim(),
        models: ["meta-llama/Llama-3.3-70B-Instruct-Turbo", "meta-llama/Meta-Llama-3.1-8B-Instruct-Turbo"],
      },
      openai: {
        endpoint: "https://api.openai.com/v1/chat/completions",
        apiKey: (env.OPENAI_API_KEY || process.env.OPENAI_API_KEY || "").trim(),
        models: ["gpt-4o-mini", "gpt-4o"],
      },
      openrouter: {
        endpoint: "https://openrouter.ai/api/v1/chat/completions",
        apiKey: (env.OPENROUTER_API_KEY || process.env.OPENROUTER_API_KEY || "").trim(),
        models: ["google/gemini-2.0-flash-001", "openai/gpt-4o-mini"],
      },
    };
  }

  /**
   * Executes 1 ReAct / Tool-Calling step across configured providers (FIT-AI prioritized).
   * Supports native OpenAI `tools` + Qwen `<think>` extraction, with automatic JSON-ReAct fallback.
   */
  async runToolCallingStep(
    messages: ToolCallingMessage[],
    tools: Array<{ name: string; description: string; parameters: Record<string, unknown> }>,
    options?: { maxOutputTokens?: number; temperature?: number },
  ): Promise<ToolCallingStepResult> {
    const selectedProviderName = (env.AI_PROVIDER || process.env.AI_PROVIDER || "auto").toLowerCase();
    const customModel = env.AI_MODEL || process.env.AI_MODEL;
    const maxOutputTokens = options?.maxOutputTokens ?? 4096;
    const temperature = options?.temperature ?? 0.2;

    const candidates =
      selectedProviderName !== "auto"
        ? [selectedProviderName]
        : ["fitai", "deepseek", "gemini", "groq", "together", "openai", "openrouter"];

    const configured = candidates.filter((name) => this.getProvider(name)?.isConfigured());
    if (configured.length === 0) {
      throw new ApiError(400, "AI_CONFIG_ERROR", "Chưa có AI Provider nào được cấu hình API Key.");
    }

    const openaiConfigs = this.getOpenAiCompatibleConfigs();
    const openaiTools = tools.map((t) => ({
      type: "function" as const,
      function: {
        name: t.name,
        description: t.description,
        parameters: t.parameters,
      },
    }));

    const fallbackErrors: Record<string, string> = {};

    for (const providerName of configured) {
      try {
        if (providerName === "gemini") {
          // Gemini fallback using structured JSON ReAct protocol
          const reactSystem = `${messages[0]?.content ?? ""}\n\nCÔNG CỤ KHẢ DỤNG:\n${tools
            .map((t) => `- ${t.name}: ${t.description} | schema=${JSON.stringify(t.parameters)}`)
            .join("\n")}\n\nTrả về JSON duy nhất: { "thought": "...", "toolCalls": [{ "name": "...", "arguments": {} }], "content": null }`;
          const transcript = messages
            .slice(1)
            .map((m) => `[${m.role}${m.name ? `:${m.name}` : ""}] ${m.content ?? JSON.stringify(m.tool_calls ?? "")}`)
            .join("\n\n");

          const reactSchema = z.object({
            thought: z.string().optional(),
            content: z.string().nullable().optional(),
            toolCalls: z
              .array(z.object({ name: z.string(), arguments: z.record(z.string(), z.any()).optional() }))
              .optional()
              .default([]),
          });
          const raw = await this.callJsonProvider("gemini", reactSystem, transcript, {
            maxOutputTokens,
            temperature,
            customModel,
          });
          const parsed = reactSchema.parse(this.extractJsonObject(raw));
          return {
            thought: parsed.thought,
            content: parsed.content ?? null,
            toolCalls: parsed.toolCalls.map((tc) => ({
              id: crypto.randomUUID(),
              name: tc.name,
              argumentsJson: JSON.stringify(tc.arguments ?? {}),
            })),
            provider: "gemini",
          };
        }

        const cfg = openaiConfigs[providerName];
        if (!cfg || !cfg.apiKey) continue;
        const models = customModel ? [customModel] : cfg.models;
        let lastErr = `${providerName} tool-calling failed`;

        for (const model of models) {
          const res = await fetch(cfg.endpoint, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${cfg.apiKey}`,
            },
            body: JSON.stringify({
              model,
              messages,
              tools: openaiTools,
              tool_choice: "auto",
              temperature,
              max_tokens: maxOutputTokens,
            }),
          });

          if (!res.ok) {
            lastErr = `(${res.status}) ${await res.text()}`;
            continue;
          }

          const json = (await res.json()) as any;
          const choiceMsg = json?.choices?.[0]?.message;
          if (!choiceMsg) {
            lastErr = "Empty response from provider";
            continue;
          }

          const rawContent = typeof choiceMsg.content === "string" ? choiceMsg.content : "";
          const { thought, content } = this.splitThinkAndContent(rawContent);
          const reasoningField =
            typeof choiceMsg.reasoning_content === "string" ? choiceMsg.reasoning_content.trim() : undefined;

          const nativeCalls: Array<{ id: string; name: string; argumentsJson: string }> = Array.isArray(
            choiceMsg.tool_calls,
          )
            ? choiceMsg.tool_calls.map((tc: any) => ({
                id: String(tc.id || crypto.randomUUID()),
                name: String(tc.function?.name || ""),
                argumentsJson:
                  typeof tc.function?.arguments === "string"
                    ? tc.function.arguments
                    : JSON.stringify(tc.function?.arguments ?? {}),
              }))
            : [];

          return {
            thought: reasoningField || thought,
            content: content || null,
            toolCalls: nativeCalls,
            provider: providerName,
          };
        }

        throw new Error(lastErr);
      } catch (err: any) {
        fallbackErrors[providerName] = err?.message || String(err);
      }
    }

    const joinedErrors = Object.values(fallbackErrors).join(" | ");
    if (joinedErrors.includes("Budget has been exceeded") || joinedErrors.includes("422")) {
      throw new ApiError(400, "AI_QUOTA_EXCEEDED", "Budget has been exceeded", { fallbackErrors });
    }

    throw new ApiError(
      400,
      "AI_GENERATION_FAILED",
      "Agent không thể gọi mô hình AI. Vui lòng thử lại.",
      { fallbackErrors },
    );
  }
}

export const aiService = new AiService();
