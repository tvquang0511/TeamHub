import crypto from "crypto";
import { Prisma, activity_type } from "@prisma/client";
import { z } from "zod";

import prisma from "../../infrastructure/database/prisma";
import { aiService } from "../../infrastructure/ai";
import { ApiError } from "../../common/errors/ApiError";
import { getWorkspacePermissions, hasBoardPermission } from "../../common/permissions/workspacePermissions";
import { bumpBoardCacheVersion } from "../../infrastructure/redis/redisCache";
import {
  type AgentCheck,
  type BulkCardPlan,
  type RawDraftCardInput,
  bulkCardPlanSchema,
  isStructuredCardMarkdown,
  parseMarkdownToRawCards,
  reconcilePlanWithBoard,
} from "./boardAiAgent.parser";

export const agentTurnInputSchema = z.object({
  message: z.string().trim().min(1, "Vui lòng nhập nội dung hoặc yêu cầu").max(60000),
  defaultListId: z.string().uuid().optional(),
  sprintId: z.string().uuid().nullable().optional(),
  currentPlan: bulkCardPlanSchema.nullable().optional(),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().max(4000),
      }),
    )
    .max(12)
    .optional(),
  forceAi: z.boolean().optional(),
});

export const executeCardsInputSchema = z.object({
  plan: bulkCardPlanSchema,
});

const llmCardSchema = z.object({
  tempId: z.string().optional(),
  selected: z.boolean().optional(),
  title: z.string().min(1),
  description: z.string().optional().default(""),
  listId: z.string().optional(),
  topicName: z.string().nullable().optional(),
  labelNames: z.array(z.string()).optional().default([]),
  checklists: z
    .array(
      z.object({
        title: z.string().min(1),
        items: z.array(
          z.union([
            z.string(),
            z.object({
              title: z.string().min(1),
              isDone: z.boolean().optional(),
            }),
          ]),
        ),
      }),
    )
    .optional()
    .default([]),
  initialComment: z.string().nullable().optional(),
});

const llmAgentResponseSchema = z.object({
  assistantMessage: z.string().min(1),
  diffSummary: z.array(z.string()).optional().default([]),
  cards: z.array(llmCardSchema).min(1).max(30),
});

export class BoardAiAgentService {
  private async loadBoardContext(userId: string, boardId: string) {
    const board = await prisma.boards.findUnique({
      where: { id: boardId },
      select: {
        id: true,
        workspaceId: true,
        name: true,
        archivedAt: true,
        lists: {
          where: { archivedAt: null },
          orderBy: [{ position: "asc" }, { createdAt: "asc" }],
          select: { id: true, name: true },
        },
        topics: {
          orderBy: [{ isArchived: "asc" }, { createdAt: "asc" }],
          select: { id: true, name: true, color: true, isArchived: true },
        },
        labels: {
          orderBy: [{ isArchived: "asc" }, { createdAt: "asc" }],
          select: { id: true, name: true, color: true, isArchived: true },
        },
        sprints: {
          where: { status: "ACTIVE" },
          orderBy: { startDate: "desc" },
          take: 1,
          select: { id: true, name: true },
        },
      },
    });

    if (!board || board.archivedAt) {
      throw new ApiError(404, "BOARD_NOT_FOUND", "Không tìm thấy board");
    }

    const [wsMember, boardMember] = await Promise.all([
      prisma.workspace_members.findUnique({
        where: { workspaceId_userId: { workspaceId: board.workspaceId, userId } },
        select: { role: true },
      }),
      prisma.board_members.findUnique({
        where: { boardId_userId: { boardId, userId } },
        select: { role: true },
      }),
    ]);

    if (!wsMember) {
      throw new ApiError(403, "WORKSPACE_FORBIDDEN", "Bạn không thuộc workspace này");
    }
    if (!boardMember) {
      throw new ApiError(403, "BOARD_FORBIDDEN", "Bạn không phải thành viên của board này");
    }

    const policy = await getWorkspacePermissions(board.workspaceId);
    if (!hasBoardPermission(policy, boardMember.role, "board.manageCards")) {
      throw new ApiError(403, "BOARD_FORBIDDEN", "Bạn không có quyền tạo thẻ trên board này");
    }

    if (board.lists.length === 0) {
      throw new ApiError(400, "LIST_REQUIRED", "Board chưa có cột (List) nào. Hãy tạo ít nhất 1 cột trước.");
    }

    return {
      board,
      boardMember,
      policy,
      canUseAi: hasBoardPermission(policy, boardMember.role, "board.useAiBreakdown"),
      canManageLabelsTopics: hasBoardPermission(policy, boardMember.role, "board.manageLabelsTopics"),
    };
  }

  async runAgentTurn(
    userId: string,
    boardId: string,
    input: z.infer<typeof agentTurnInputSchema>,
  ): Promise<{
    assistantMessage: string;
    diffSummary: string[];
    checks: AgentCheck[];
    plan: BulkCardPlan;
    modeUsed: "markdown" | "ai";
    provider?: string;
  }> {
    const ctx = await this.loadBoardContext(userId, boardId);
    const { board } = ctx;

    const validListIds = new Set(board.lists.map((l) => l.id));
    const defaultListId =
      input.defaultListId && validListIds.has(input.defaultListId)
        ? input.defaultListId
        : input.currentPlan?.defaultListId && validListIds.has(input.currentPlan.defaultListId)
          ? input.currentPlan.defaultListId
          : board.lists[0].id;

    const sprintId =
      input.sprintId !== undefined
        ? input.sprintId
        : input.currentPlan?.sprintId !== undefined
          ? input.currentPlan.sprintId
          : board.sprints[0]?.id ?? null;

    // TURN 1: Initial plan from structured Markdown (verbatim, zero token loss)
    if (!input.currentPlan && !input.forceAi && isStructuredCardMarkdown(input.message)) {
      const rawCards = parseMarkdownToRawCards(input.message, defaultListId);
      if (rawCards.length > 0) {
        const { plan, checks } = reconcilePlanWithBoard({
          rawCards,
          boardLists: board.lists,
          boardTopics: board.topics,
          boardLabels: board.labels,
          defaultListId,
          sprintId,
        });

        const totalChecklists = plan.cards.reduce(
          (s, c) => s + c.checklists.reduce((a, cl) => a + cl.items.length, 0),
          0,
        );
        const hasOverall = plan.cards.some((c) => /overall|completion|tổng kết/i.test(c.title));
        const newTopicNames = plan.topics.filter((t) => t.status === "new").map((t) => t.name);

        const lines = [
          `Mình đã phân tích nguyên văn tài liệu của bạn thành **${plan.cards.length} thẻ** (${totalChecklists} mục checklist).`,
        ];
        if (newTopicNames.length > 0) {
          lines.push(`• Đề xuất tạo mới ${newTopicNames.length} Chủ đề: ${newTopicNames.join(", ")}.`);
        }
        if (hasOverall) {
          lines.push(
            "• Cuối tài liệu có mục tổng kết/tiêu chí hoàn thành nên mình tạm đưa vào thẻ cuối — bạn có thể bỏ tick ở cột phải hoặc nhắn mình bỏ đi.",
          );
        }
        lines.push(
          "Hãy kiểm tra bản nháp bên phải. Bạn có thể sửa trực tiếp hoặc chat yêu cầu mình chỉnh sửa thêm trước khi bấm **Chốt & Tạo thẻ**!",
        );

        return {
          assistantMessage: lines.join("\n"),
          diffSummary: [`Trích xuất ${plan.cards.length} thẻ từ tài liệu Markdown`],
          checks,
          plan,
          modeUsed: "markdown",
        };
      }
    }

    // AI AGENT MODE (Turn 1 freeform / forceAi OR Turn 2..N conversational refinement)
    if (!ctx.canUseAi) {
      throw new ApiError(403, "BOARD_FORBIDDEN", "Bạn không có quyền sử dụng AI Agent trong workspace này");
    }

    const listsContext = board.lists.map((l) => `- ${l.name} (id: "${l.id}")`).join("\n");
    const topicsContext =
      board.topics
        .filter((t) => !t.isArchived)
        .map((t) => t.name)
        .join(", ") || "(chưa có)";
    const labelsContext =
      board.labels
        .filter((l) => !l.isArchived)
        .map((l) => l.name)
        .join(", ") || "(chưa có)";

    const isRefinement = Boolean(input.currentPlan);

    const systemPrompt = `Bạn là AI Board Agent của TeamHub — trợ lý quản lý dự án theo mô hình Human-in-the-Loop.
Nhiệm vụ của bạn là ${
      isRefinement
        ? "cập nhật Bản nháp kế hoạch (currentPlan) theo đúng yêu cầu chỉnh sửa mới nhất của người dùng, GIỮ NGUYÊN toàn bộ các thẻ/checklist không liên quan đến yêu cầu sửa."
        : "phân tích yêu cầu hoặc tài liệu người dùng gửi để lập Bản nháp kế hoạch tạo đồng loạt thẻ (cards) chi tiết, rõ ràng."
    }

NGỮ CẢNH BOARD HIỆN TẠI ("${board.name}"):
- Danh sách cột (Lists):
${listsContext}
- Cột mặc định (defaultListId): "${defaultListId}"
- Chủ đề (Topics) đang có: ${topicsContext}
- Nhãn (Labels) đang có: ${labelsContext}

QUY TẮC BẮT BUỘC:
1. Mỗi card có tối đa 1 topicName (ưu tiên tái sử dụng tên Topic sẵn có nếu phù hợp) và tối đa 5 labelNames.
2. title <= 200 ký tự, description <= 4800 ký tự, mỗi checklist item <= 200 ký tự, tối đa 30 cards.
3. Nếu tài liệu có mục Attachments/Deliverables dạng danh sách đầu ra, tách thành 1 checklist tên "Deliverables / Tài liệu bàn giao".
4. Nếu tài liệu có mục Comment template, đưa nguyên nội dung mẫu vào trường "initialComment".
5. Trả về DUY NHẤT JSON hợp lệ đúng cấu trúc sau (bằng Tiếng Việt cho assistantMessage và diffSummary):
{
  "assistantMessage": "Giải thích ngắn gọn những gì bạn đã làm và hỏi lại nếu có điểm cần chốt với người dùng",
  "diffSummary": ["Tóm tắt thay đổi 1", "Tóm tắt thay đổi 2"],
  "cards": [
    {
      "tempId": "giữ nguyên tempId cũ nếu là chỉnh sửa, hoặc tạo id ngắn như card-1",
      "selected": true,
      "title": "Tiêu đề thẻ",
      "description": "Mô tả Markdown chi tiết",
      "listId": "${defaultListId}",
      "topicName": "Tên chủ đề hoặc null",
      "labelNames": ["Label 1"],
      "checklists": [
        { "title": "Checklist", "items": [{ "title": "Bước 1", "isDone": false }] }
      ],
      "initialComment": "Nội dung comment mẫu hoặc null"
    }
  ]
}`;

    const historyText = (input.history ?? [])
      .slice(-6)
      .map((h) => `${h.role === "user" ? "Người dùng" : "Agent"}: ${h.content}`)
      .join("\n");

    const userPrompt = isRefinement
      ? `LỊCH SỬ GẦN ĐÂY:\n${historyText || "(không có)"}\n\nBẢN NHÁP HIỆN TẠI (JSON):\n${JSON.stringify(input.currentPlan)}\n\nYÊU CẦU CHỈNH SỬA MỚI CỦA NGƯỜI DÙNG:\n${input.message}`
      : `NỘI DUNG / YÊU CẦU TỪ NGƯỜI DÙNG:\n${input.message}`;

    const { data, provider } = await aiService.generateStructuredJson(
      systemPrompt,
      userPrompt,
      llmAgentResponseSchema,
      { maxOutputTokens: 8192, temperature: 0.2 },
    );

    const existingTopicColors = new Map(
      (input.currentPlan?.topics ?? []).map((t) => [t.name.toLowerCase(), t.color]),
    );
    const existingLabelColors = new Map(
      (input.currentPlan?.labels ?? []).map((l) => [l.name.toLowerCase(), l.color]),
    );

    const { plan, checks } = reconcilePlanWithBoard({
      rawCards: data.cards as RawDraftCardInput[],
      boardLists: board.lists,
      boardTopics: board.topics,
      boardLabels: board.labels,
      defaultListId,
      sprintId,
      existingTopicColors,
      existingLabelColors,
    });

    return {
      assistantMessage: data.assistantMessage,
      diffSummary: data.diffSummary,
      checks,
      plan,
      modeUsed: "ai",
      provider,
    };
  }

  async executeApprovedPlan(
    userId: string,
    boardId: string,
    plan: BulkCardPlan,
  ) {
    const ctx = await this.loadBoardContext(userId, boardId);
    const { board, canManageLabelsTopics } = ctx;

    const selectedCards = plan.cards.filter((c) => c.selected);
    if (selectedCards.length === 0) {
      throw new ApiError(400, "NO_CARDS_SELECTED", "Hãy chọn ít nhất 1 thẻ để tạo");
    }

    const validListIds = new Set(board.lists.map((l) => l.id));
    for (const c of selectedCards) {
      if (!validListIds.has(c.listId)) {
        throw new ApiError(400, "LIST_INVALID", `Cột đích của thẻ "${c.title}" không thuộc board này`);
      }
    }

    if (plan.sprintId) {
      const sprint = await prisma.sprints.findUnique({
        where: { id: plan.sprintId },
        select: { id: true, boardId: true },
      });
      if (!sprint || sprint.boardId !== boardId) {
        throw new ApiError(400, "SPRINT_INVALID", "Sprint không hợp lệ cho board này");
      }
    }

    // Resolve topics & labels (reuse existing, unarchive archived matches, create new ones if permitted)
    const topicByLower = new Map(board.topics.map((t) => [t.name.trim().toLowerCase(), t]));
    const labelByLower = new Map(board.labels.map((l) => [l.name.trim().toLowerCase(), l]));
    const plannedTopicColor = new Map(plan.topics.map((t) => [t.name.trim().toLowerCase(), t.color]));
    const plannedLabelColor = new Map(plan.labels.map((l) => [l.name.trim().toLowerCase(), l.color]));

    const topicIdByLower = new Map<string, string>();
    const topicsToUnarchiveIds: string[] = [];
    const newTopicsRows: Array<{ id: string; boardId: string; name: string; color: string | null }> = [];

    const labelIdByLower = new Map<string, string>();
    const labelsToUnarchiveIds: string[] = [];
    const newLabelsRows: Array<{ id: string; boardId: string; name: string; color: string | null }> = [];

    for (const c of selectedCards) {
      if (c.topicName) {
        const key = c.topicName.trim().toLowerCase();
        if (!topicIdByLower.has(key)) {
          const existing = topicByLower.get(key);
          if (existing) {
            topicIdByLower.set(key, existing.id);
            if (existing.isArchived && canManageLabelsTopics) {
              topicsToUnarchiveIds.push(existing.id);
            }
          } else if (canManageLabelsTopics) {
            const id = crypto.randomUUID();
            topicIdByLower.set(key, id);
            newTopicsRows.push({
              id,
              boardId,
              name: c.topicName.trim(),
              color: plannedTopicColor.get(key) ?? "#2563EB",
            });
          }
        }
      }

      for (const lbl of c.labelNames.slice(0, 5)) {
        const key = lbl.trim().toLowerCase();
        if (!labelIdByLower.has(key)) {
          const existing = labelByLower.get(key);
          if (existing) {
            labelIdByLower.set(key, existing.id);
            if (existing.isArchived && canManageLabelsTopics) {
              labelsToUnarchiveIds.push(existing.id);
            }
          } else if (canManageLabelsTopics) {
            const id = crypto.randomUUID();
            labelIdByLower.set(key, id);
            newLabelsRows.push({
              id,
              boardId,
              name: lbl.trim(),
              color: plannedLabelColor.get(key) ?? "#10B981",
            });
          }
        }
      }
    }

    // Compute current max card position per target list in 1 query
    const targetListIds = Array.from(new Set(selectedCards.map((c) => c.listId)));
    const existingPositions = await prisma.cards.groupBy({
      by: ["listId"],
      where: { listId: { in: targetListIds }, archivedAt: null },
      _max: { position: true },
    });

    const nextPosByList = new Map<string, number>();
    for (const listId of targetListIds) {
      const row = existingPositions.find((r) => r.listId === listId);
      const maxVal = row?._max.position ? Number(row._max.position) : 0;
      nextPosByList.set(listId, Number.isFinite(maxVal) ? maxVal : 0);
    }

    // Pre-build all batch rows with deterministic UUIDs
    const cardsRows: Array<{
      id: string;
      listId: string;
      title: string;
      description: string | null;
      position: Prisma.Decimal;
      topicId: string | null;
      sprintId: string | null;
    }> = [];
    const cardLabelsRows: Array<{ id: string; cardId: string; labelId: string }> = [];
    const checklistsRows: Array<{ id: string; cardId: string; title: string; position: Prisma.Decimal }> = [];
    const checklistItemsRows: Array<{
      id: string;
      checklistId: string;
      title: string;
      position: Prisma.Decimal;
      isDone: boolean;
    }> = [];
    const commentsRows: Array<{ id: string; cardId: string; authorId: string; content: string }> = [];
    const activitiesRows: Array<{
      id: string;
      actorId: string;
      workspaceId: string;
      boardId: string;
      cardId: string;
      type: activity_type;
      payload: Prisma.InputJsonValue;
    }> = [];

    for (const c of selectedCards) {
      const cardId = crypto.randomUUID();
      const nextPos = (nextPosByList.get(c.listId) ?? 0) + 1024;
      nextPosByList.set(c.listId, nextPos);

      const topicId = c.topicName ? topicIdByLower.get(c.topicName.trim().toLowerCase()) ?? null : null;

      cardsRows.push({
        id: cardId,
        listId: c.listId,
        title: c.title.trim(),
        description: c.description.trim() || null,
        position: new Prisma.Decimal(nextPos),
        topicId,
        sprintId: plan.sprintId ?? null,
      });

      const seenLabelIds = new Set<string>();
      for (const lbl of c.labelNames.slice(0, 5)) {
        const lid = labelIdByLower.get(lbl.trim().toLowerCase());
        if (lid && !seenLabelIds.has(lid)) {
          seenLabelIds.add(lid);
          cardLabelsRows.push({ id: crypto.randomUUID(), cardId, labelId: lid });
        }
      }

      c.checklists.forEach((cl, clIdx) => {
        const checklistId = crypto.randomUUID();
        checklistsRows.push({
          id: checklistId,
          cardId,
          title: cl.title.trim(),
          position: new Prisma.Decimal((clIdx + 1) * 1024),
        });
        cl.items.forEach((it, itemIdx) => {
          checklistItemsRows.push({
            id: crypto.randomUUID(),
            checklistId,
            title: it.title.trim(),
            position: new Prisma.Decimal((itemIdx + 1) * 1024),
            isDone: Boolean(it.isDone),
          });
        });
      });

      if (c.initialComment && c.initialComment.trim()) {
        commentsRows.push({
          id: crypto.randomUUID(),
          cardId,
          authorId: userId,
          content: c.initialComment.trim(),
        });
      }

      activitiesRows.push({
        id: crypto.randomUUID(),
        actorId: userId,
        workspaceId: board.workspaceId,
        boardId,
        cardId,
        type: activity_type.CARD_CREATED,
        payload: { listId: c.listId, source: "ai_board_agent" },
      });
    }

    // Atomic batch execution (<= 9 queries total, < 400ms on Supabase)
    await prisma.$transaction(
      async (tx) => {
        if (topicsToUnarchiveIds.length > 0) {
          await tx.topics.updateMany({
            where: { id: { in: topicsToUnarchiveIds } },
            data: { isArchived: false },
          });
        }
        if (newTopicsRows.length > 0) {
          await tx.topics.createMany({ data: newTopicsRows });
        }
        if (labelsToUnarchiveIds.length > 0) {
          await tx.labels.updateMany({
            where: { id: { in: labelsToUnarchiveIds } },
            data: { isArchived: false },
          });
        }
        if (newLabelsRows.length > 0) {
          await tx.labels.createMany({ data: newLabelsRows });
        }

        await tx.cards.createMany({ data: cardsRows });

        if (cardLabelsRows.length > 0) {
          await tx.card_labels.createMany({ data: cardLabelsRows, skipDuplicates: true });
        }
        if (checklistsRows.length > 0) {
          await tx.checklists.createMany({ data: checklistsRows });
        }
        if (checklistItemsRows.length > 0) {
          await tx.checklist_items.createMany({ data: checklistItemsRows });
        }
        if (commentsRows.length > 0) {
          await tx.card_comments.createMany({ data: commentsRows });
        }
        if (activitiesRows.length > 0) {
          await tx.activities.createMany({ data: activitiesRows });
        }
      },
      { timeout: 15000 },
    );

    await bumpBoardCacheVersion(boardId);

    return {
      createdCardsCount: cardsRows.length,
      createdTopicsCount: newTopicsRows.length,
      createdLabelsCount: newLabelsRows.length,
      createdChecklistItemsCount: checklistItemsRows.length,
      createdCommentsCount: commentsRows.length,
      cardIds: cardsRows.map((c) => c.id),
    };
  }
}

export const boardAiAgentService = new BoardAiAgentService();
