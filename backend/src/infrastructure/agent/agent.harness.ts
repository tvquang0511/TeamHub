import type {
  AgentGoal,
  AgentLoopResult,
  AgentStepTrace,
  AgentTool,
  ToolCallingMessage,
  ToolCallingStepResult,
} from "./agent.types";

export interface AgentLlmCaller {
  runToolCallingStep(
    messages: ToolCallingMessage[],
    tools: Array<{ name: string; description: string; parameters: Record<string, unknown> }>,
    options?: { maxOutputTokens?: number; temperature?: number },
  ): Promise<ToolCallingStepResult>;
}

export interface RunAgentLoopParams<TScratchpad> {
  goal: AgentGoal;
  systemPrompt: string;
  userPrompt: string;
  tools: AgentTool<any, TScratchpad>[];
  scratchpad: TScratchpad;
  llm: AgentLlmCaller;
  maxSteps?: number;
  timeoutMs?: number;
}

const truncate = (s: string, max: number) => (s.length <= max ? s : `${s.slice(0, max - 1)}…`);

function summarizeArgs(rawJson: string): string {
  const cleaned = rawJson.replace(/\s+/g, " ").trim();
  return truncate(cleaned || "{}", 140);
}

/**
 * Core TeamHub Agent Harness Loop:
 * Implements Goal -> Tool Calling -> Zod Guardrail & Self-Correction -> Explicit Termination.
 */
export async function runAgentLoop<TScratchpad>(
  params: RunAgentLoopParams<TScratchpad>,
): Promise<AgentLoopResult<TScratchpad>> {
  const {
    goal,
    systemPrompt,
    userPrompt,
    tools,
    scratchpad,
    llm,
    maxSteps = 6,
    timeoutMs = 35_000,
  } = params;

  const toolMap = new Map(tools.map((t) => [t.name, t]));
  const toolSpecs = tools.map((t) => ({
    name: t.name,
    description: t.description,
    parameters: t.jsonSchema,
  }));

  const messages: ToolCallingMessage[] = [
    { role: "system", content: systemPrompt },
    { role: "user", content: userPrompt },
  ];

  const trace: AgentStepTrace[] = [];
  const startedAt = Date.now();
  let lastProvider: string | undefined;

  for (let step = 1; step <= maxSteps; step++) {
    if (Date.now() - startedAt > timeoutMs) {
      return {
        stopReason: "TIMEOUT",
        assistantMessage:
          "Agent đã chạm giới hạn thời gian xử lý. Bản nháp gần nhất (nếu có) vẫn được giữ nguyên để bạn kiểm tra.",
        diffSummary: [],
        trace,
        scratchpad,
        provider: lastProvider,
      };
    }

    const stepStart = Date.now();
    let llmRes: ToolCallingStepResult;
    try {
      llmRes = await llm.runToolCallingStep(messages, toolSpecs, {
        maxOutputTokens: 4096,
        temperature: 0.2,
      });
      lastProvider = llmRes.provider;
    } catch (err: any) {
      const msg = String(err?.message || err);
      const isBudget =
        msg.includes("Budget has been exceeded") ||
        msg.includes("AI_QUOTA_EXCEEDED") ||
        msg.includes("422");
      return {
        stopReason: isBudget ? "PROVIDER_BUDGET_EXCEEDED" : "FAILED",
        assistantMessage: isBudget
          ? "AI Provider đã hết hạn mức sử dụng trong ngày. Vui lòng thử lại sau hoặc bổ sung API key dự phòng."
          : `Agent gặp lỗi khi gọi mô hình AI: ${truncate(msg, 220)}`,
        diffSummary: [],
        trace,
        scratchpad,
        provider: lastProvider,
      };
    }

    // If the model replied directly with text and no tool calls, treat as ANSWERED
    if (!llmRes.toolCalls || llmRes.toolCalls.length === 0) {
      const text = (llmRes.content || "").trim() || "Mình đã xem xét yêu cầu của bạn.";
      trace.push({
        step,
        thought: llmRes.thought ? truncate(llmRes.thought, 260) : undefined,
        toolName: "direct_response",
        argsSummary: "{}",
        observationSummary: truncate(text, 140),
        status: "ok",
        durationMs: Date.now() - stepStart,
        provider: llmRes.provider,
      });

      return {
        stopReason: "ANSWERED",
        assistantMessage: text,
        diffSummary: [],
        trace,
        scratchpad,
        provider: llmRes.provider,
      };
    }

    // Record assistant's tool call message in the loop history
    messages.push({
      role: "assistant",
      content: llmRes.content ?? null,
      tool_calls: llmRes.toolCalls.map((tc) => ({
        id: tc.id,
        type: "function",
        function: { name: tc.name, arguments: tc.argumentsJson },
      })),
    });

    // Execute requested tools sequentially (keeps memory mutations deterministic & respects rate limits)
    for (const tc of llmRes.toolCalls) {
      const toolStart = Date.now();
      const tool = toolMap.get(tc.name);

      if (!tool) {
        const errObs = `TOOL_NOT_FOUND: Tool "${tc.name}" không tồn tại. Hãy chọn 1 trong các tool hợp lệ: ${Array.from(toolMap.keys()).join(", ")}`;
        trace.push({
          step,
          thought: llmRes.thought ? truncate(llmRes.thought, 260) : undefined,
          toolName: tc.name,
          argsSummary: summarizeArgs(tc.argumentsJson),
          observationSummary: "Tool không tồn tại — Agent tự thử lại",
          status: "retry_error",
          durationMs: Date.now() - toolStart,
          provider: llmRes.provider,
        });
        messages.push({ role: "tool", tool_call_id: tc.id, name: tc.name, content: errObs });
        continue;
      }

      let rawArgs: unknown = {};
      try {
        rawArgs = tc.argumentsJson ? JSON.parse(tc.argumentsJson) : {};
      } catch {
        const errObs = `TOOL_ARG_JSON_ERROR: Tham số JSON cho tool "${tc.name}" không hợp lệ. Hãy gửi lại JSON đúng cú pháp.`;
        trace.push({
          step,
          thought: llmRes.thought ? truncate(llmRes.thought, 260) : undefined,
          toolName: tc.name,
          argsSummary: summarizeArgs(tc.argumentsJson),
          observationSummary: "Lỗi cú pháp JSON tham số — Agent tự sửa",
          status: "retry_error",
          durationMs: Date.now() - toolStart,
          provider: llmRes.provider,
        });
        messages.push({ role: "tool", tool_call_id: tc.id, name: tc.name, content: errObs });
        continue;
      }

      const parsed = tool.parametersSchema.safeParse(rawArgs);
      if (!parsed.success) {
        const issueText = parsed.error.issues
          .slice(0, 4)
          .map((iss) => `${iss.path.join(".") || "root"}: ${iss.message}`)
          .join("; ");
        const errObs = `TOOL_ARG_VALIDATION_ERROR (${tc.name}): ${issueText}. Hãy sửa tham số và gọi lại.`;
        trace.push({
          step,
          thought: llmRes.thought ? truncate(llmRes.thought, 260) : undefined,
          toolName: tc.name,
          argsSummary: summarizeArgs(tc.argumentsJson),
          observationSummary: truncate(`Tham số chưa hợp lệ (${issueText}) — Agent tự sửa`, 160),
          status: "retry_error",
          durationMs: Date.now() - toolStart,
          provider: llmRes.provider,
        });
        messages.push({ role: "tool", tool_call_id: tc.id, name: tc.name, content: errObs });
        continue;
      }

      try {
        const outcome = await tool.execute(parsed.data, { goal, scratchpad });
        trace.push({
          step,
          thought: llmRes.thought ? truncate(llmRes.thought, 260) : undefined,
          toolName: tc.name,
          argsSummary: summarizeArgs(tc.argumentsJson),
          observationSummary: truncate(outcome.observationSummary, 160),
          status: "ok",
          durationMs: Date.now() - toolStart,
          provider: llmRes.provider,
        });

        messages.push({
          role: "tool",
          tool_call_id: tc.id,
          name: tc.name,
          content: outcome.observation,
        });

        if (outcome.terminate) {
          return {
            stopReason: outcome.terminate.stopReason,
            assistantMessage: outcome.terminate.assistantMessage,
            diffSummary: outcome.terminate.diffSummary ?? [],
            trace,
            scratchpad,
            provider: llmRes.provider,
          };
        }
      } catch (toolErr: any) {
        const errMsg = String(toolErr?.message || toolErr);
        trace.push({
          step,
          thought: llmRes.thought ? truncate(llmRes.thought, 260) : undefined,
          toolName: tc.name,
          argsSummary: summarizeArgs(tc.argumentsJson),
          observationSummary: truncate(`Lỗi thực thi tool: ${errMsg}`, 160),
          status: "retry_error",
          durationMs: Date.now() - toolStart,
          provider: llmRes.provider,
        });
        messages.push({
          role: "tool",
          tool_call_id: tc.id,
          name: tc.name,
          content: `TOOL_EXECUTION_ERROR (${tc.name}): ${errMsg}`,
        });
      }
    }
  }

  return {
    stopReason: "MAX_STEPS_REACHED",
    assistantMessage:
      "Agent đã đạt giới hạn số bước suy luận trong lượt này. Bạn có thể kiểm tra bản nháp hiện tại ở cột phải hoặc gửi thêm hướng dẫn cụ thể hơn.",
    diffSummary: [],
    trace,
    scratchpad,
    provider: lastProvider,
  };
}
