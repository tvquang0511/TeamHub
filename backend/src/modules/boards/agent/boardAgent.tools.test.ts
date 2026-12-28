import { describe, expect, it } from "vitest";
import { runAgentLoop, type AgentLlmCaller } from "../../../infrastructure/agent/agent.harness";
import type { AgentGoal, ToolCallingStepResult } from "../../../infrastructure/agent/agent.types";
import {
  type BoardAgentDataAdapter,
  type BoardAgentScratchpad,
  createBoardAgentTools,
} from "./boardAgent.tools";

const LIST_1 = "11111111-1111-4111-8111-111111111111";
const LIST_2 = "22222222-2222-4222-8222-222222222222";

const mockGoal: AgentGoal = {
  objective: "Lập kế hoạch và kiểm tra thẻ trên board",
  boardId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  boardName: "TeamHub Dev",
  actorId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  permissions: {
    canManageCards: true,
    canManageLabelsTopics: true,
    canManageAssignees: true,
    canManageSprints: true,
  },
  successCriteria: ["Draft plan hợp lệ và chờ con người phê duyệt"],
};

const makeScratchpad = (rawDocument: string | null = null): BoardAgentScratchpad => ({
  rawDocument,
  defaultListId: LIST_1,
  sprintId: null,
  draftPlan: null,
  checks: [],
  boardSnapshot: {
    lists: [
      { id: LIST_1, name: "To Do", cardCount: 2 },
      { id: LIST_2, name: "In Progress", cardCount: 1 },
    ],
    topics: [{ id: "t1", name: "AI Engineering", color: "#2563EB", isArchived: false }],
    labels: [{ id: "l1", name: "Core", color: "#EF4444", isArchived: false }],
    sprints: [],
    members: [{ userId: "u1", displayName: "Quang", role: "OWNER" }],
  },
});

const mockAdapter: BoardAgentDataAdapter = {
  searchCards: async () => [
    {
      id: "c1",
      title: "Setup Docker",
      listName: "To Do",
      topicName: "AI Engineering",
      isDone: false,
      isCanceled: false,
      dueAt: new Date("2026-01-01T00:00:00Z"),
    },
  ],
  listExistingCardTitles: async () => ["Setup Docker"],
};

function makeScriptedLlm(steps: ToolCallingStepResult[]): AgentLlmCaller {
  let idx = 0;
  return {
    runToolCallingStep: async () => {
      const next = steps[idx++];
      if (!next) throw new Error("Unexpected extra LLM step");
      return next;
    },
  };
}

describe("TeamHub Agent Harness + Board Tools", () => {
  it("runs multi-step ReAct loop: extract -> modify -> validate -> human approval", async () => {
    const doc = `## CARD 01 – Build RAG\n**Topic:** AI Engineering\n### Checklist\n- [ ] Setup pgvector\n\n## CARD 02 – Temp Card\n### Checklist\n- [ ] Remove me`;
    const scratchpad = makeScratchpad(doc);
    const tools = createBoardAgentTools(mockAdapter);

    const llm = makeScriptedLlm([
      {
        thought: "Tài liệu có định dạng Markdown chuẩn, gọi extract_markdown_roadmap trước.",
        toolCalls: [{ id: "1", name: "extract_markdown_roadmap", argumentsJson: "{}" }],
        provider: "fitai",
      },
      {
        thought: "Xóa card số 2 và chuyển card 1 sang cột In Progress.",
        toolCalls: [
          {
            id: "2",
            name: "modify_draft_cards",
            argumentsJson: JSON.stringify({
              removeIndexes: [2],
              patches: [{ index: 1, listId: LIST_2 }],
            }),
          },
        ],
        provider: "fitai",
      },
      {
        thought: "Trình kế hoạch cho người dùng duyệt.",
        toolCalls: [
          {
            id: "3",
            name: "request_human_approval",
            argumentsJson: JSON.stringify({
              assistantMessage: "Đã chuẩn bị 1 thẻ ở cột In Progress, mời bạn chốt!",
              diffSummary: ["Đã bỏ CARD 02", "Chuyển CARD 01 sang In Progress"],
            }),
          },
        ],
        provider: "fitai",
      },
    ]);

    const res = await runAgentLoop({
      goal: mockGoal,
      systemPrompt: "sys",
      userPrompt: "user",
      tools,
      scratchpad,
      llm,
      maxSteps: 6,
    });

    expect(res.stopReason).toBe("AWAITING_HUMAN_APPROVAL");
    expect(res.trace).toHaveLength(3);
    expect(res.scratchpad.draftPlan?.cards).toHaveLength(1);
    expect(res.scratchpad.draftPlan?.cards[0].listId).toBe(LIST_2);
    expect(res.diffSummary).toEqual(["Đã bỏ CARD 02", "Chuyển CARD 01 sang In Progress"]);
  });

  it("self-corrects when agent calls request_human_approval before creating a draft plan", async () => {
    const scratchpad = makeScratchpad(null);
    const tools = createBoardAgentTools(mockAdapter);

    const llm = makeScriptedLlm([
      // Step 1: Agent prematurely tries to request approval with empty draftPlan
      {
        thought: "Thử chốt ngay.",
        toolCalls: [
          {
            id: "1",
            name: "request_human_approval",
            argumentsJson: JSON.stringify({ assistantMessage: "Chốt nhé" }),
          },
        ],
        provider: "fitai",
      },
      // Step 2: Receives PLAN_INVALID_CANNOT_APPROVE observation -> self-corrects by proposing cards
      {
        thought: "Chưa có draftPlan, cần gọi propose_draft_cards trước.",
        toolCalls: [
          {
            id: "2",
            name: "propose_draft_cards",
            argumentsJson: JSON.stringify({
              cards: [{ title: "Build Agent Harness", topicName: "AI Engineering", labelNames: ["Core"] }],
            }),
          },
        ],
        provider: "fitai",
      },
      // Step 3: Requests approval again -> succeeds
      {
        thought: "Giờ đã có bản nháp hợp lệ, trình người dùng duyệt.",
        toolCalls: [
          {
            id: "3",
            name: "request_human_approval",
            argumentsJson: JSON.stringify({ assistantMessage: "Mình đã tạo 1 thẻ nháp, bạn kiểm tra nhé!" }),
          },
        ],
        provider: "fitai",
      },
    ]);

    const res = await runAgentLoop({
      goal: mockGoal,
      systemPrompt: "sys",
      userPrompt: "Tạo 1 thẻ về Agent Harness",
      tools,
      scratchpad,
      llm,
      maxSteps: 5,
    });

    expect(res.stopReason).toBe("AWAITING_HUMAN_APPROVAL");
    expect(res.trace).toHaveLength(3);
    expect(res.scratchpad.draftPlan?.cards[0].title).toBe("Build Agent Harness");
  });

  it("handles read-only board Q&A via search_board_cards + reply_or_clarify", async () => {
    const scratchpad = makeScratchpad(null);
    const tools = createBoardAgentTools(mockAdapter);

    const llm = makeScriptedLlm([
      {
        thought: "Người dùng hỏi thẻ quá hạn, gọi search_board_cards.",
        toolCalls: [
          {
            id: "1",
            name: "search_board_cards",
            argumentsJson: JSON.stringify({ status: "overdue" }),
          },
        ],
        provider: "fitai",
      },
      {
        thought: "Trả lời người dùng từ kết quả tìm được.",
        toolCalls: [
          {
            id: "2",
            name: "reply_or_clarify",
            argumentsJson: JSON.stringify({
              mode: "answered",
              assistantMessage: "Hiện có 1 thẻ quá hạn: Setup Docker (cột To Do).",
            }),
          },
        ],
        provider: "fitai",
      },
    ]);

    const res = await runAgentLoop({
      goal: mockGoal,
      systemPrompt: "sys",
      userPrompt: "Có thẻ nào quá hạn không?",
      tools,
      scratchpad,
      llm,
    });

    expect(res.stopReason).toBe("ANSWERED");
    expect(res.assistantMessage).toContain("Setup Docker");
    expect(res.scratchpad.draftPlan).toBeNull();
  });

  it("stops safely with MAX_STEPS_REACHED when loop exceeds budget", async () => {
    const scratchpad = makeScratchpad(null);
    const tools = createBoardAgentTools(mockAdapter);

    const llm = makeScriptedLlm([
      { toolCalls: [{ id: "1", name: "get_board_overview", argumentsJson: "{}" }], provider: "fitai" },
      { toolCalls: [{ id: "2", name: "get_board_overview", argumentsJson: "{}" }], provider: "fitai" },
    ]);

    const res = await runAgentLoop({
      goal: mockGoal,
      systemPrompt: "sys",
      userPrompt: "loop",
      tools,
      scratchpad,
      llm,
      maxSteps: 2,
    });

    expect(res.stopReason).toBe("MAX_STEPS_REACHED");
    expect(res.trace).toHaveLength(2);
  });
});
