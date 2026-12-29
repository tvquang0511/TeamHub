import { z } from "zod";
import prisma from "../../../infrastructure/database/prisma";
import type { AgentTool } from "../../../infrastructure/agent/agent.types";
import {
  type AgentCheck,
  type BoardTagSummary,
  type BulkCardPlan,
  type PlannedSprint,
  type RawDraftCardInput,
  bulkCardPlanSchema,
  parseMarkdownToRawCards,
  plannedSprintSchema,
  reconcilePlanWithBoard,
} from "../boardAiAgent.parser";

export interface BoardSnapshot {
  lists: Array<{ id: string; name: string; cardCount: number }>;
  topics: BoardTagSummary[];
  labels: BoardTagSummary[];
  sprints: Array<{ id: string; name: string; status: string; startDate?: string; endDate?: string }>;
  members: Array<{ userId: string; displayName: string; role: string }>;
}

export interface BoardAgentScratchpad {
  rawDocument: string | null;
  defaultListId: string;
  sprintId: string | null;
  draftPlan: BulkCardPlan | null;
  checks: AgentCheck[];
  boardSnapshot: BoardSnapshot;
}

export interface BoardCardSearchRow {
  id: string;
  title: string;
  listName: string;
  topicName: string | null;
  isDone: boolean;
  isCanceled: boolean;
  dueAt: Date | null;
}

export interface BoardAgentDataAdapter {
  searchCards: (params: {
    boardId: string;
    query?: string;
    listId?: string;
    status?: "all" | "done" | "undone" | "overdue";
  }) => Promise<BoardCardSearchRow[]>;
  listExistingCardTitles: (boardId: string) => Promise<string[]>;
}

export const defaultBoardAgentDataAdapter: BoardAgentDataAdapter = {
  searchCards: async ({ boardId, query, listId, status = "all" }) => {
    const now = new Date();
    const rows = await prisma.cards.findMany({
      where: {
        archivedAt: null,
        list: { boardId, archivedAt: null },
        ...(listId ? { listId } : {}),
        ...(query
          ? {
              OR: [
                { title: { contains: query, mode: "insensitive" } },
                { description: { contains: query, mode: "insensitive" } },
              ],
            }
          : {}),
        ...(status === "done"
          ? { isDone: true }
          : status === "undone"
            ? { isDone: false, isCanceled: false }
            : status === "overdue"
              ? { isDone: false, isCanceled: false, dueAt: { lt: now } }
              : {}),
      },
      orderBy: [{ createdAt: "desc" }],
      take: 25,
      select: {
        id: true,
        title: true,
        isDone: true,
        isCanceled: true,
        dueAt: true,
        list: { select: { name: true } },
        topic: { select: { name: true } },
      },
    });

    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      listName: r.list.name,
      topicName: r.topic?.name ?? null,
      isDone: r.isDone,
      isCanceled: r.isCanceled,
      dueAt: r.dueAt,
    }));
  },

  listExistingCardTitles: async (boardId: string) => {
    const rows = await prisma.cards.findMany({
      where: { archivedAt: null, list: { boardId, archivedAt: null } },
      select: { title: true },
      take: 200,
    });
    return rows.map((r) => r.title);
  },
};

function summarizeDraftPlan(plan: BulkCardPlan, snapshot: BoardSnapshot): string {
  const listNameById = new Map(snapshot.lists.map((l) => [l.id, l.name]));
  const sprintLine = plan.plannedSprint
    ? `PlannedSprint: NEW "${plan.plannedSprint.name}" (start=${plan.plannedSprint.startDate}, ${plan.plannedSprint.durationWeeks}w)`
    : plan.sprintId
      ? `SprintId: ${plan.sprintId}`
      : "Sprint: none";
  const lines = plan.cards.map((c, idx) => {
    const items = c.checklists.reduce((s, cl) => s + cl.items.length, 0);
    const dueStr = c.dueAt ? c.dueAt.slice(0, 10) : "none";
    return `#${idx + 1} [${c.selected ? "x" : " "}] "${c.title}" | list=${listNameById.get(c.listId) ?? c.listId} | due=${dueStr} | topic=${c.topicName ?? "none"} | labels=[${c.labelNames.join(", ")}] | checklists=${items}`;
  });
  return `DraftPlan (${plan.cards.length} cards, ${sprintLine}):\n${lines.join("\n")}`;
}

export function createBoardAgentTools(
  adapter: BoardAgentDataAdapter = defaultBoardAgentDataAdapter,
): AgentTool<any, BoardAgentScratchpad>[] {
  const validateInternal = async (
    boardId: string,
    scratchpad: BoardAgentScratchpad,
  ): Promise<{ valid: boolean; errors: string[]; checks: AgentCheck[] }> => {
    if (!scratchpad.draftPlan) {
      return { valid: false, errors: ["Chưa có bản nháp draftPlan nào trong bộ nhớ."], checks: [] };
    }

    const parsed = bulkCardPlanSchema.safeParse(scratchpad.draftPlan);
    const errors: string[] = [];
    if (!parsed.success) {
      for (const issue of parsed.error.issues.slice(0, 6)) {
        errors.push(`${issue.path.join(".")}: ${issue.message}`);
      }
    }

    const validListIds = new Set(scratchpad.boardSnapshot.lists.map((l) => l.id));
    scratchpad.draftPlan.cards.forEach((c, idx) => {
      if (!validListIds.has(c.listId)) {
        errors.push(`Card #${idx + 1} ("${c.title}") có listId không thuộc board.`);
      }
    });

    // Check potential duplicates against existing cards on board
    const existingTitles = await adapter.listExistingCardTitles(boardId);
    const existingLower = new Set(existingTitles.map((t) => t.trim().toLowerCase()));
    const dupes = scratchpad.draftPlan.cards
      .filter((c) => c.selected && existingLower.has(c.title.trim().toLowerCase()))
      .map((c) => c.title);

    const checks: AgentCheck[] = [...scratchpad.checks.filter((c) => !c.message.startsWith("Cảnh báo trùng thẻ:"))];
    if (dupes.length > 0) {
      checks.push({
        level: "warning",
        message: `Cảnh báo trùng thẻ: ${dupes.length} thẻ đã có tiêu đề giống trên bảng (${dupes.slice(0, 3).join(", ")}).`,
      });
    }
    scratchpad.checks = checks;

    return { valid: errors.length === 0, errors, checks };
  };

  // 1. READ: get_board_overview
  const getBoardOverviewTool: AgentTool<Record<string, never>, BoardAgentScratchpad> = {
    name: "get_board_overview",
    description: "Đọc cấu trúc hiện tại của Board: danh sách cột (Lists), Chủ đề (Topics), Nhãn (Labels), Sprints và Thành viên.",
    access: "read",
    parametersSchema: z.object({}),
    jsonSchema: { type: "object", properties: {}, additionalProperties: false },
    execute: async (_args, { scratchpad }) => {
      const s = scratchpad.boardSnapshot;
      const obs = JSON.stringify({
        lists: s.lists,
        activeTopics: s.topics.filter((t) => !t.isArchived).map((t) => t.name),
        archivedTopics: s.topics.filter((t) => t.isArchived).map((t) => t.name),
        activeLabels: s.labels.filter((l) => !l.isArchived).map((l) => l.name),
        sprints: s.sprints,
        members: s.members.map((m) => `${m.displayName} (${m.role})`),
      });
      return {
        observation: obs,
        observationSummary: `Đọc board: ${s.lists.length} cột, ${s.topics.length} chủ đề, ${s.labels.length} nhãn`,
      };
    },
  };

  // 2. READ: search_board_cards
  const searchCardsSchema = z.object({
    query: z.string().max(120).optional(),
    listId: z.string().uuid().optional(),
    status: z.enum(["all", "done", "undone", "overdue"]).optional().default("all"),
  });

  const searchBoardCardsTool: AgentTool<z.infer<typeof searchCardsSchema>, BoardAgentScratchpad> = {
    name: "search_board_cards",
    description:
      "Tìm kiếm hoặc liệt kê các thẻ đang có trên Board (lọc theo từ khóa, cột hoặc trạng thái done/undone/overdue) để tránh tạo trùng hoặc trả lời câu hỏi tiến độ.",
    access: "read",
    parametersSchema: searchCardsSchema,
    jsonSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Từ khóa tìm kiếm trong tiêu đề/mô tả thẻ" },
        listId: { type: "string", description: "UUID của cột muốn lọc (tùy chọn)" },
        status: { type: "string", enum: ["all", "done", "undone", "overdue"], description: "Trạng thái thẻ" },
      },
    },
    execute: async (args, { goal }) => {
      const cards = await adapter.searchCards({
        boardId: goal.boardId,
        query: args.query,
        listId: args.listId,
        status: args.status,
      });
      const compact = cards.map((c) => ({
        title: c.title,
        list: c.listName,
        topic: c.topicName,
        isDone: c.isDone,
        dueAt: c.dueAt ? c.dueAt.toISOString().slice(0, 10) : null,
      }));
      return {
        observation: JSON.stringify({ count: compact.length, cards: compact }),
        observationSummary: `Tìm thấy ${compact.length} thẻ trên bảng (status=${args.status ?? "all"})`,
      };
    },
  };

  // 3. DRAFT: extract_markdown_roadmap
  const extractMarkdownTool: AgentTool<Record<string, never>, BoardAgentScratchpad> = {
    name: "extract_markdown_roadmap",
    description:
      "Bóc tách nguyên văn 100% tài liệu Markdown lộ trình mà người dùng vừa gửi (giữ đủ toàn bộ Checklist, Deliverables và Comment template) vào bộ nhớ draftPlan.",
    access: "draft",
    parametersSchema: z.object({}),
    jsonSchema: { type: "object", properties: {}, additionalProperties: false },
    execute: async (_args, { scratchpad }) => {
      if (!scratchpad.rawDocument) {
        return {
          observation: "NO_RAW_DOCUMENT: Không có tài liệu Markdown gốc trong bộ nhớ. Hãy dùng propose_draft_cards.",
          observationSummary: "Không có tài liệu Markdown gốc",
        };
      }
      const rawCards = parseMarkdownToRawCards(scratchpad.rawDocument, scratchpad.defaultListId);
      if (rawCards.length === 0) {
        return {
          observation:
            "NO_STRUCTURED_CARDS: Tài liệu không theo định dạng ## CARD. Hãy dùng propose_draft_cards để tự lập thẻ.",
          observationSummary: "Tài liệu không theo cấu trúc Markdown chuẩn",
        };
      }
      const { plan, checks } = reconcilePlanWithBoard({
        rawCards,
        boardLists: scratchpad.boardSnapshot.lists,
        boardTopics: scratchpad.boardSnapshot.topics,
        boardLabels: scratchpad.boardSnapshot.labels,
        defaultListId: scratchpad.defaultListId,
        sprintId: scratchpad.sprintId,
      });
      scratchpad.draftPlan = plan;
      scratchpad.checks = checks;
      const totalItems = plan.cards.reduce(
        (s, c) => s + c.checklists.reduce((a, cl) => a + cl.items.length, 0),
        0,
      );
      return {
        observation: summarizeDraftPlan(plan, scratchpad.boardSnapshot),
        observationSummary: `Bóc tách nguyên văn ${plan.cards.length} thẻ (${totalItems} mục checklist)`,
      };
    },
  };

  // 4. DRAFT: propose_draft_cards
  const cardInputSchema = z.object({
    title: z.string().min(1).max(200),
    description: z.string().max(4800).optional().default(""),
    listId: z.string().optional(),
    dueAt: z.string().nullable().optional(),
    topicName: z.string().nullable().optional(),
    labelNames: z.array(z.string()).max(5).optional().default([]),
    checklists: z
      .array(
        z.object({
          title: z.string().min(1).max(200),
          items: z.array(z.string().min(1).max(200)).max(50),
        }),
      )
      .max(5)
      .optional()
      .default([]),
    initialComment: z.string().max(4000).nullable().optional(),
  });

  const proposeSchema = z.object({
    cards: z.array(cardInputSchema).min(1).max(30),
    sprintId: z.string().uuid().nullable().optional(),
    plannedSprint: plannedSprintSchema.nullable().optional(),
  });

  const proposeDraftCardsTool: AgentTool<z.infer<typeof proposeSchema>, BoardAgentScratchpad> = {
    name: "propose_draft_cards",
    description:
      "Tạo mới toàn bộ danh sách thẻ dự kiến vào bộ nhớ draftPlan (hỗ trợ đặt ngày hạn chót dueAt dạng YYYY-MM-DD cho từng thẻ và tùy chọn tạo Sprint mới plannedSprint).",
    access: "draft",
    parametersSchema: proposeSchema,
    jsonSchema: {
      type: "object",
      required: ["cards"],
      properties: {
        sprintId: { type: ["string", "null"], description: "UUID Sprint có sẵn (nếu không tạo Sprint mới)" },
        plannedSprint: {
          type: ["object", "null"],
          description: "Đề xuất tạo Sprint mới nếu người dùng muốn tạo thẻ cho Sprint sau chưa tồn tại",
          properties: {
            name: { type: "string", description: "Tên Sprint mới (vd: Sprint 2)" },
            startDate: { type: "string", description: "Ngày bắt đầu dạng YYYY-MM-DD" },
            durationWeeks: { type: "integer", description: "Số tuần (1-4)" },
          },
          required: ["name", "startDate"],
        },
        cards: {
          type: "array",
          items: {
            type: "object",
            required: ["title"],
            properties: {
              title: { type: "string" },
              description: { type: "string" },
              listId: { type: "string" },
              dueAt: { type: ["string", "null"], description: "Ngày hạn chót dạng YYYY-MM-DD hoặc ISO datetime" },
              topicName: { type: ["string", "null"] },
              labelNames: { type: "array", items: { type: "string" } },
              checklists: {
                type: "array",
                items: {
                  type: "object",
                  required: ["title", "items"],
                  properties: {
                    title: { type: "string" },
                    items: { type: "array", items: { type: "string" } },
                  },
                },
              },
              initialComment: { type: ["string", "null"] },
            },
          },
        },
      },
    },
    execute: async (args, { scratchpad }) => {
      const nextSprintId = args.plannedSprint
        ? null
        : args.sprintId !== undefined
          ? args.sprintId
          : scratchpad.sprintId;
      scratchpad.sprintId = nextSprintId;
      const { plan, checks } = reconcilePlanWithBoard({
        rawCards: args.cards as RawDraftCardInput[],
        boardLists: scratchpad.boardSnapshot.lists,
        boardTopics: scratchpad.boardSnapshot.topics,
        boardLabels: scratchpad.boardSnapshot.labels,
        defaultListId: scratchpad.defaultListId,
        sprintId: nextSprintId,
        plannedSprint: (args.plannedSprint ?? null) as PlannedSprint | null,
      });
      scratchpad.draftPlan = plan;
      scratchpad.checks = checks;
      return {
        observation: summarizeDraftPlan(plan, scratchpad.boardSnapshot),
        observationSummary: `Đề xuất ${plan.cards.length} thẻ mới vào bản nháp`,
      };
    },
  };

  // 5. DRAFT: modify_draft_cards (Surgical updates saving ~85% tokens!)
  const modifySchema = z.object({
    removeIndexes: z.array(z.number().int().positive()).optional(),
    patches: z
      .array(
        z.object({
          index: z.number().int().positive(),
          selected: z.boolean().optional(),
          title: z.string().min(1).max(200).optional(),
          description: z.string().max(4800).optional(),
          listId: z.string().optional(),
          dueAt: z.string().nullable().optional(),
          topicName: z.string().nullable().optional(),
          labelNames: z.array(z.string()).max(5).optional(),
          initialComment: z.string().max(4000).nullable().optional(),
        }),
      )
      .optional(),
    addCards: z.array(cardInputSchema).optional(),
    setDefaultListId: z.string().uuid().optional(),
    setSprintId: z.string().uuid().nullable().optional(),
    setPlannedSprint: plannedSprintSchema.nullable().optional(),
  });

  const modifyDraftCardsTool: AgentTool<z.infer<typeof modifySchema>, BoardAgentScratchpad> = {
    name: "modify_draft_cards",
    description:
      "Chỉnh sửa trực tiếp từng thẻ trong bản nháp hiện có theo số thứ tự (index bắt đầu từ 1): xóa thẻ, đổi cột, đặt/đổi hạn chót dueAt (YYYY-MM-DD), đổi topic/label, sửa tiêu đề/mô tả, thêm thẻ mới hoặc đặt Sprint có sẵn / tạo Sprint mới (setPlannedSprint).",
    access: "draft",
    parametersSchema: modifySchema,
    jsonSchema: {
      type: "object",
      properties: {
        removeIndexes: { type: "array", items: { type: "integer" }, description: "Danh sách số thứ tự thẻ (1-based) cần xóa" },
        patches: {
          type: "array",
          items: {
            type: "object",
            required: ["index"],
            properties: {
              index: { type: "integer", description: "Số thứ tự thẻ (1-based)" },
              selected: { type: "boolean" },
              title: { type: "string" },
              description: { type: "string" },
              listId: { type: "string" },
              dueAt: { type: ["string", "null"], description: "Ngày hạn chót dạng YYYY-MM-DD hoặc null để xóa hạn" },
              topicName: { type: ["string", "null"] },
              labelNames: { type: "array", items: { type: "string" } },
              initialComment: { type: ["string", "null"] },
            },
          },
        },
        addCards: { type: "array", items: { type: "object" } },
        setDefaultListId: { type: "string" },
        setSprintId: { type: ["string", "null"] },
        setPlannedSprint: {
          type: ["object", "null"],
          description: "Đề xuất tạo Sprint mới (vd: Sprint sau) và gán các thẻ vào Sprint này",
          properties: {
            name: { type: "string" },
            startDate: { type: "string", description: "YYYY-MM-DD" },
            durationWeeks: { type: "integer" },
          },
          required: ["name", "startDate"],
        },
      },
    },
    execute: async (args, { scratchpad }) => {
      if (!scratchpad.draftPlan) {
        return {
          observation: "NO_DRAFT_PLAN: Chưa có bản nháp để sửa. Hãy gọi extract_markdown_roadmap hoặc propose_draft_cards trước.",
          observationSummary: "Chưa có bản nháp để chỉnh sửa",
        };
      }

      const existingTopicColors = new Map(
        scratchpad.draftPlan.topics.map((t) => [t.name.toLowerCase(), t.color]),
      );
      const existingLabelColors = new Map(
        scratchpad.draftPlan.labels.map((l) => [l.name.toLowerCase(), l.color]),
      );

      let cards: RawDraftCardInput[] = scratchpad.draftPlan.cards.map((c) => ({ ...c }));

      if (args.patches) {
        for (const p of args.patches) {
          const i = p.index - 1;
          if (i < 0 || i >= cards.length) continue;
          cards[i] = {
            ...cards[i],
            ...(p.selected !== undefined ? { selected: p.selected } : {}),
            ...(p.title !== undefined ? { title: p.title } : {}),
            ...(p.description !== undefined ? { description: p.description } : {}),
            ...(p.listId !== undefined ? { listId: p.listId } : {}),
            ...(p.dueAt !== undefined ? { dueAt: p.dueAt } : {}),
            ...(p.topicName !== undefined ? { topicName: p.topicName } : {}),
            ...(p.labelNames !== undefined ? { labelNames: p.labelNames } : {}),
            ...(p.initialComment !== undefined ? { initialComment: p.initialComment } : {}),
          };
        }
      }

      if (args.removeIndexes && args.removeIndexes.length > 0) {
        const toRemove = new Set(args.removeIndexes);
        cards = cards.filter((_, idx) => !toRemove.has(idx + 1));
      }

      if (args.addCards && args.addCards.length > 0) {
        cards = [...cards, ...(args.addCards as RawDraftCardInput[])];
      }

      const nextDefaultListId = args.setDefaultListId ?? scratchpad.defaultListId;
      const nextPlannedSprint =
        args.setPlannedSprint !== undefined
          ? args.setPlannedSprint
          : args.setSprintId !== undefined
            ? null
            : scratchpad.draftPlan.plannedSprint ?? null;
      const nextSprintId = nextPlannedSprint
        ? null
        : args.setSprintId !== undefined
          ? args.setSprintId
          : scratchpad.sprintId;
      scratchpad.defaultListId = nextDefaultListId;
      scratchpad.sprintId = nextSprintId;

      const { plan, checks } = reconcilePlanWithBoard({
        rawCards: cards,
        boardLists: scratchpad.boardSnapshot.lists,
        boardTopics: scratchpad.boardSnapshot.topics,
        boardLabels: scratchpad.boardSnapshot.labels,
        defaultListId: nextDefaultListId,
        sprintId: nextSprintId,
        plannedSprint: nextPlannedSprint as PlannedSprint | null,
        existingTopicColors,
        existingLabelColors,
      });
      scratchpad.draftPlan = plan;
      scratchpad.checks = checks;

      return {
        observation: summarizeDraftPlan(plan, scratchpad.boardSnapshot),
        observationSummary: `Cập nhật bản nháp: còn ${plan.cards.length} thẻ`,
      };
    },
  };

  // 6. VERIFY: validate_draft_plan
  const validateDraftPlanTool: AgentTool<Record<string, never>, BoardAgentScratchpad> = {
    name: "validate_draft_plan",
    description:
      "Kiểm định toàn bộ bản nháp draftPlan (Zod schema, cột hợp lệ, trùng lặp với thẻ đang có trên bảng). Nên gọi trước khi trình người dùng phê duyệt.",
    access: "draft",
    parametersSchema: z.object({}),
    jsonSchema: { type: "object", properties: {}, additionalProperties: false },
    execute: async (_args, { goal, scratchpad }) => {
      const res = await validateInternal(goal.boardId, scratchpad);
      return {
        observation: JSON.stringify(res),
        observationSummary: res.valid
          ? `Kiểm định đạt 100% (${res.checks.length} mục kiểm tra)`
          : `Phát hiện ${res.errors.length} lỗi cần tự sửa`,
      };
    },
  };

  // 7. INTERRUPT: request_human_approval
  const approvalSchema = z.object({
    assistantMessage: z.string().min(1),
    diffSummary: z.array(z.string()).optional().default([]),
  });

  const requestHumanApprovalTool: AgentTool<z.infer<typeof approvalSchema>, BoardAgentScratchpad> = {
    name: "request_human_approval",
    description:
      "Kết thúc suy luận và trình bản nháp draftPlan cho con người kiểm tra, chỉnh sửa hoặc bấm Chốt tạo lên Board.",
    access: "interrupt",
    parametersSchema: approvalSchema,
    jsonSchema: {
      type: "object",
      required: ["assistantMessage"],
      properties: {
        assistantMessage: {
          type: "string",
          description: "Lời giải thích ngắn gọn bằng Tiếng Việt về bản nháp và câu hỏi chốt với người dùng",
        },
        diffSummary: {
          type: "array",
          items: { type: "string" },
          description: "Danh sách ngắn gọn các thay đổi vừa thực hiện",
        },
      },
    },
    execute: async (args, { goal, scratchpad }) => {
      const validation = await validateInternal(goal.boardId, scratchpad);
      if (!validation.valid) {
        return {
          observation: `PLAN_INVALID_CANNOT_APPROVE: ${validation.errors.join("; ")}. Hãy dùng modify_draft_cards để sửa các lỗi trên trước khi gọi lại request_human_approval.`,
          observationSummary: `Bị chặn chốt vì còn ${validation.errors.length} lỗi — Agent tự sửa`,
        };
      }
      return {
        observation: "APPROVAL_REQUESTED",
        observationSummary: `Trình bản nháp (${scratchpad.draftPlan?.cards.length ?? 0} thẻ) chờ người dùng phê duyệt`,
        terminate: {
          stopReason: "AWAITING_HUMAN_APPROVAL",
          assistantMessage: args.assistantMessage,
          diffSummary: args.diffSummary,
        },
      };
    },
  };

  // 8. INTERRUPT: reply_or_clarify
  const replySchema = z.object({
    mode: z.enum(["answered", "need_clarification"]),
    assistantMessage: z.string().min(1),
  });

  const replyOrClarifyTool: AgentTool<z.infer<typeof replySchema>, BoardAgentScratchpad> = {
    name: "reply_or_clarify",
    description:
      "Dùng để trả lời câu hỏi tra cứu Board (không tạo thẻ) hoặc hỏi làm rõ khi yêu cầu của người dùng còn mơ hồ.",
    access: "interrupt",
    parametersSchema: replySchema,
    jsonSchema: {
      type: "object",
      required: ["mode", "assistantMessage"],
      properties: {
        mode: { type: "string", enum: ["answered", "need_clarification"] },
        assistantMessage: { type: "string", description: "Câu trả lời hoặc câu hỏi làm rõ bằng Tiếng Việt" },
      },
    },
    execute: async (args) => ({
      observation: "REPLIED",
      observationSummary:
        args.mode === "answered" ? "Đã trả lời câu hỏi về Board" : "Yêu cầu người dùng làm rõ thêm",
      terminate: {
        stopReason: args.mode === "answered" ? "ANSWERED" : "NEED_CLARIFICATION",
        assistantMessage: args.assistantMessage,
        diffSummary: [],
      },
    }),
  };

  return [
    getBoardOverviewTool,
    searchBoardCardsTool,
    extractMarkdownTool,
    proposeDraftCardsTool,
    modifyDraftCardsTool,
    validateDraftPlanTool,
    requestHumanApprovalTool,
    replyOrClarifyTool,
  ];
}
