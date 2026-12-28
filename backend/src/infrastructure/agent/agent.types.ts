import type { z } from "zod";

export type AgentToolAccess = "read" | "draft" | "interrupt";

export type AgentStopReason =
  | "AWAITING_HUMAN_APPROVAL"
  | "ANSWERED"
  | "NEED_CLARIFICATION"
  | "MAX_STEPS_REACHED"
  | "TIMEOUT"
  | "PROVIDER_BUDGET_EXCEEDED"
  | "FAILED";

export interface AgentGoal {
  objective: string;
  boardId: string;
  boardName: string;
  actorId: string;
  permissions: {
    canManageCards: boolean;
    canManageLabelsTopics: boolean;
    canManageAssignees: boolean;
    canManageSprints: boolean;
  };
  successCriteria: string[];
}

export interface AgentStepTrace {
  step: number;
  thought?: string;
  toolName: string;
  argsSummary: string;
  observationSummary: string;
  status: "ok" | "retry_error";
  durationMs: number;
  provider: string;
}

export interface AgentConversationMessage {
  role: "user" | "assistant";
  content: string;
}

export interface AgentSession<TScratchpad = Record<string, unknown>> {
  sessionId: string;
  boardId: string;
  actorId: string;
  history: AgentConversationMessage[];
  scratchpad: TScratchpad;
  updatedAt: string;
}

export interface AgentToolContext<TScratchpad = Record<string, unknown>> {
  goal: AgentGoal;
  scratchpad: TScratchpad;
}

export interface AgentToolOutcome {
  /** Compact observation fed back to the LLM */
  observation: string;
  /** Short human-readable summary for the Execution Trace UI */
  observationSummary: string;
  /** If set, signals the Harness to terminate the loop immediately */
  terminate?: {
    stopReason: AgentStopReason;
    assistantMessage: string;
    diffSummary?: string[];
  };
}

export interface AgentTool<TInput = any, TScratchpad = Record<string, unknown>> {
  name: string;
  description: string;
  access: AgentToolAccess;
  parametersSchema: z.ZodType<TInput>;
  /** JSON Schema for OpenAI/Gemini native function calling */
  jsonSchema: Record<string, unknown>;
  execute: (args: TInput, ctx: AgentToolContext<TScratchpad>) => Promise<AgentToolOutcome>;
}

export interface ToolCallingMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_call_id?: string;
  name?: string;
  tool_calls?: Array<{
    id: string;
    type: "function";
    function: {
      name: string;
      arguments: string;
    };
  }>;
}

export interface ToolCallingStepResult {
  thought?: string;
  content?: string | null;
  toolCalls: Array<{
    id: string;
    name: string;
    argumentsJson: string;
  }>;
  provider: string;
}

export interface AgentLoopResult<TScratchpad = Record<string, unknown>> {
  stopReason: AgentStopReason;
  assistantMessage: string;
  diffSummary: string[];
  trace: AgentStepTrace[];
  scratchpad: TScratchpad;
  provider?: string;
}
