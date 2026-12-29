import crypto from "crypto";
import { Prisma, activity_type } from "@prisma/client";
import { z } from "zod";

import prisma from "../../infrastructure/database/prisma";
import { aiService } from "../../infrastructure/ai";
import { runAgentLoop } from "../../infrastructure/agent/agent.harness";
import { AgentSessionStore } from "../../infrastructure/agent/agent.session";
import type {
  AgentGoal,
  AgentStepTrace,
  AgentStopReason,
} from "../../infrastructure/agent/agent.types";
import { ApiError } from "../../common/errors/ApiError";
import { getWorkspacePermissions, hasBoardPermission } from "../../common/permissions/workspacePermissions";
import { bumpBoardCacheVersion } from "../../infrastructure/redis/redisCache";
import {
  type AgentCheck,
  type BulkCardPlan,
  bulkCardPlanSchema,
  isStructuredCardMarkdown,
} from "./boardAiAgent.parser";
import {
  type BoardAgentScratchpad,
  type BoardSnapshot,
  createBoardAgentTools,
} from "./agent/boardAgent.tools";

export const agentTurnInputSchema = z.object({
  sessionId: z.string().uuid().optional(),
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
});

export const executeCardsInputSchema = z.object({
  sessionId: z.string().uuid().optional(),
  plan: bulkCardPlanSchema,
});

const sessionStore = new AgentSessionStore<BoardAgentScratchpad>();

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
          select: {
            id: true,
            name: true,
            _count: { select: { cards: { where: { archivedAt: null } } } },
          },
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
          orderBy: { startDate: "desc" },
          take: 5,
          select: { id: true, name: true, status: true, startDate: true, endDate: true },
        },
        members: {
          select: {
            userId: true,
            role: true,
            user: { select: { displayName: true } },
          },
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
      throw new ApiError(403, "BOARD_FORBIDDEN", "Bạn không có quyền thao tác thẻ trên board này");
    }

    if (board.lists.length === 0) {
      throw new ApiError(400, "LIST_REQUIRED", "Board chưa có cột (List) nào. Hãy tạo ít nhất 1 cột trước.");
    }

    const snapshot: BoardSnapshot = {
      lists: board.lists.map((l) => ({ id: l.id, name: l.name, cardCount: l._count.cards })),
      topics: board.topics,
      labels: board.labels,
      sprints: board.sprints.map((s) => ({
        id: s.id,
        name: s.name,
        status: s.status,
        startDate: s.startDate.toISOString().slice(0, 10),
        endDate: s.endDate.toISOString().slice(0, 10),
      })),
      members: board.members.map((m) => ({
        userId: m.userId,
        displayName: m.user.displayName,
        role: m.role,
      })),
    };

    return {
      board,
      snapshot,
      permissions: {
        canManageCards: true,
        canManageLabelsTopics: hasBoardPermission(policy, boardMember.role, "board.manageLabelsTopics"),
        canManageAssignees: hasBoardPermission(policy, boardMember.role, "board.manageAssignees"),
        canManageSprints: hasBoardPermission(policy, boardMember.role, "board.manageSprints"),
        canUseAi: hasBoardPermission(policy, boardMember.role, "board.useAiBreakdown"),
      },
    };
  }

  async runAgentTurn(
    userId: string,
    boardId: string,
    input: z.infer<typeof agentTurnInputSchema>,
  ): Promise<{
    sessionId: string;
    stopReason: AgentStopReason;
    assistantMessage: string;
    diffSummary: string[];
    checks: AgentCheck[];
    trace: AgentStepTrace[];
    plan: BulkCardPlan | null;
    provider?: string;
  }> {
    const ctx = await this.loadBoardContext(userId, boardId);
    const { board, snapshot, permissions } = ctx;

    if (!permissions.canUseAi) {
      throw new ApiError(403, "BOARD_FORBIDDEN", "Bạn không có quyền sử dụng AI Agent trong workspace này");
    }

    const validListIds = new Set(snapshot.lists.map((l) => l.id));
    const activeSprint = snapshot.sprints.find((s) => s.status === "ACTIVE") ?? null;

    // Load or create persistent AgentSession (Redis + Memory fallback)
    let session = input.sessionId ? await sessionStore.get(input.sessionId, boardId, userId) : null;
    const defaultListId =
      input.defaultListId && validListIds.has(input.defaultListId)
        ? input.defaultListId
        : session?.scratchpad.defaultListId && validListIds.has(session.scratchpad.defaultListId)
          ? session.scratchpad.defaultListId
          : snapshot.lists[0].id;
    const sprintId =
      input.sprintId !== undefined
        ? input.sprintId
        : session?.scratchpad.sprintId !== undefined
          ? session.scratchpad.sprintId
          : activeSprint?.id ?? null;

    if (!session) {
      session = await sessionStore.create(boardId, userId, {
        rawDocument: null,
        defaultListId,
        sprintId,
        draftPlan: input.currentPlan ?? null,
        checks: [],
        boardSnapshot: snapshot,
      });
    } else {
      session.scratchpad.boardSnapshot = snapshot;
      session.scratchpad.defaultListId = defaultListId;
      session.scratchpad.sprintId = sprintId;
      // Hydrate any manual edits made by the user on the right-hand inspector
      if (input.currentPlan) {
        session.scratchpad.draftPlan = input.currentPlan;
      }
    }

    const hasStructuredDoc = isStructuredCardMarkdown(input.message);
    if (hasStructuredDoc) {
      session.scratchpad.rawDocument = input.message;
    }

    const goal: AgentGoal = {
      objective: hasStructuredDoc
        ? "Bóc tách tài liệu Markdown lộ trình thành bản nháp thẻ đầy đủ, kiểm định và trình người dùng phê duyệt"
        : input.message.slice(0, 300),
      boardId,
      boardName: board.name,
      actorId: userId,
      permissions: {
        canManageCards: permissions.canManageCards,
        canManageLabelsTopics: permissions.canManageLabelsTopics,
        canManageAssignees: permissions.canManageAssignees,
        canManageSprints: permissions.canManageSprints,
      },
      successCriteria: [
        "Đọc ngữ cảnh Board khi cần để tránh trùng lặp hoặc trả lời chính xác",
        "Mọi thay đổi tạo/sửa thẻ chỉ ghi vào draftPlan trong Working Memory, không ghi DB",
        "Gọi validate_draft_plan trước khi gọi request_human_approval",
        "Kết thúc tường minh bằng request_human_approval hoặc reply_or_clarify",
      ],
    };

    const todayStr = new Date().toISOString().slice(0, 10);
    const sprintsContext =
      snapshot.sprints.length > 0
        ? snapshot.sprints
            .map((s) => `- ${s.name} (id: "${s.id}", ${s.startDate} → ${s.endDate}, ${s.status})`)
            .join("\n")
        : "(chưa có Sprint nào)";

    const listsContext = snapshot.lists.map((l) => `- ${l.name} (id: "${l.id}", ${l.cardCount} thẻ)`).join("\n");
    const draftSummary = session.scratchpad.draftPlan
      ? session.scratchpad.draftPlan.cards
          .map(
            (c, i) =>
              `#${i + 1} [${c.selected ? "x" : " "}] "${c.title}" (listId=${c.listId}, due=${c.dueAt ? c.dueAt.slice(0, 10) : "none"}, topic=${c.topicName ?? "none"}, checklists=${c.checklists.reduce((s, cl) => s + cl.items.length, 0)})`,
          )
          .join("\n")
      : "(chưa có bản nháp)";

    const systemPrompt = `Bạn là TeamHub Board Agent — AI Agent vận hành theo vòng lặp ReAct + Human-in-the-Loop.

NGÀY HIỆN TẠI (HÔM NAY): ${todayStr}
MỤC TIÊU (GOAL): ${goal.objective}
BOARD HIỆN TẠI: "${board.name}"
CÁC CỘT (LISTS):
${listsContext}
CÁC SPRINT HIỆN CÓ:
${sprintsContext}
CỘT MẶC ĐỊNH: "${defaultListId}"
BẢN NHÁP HIỆN TẠI TRONG WORKING MEMORY:
${draftSummary}

NGUYÊN TẮC VẬN HÀNH:
1. Nếu người dùng hỏi thông tin về Board (thẻ quá hạn, tiến độ, tìm thẻ...) → gọi \`get_board_overview\` / \`search_board_cards\` rồi kết thúc bằng \`reply_or_clarify(mode="answered")\`.
2. Nếu người dùng gửi tài liệu Markdown có cấu trúc (đã nạp sẵn trong \`rawDocument\`) → BẮT BUỘC gọi \`extract_markdown_roadmap\` trước để giữ nguyên 100% checklist & mô tả (không tóm tắt bớt), sau đó nếu người dùng có yêu cầu đặt ngày hạn chót hoặc Sprint mới thì gọi \`modify_draft_cards\`, gọi \`validate_draft_plan\`, rồi gọi \`request_human_approval\`.
3. Nếu người dùng đưa mô tả tự do để lập kế hoạch mới → gọi \`propose_draft_cards\` (có thể đặt \`dueAt\` dạng YYYY-MM-DD cho từng thẻ và \`plannedSprint\` nếu cần tạo Sprint sau) → gọi \`validate_draft_plan\` → gọi \`request_human_approval\`.
4. Nếu người dùng yêu cầu chỉnh sửa bản nháp hiện có (kể cả đặt ngày cụ thể lên Calendar hoặc tạo Sprint sau bằng \`setPlannedSprint\`) → dùng \`modify_draft_cards\` sửa đúng các thẻ cần sửa → gọi \`request_human_approval\`.
5. Luôn giao tiếp bằng Tiếng Việt rõ ràng, súc tích. Khi gọi \`request_human_approval\`, hãy tóm tắt rõ những gì bạn kiểm tra được và hỏi người dùng xác nhận.`;

    const recentHistory = (session.history.length > 0 ? session.history : input.history ?? [])
      .slice(-4)
      .map((h) => `${h.role === "user" ? "User" : "Agent"}: ${h.content.slice(0, 600)}`)
      .join("\n");

    const userPrompt = hasStructuredDoc
      ? `[Hệ thống: Người dùng đã gửi một tài liệu Markdown có cấu trúc dài ${input.message.length} ký tự và đã được lưu vào scratchpad.rawDocument. Xem trước phần đầu:\n${input.message.slice(0, 600)}...\nHãy gọi tool extract_markdown_roadmap để bóc tách nguyên văn, kiểm tra trùng với bảng bằng validate_draft_plan, rồi trình người dùng duyệt bằng request_human_approval.]`
      : `${recentHistory ? `Lịch sử gần đây:\n${recentHistory}\n\n` : ""}Yêu cầu mới của người dùng:\n${input.message}`;

    const tools = createBoardAgentTools();
    const loopRes = await runAgentLoop({
      goal,
      systemPrompt,
      userPrompt,
      tools,
      scratchpad: session.scratchpad,
      llm: aiService,
      maxSteps: 6,
      timeoutMs: 35_000,
    });

    // Save conversation & updated scratchpad to session store
    session.history.push(
      {
        role: "user",
        content: hasStructuredDoc
          ? `[Đã gửi tài liệu Markdown ${input.message.length} ký tự]`
          : input.message.slice(0, 1200),
      },
      {
        role: "assistant",
        content: loopRes.assistantMessage.slice(0, 1200),
      },
    );
    if (session.history.length > 16) {
      session.history = session.history.slice(-16);
    }
    session.scratchpad = loopRes.scratchpad;
    await sessionStore.save(session);

    return {
      sessionId: session.sessionId,
      stopReason: loopRes.stopReason,
      assistantMessage: loopRes.assistantMessage,
      diffSummary: loopRes.diffSummary,
      checks: session.scratchpad.checks,
      trace: loopRes.trace,
      plan: session.scratchpad.draftPlan,
      provider: loopRes.provider,
    };
  }

  async executeApprovedPlan(
    userId: string,
    boardId: string,
    plan: BulkCardPlan,
    sessionId?: string,
  ) {
    const ctx = await this.loadBoardContext(userId, boardId);
    const { board, snapshot, permissions } = ctx;
    const canManageLabelsTopics = permissions.canManageLabelsTopics;

    const selectedCards = plan.cards.filter((c) => c.selected);
    if (selectedCards.length === 0) {
      throw new ApiError(400, "NO_CARDS_SELECTED", "Hãy chọn ít nhất 1 thẻ để tạo");
    }

    const validListIds = new Set(snapshot.lists.map((l) => l.id));
    for (const c of selectedCards) {
      if (!validListIds.has(c.listId)) {
        throw new ApiError(400, "LIST_INVALID", `Cột đích của thẻ "${c.title}" không thuộc board này`);
      }
    }

    let resolvedSprintId: string | null = plan.sprintId ?? null;
    let newSprintRow: {
      id: string;
      boardId: string;
      name: string;
      startDate: Date;
      endDate: Date;
      durationWeeks: number;
      status: "ACTIVE";
    } | null = null;

    if (plan.plannedSprint && permissions.canManageSprints) {
      const start = new Date(`${plan.plannedSprint.startDate.slice(0, 10)}T00:00:00.000Z`);
      if (Number.isNaN(start.getTime())) {
        throw new ApiError(400, "SPRINT_INVALID", "Ngày bắt đầu Sprint mới không hợp lệ");
      }
      const durationWeeks = plan.plannedSprint.durationWeeks || 1;
      const end = new Date(start.getTime() + (durationWeeks * 7 - 1) * 24 * 60 * 60 * 1000);
      end.setUTCHours(23, 59, 59, 999);

      const newSprintId = crypto.randomUUID();
      newSprintRow = {
        id: newSprintId,
        boardId,
        name: plan.plannedSprint.name.trim(),
        startDate: start,
        endDate: end,
        durationWeeks,
        status: "ACTIVE",
      };
      resolvedSprintId = newSprintId;
    } else if (resolvedSprintId) {
      const sprint = await prisma.sprints.findUnique({
        where: { id: resolvedSprintId },
        select: { id: true, boardId: true },
      });
      if (!sprint || sprint.boardId !== boardId) {
        throw new ApiError(400, "SPRINT_INVALID", "Sprint không hợp lệ cho board này");
      }
    }

    const topicByLower = new Map(snapshot.topics.map((t) => [t.name.trim().toLowerCase(), t]));
    const labelByLower = new Map(snapshot.labels.map((l) => [l.name.trim().toLowerCase(), l]));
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

    const cardsRows: Array<{
      id: string;
      listId: string;
      title: string;
      description: string | null;
      dueAt: Date | null;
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

      const parsedDueAt = c.dueAt ? new Date(c.dueAt) : null;
      cardsRows.push({
        id: cardId,
        listId: c.listId,
        title: c.title.trim(),
        description: c.description.trim() || null,
        dueAt: parsedDueAt && !Number.isNaN(parsedDueAt.getTime()) ? parsedDueAt : null,
        position: new Prisma.Decimal(nextPos),
        topicId,
        sprintId: resolvedSprintId,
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

    await prisma.$transaction(
      async (tx) => {
        if (newSprintRow) {
          await tx.sprints.create({ data: newSprintRow });
        }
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

    if (sessionId) {
      await sessionStore.delete(sessionId);
    }

    await bumpBoardCacheVersion(boardId);

    return {
      createdCardsCount: cardsRows.length,
      createdTopicsCount: newTopicsRows.length,
      createdLabelsCount: newLabelsRows.length,
      createdChecklistItemsCount: checklistItemsRows.length,
      createdCommentsCount: commentsRows.length,
      createdSprintName: newSprintRow?.name ?? null,
      cardIds: cardsRows.map((c) => c.id),
    };
  }
}

export const boardAiAgentService = new BoardAiAgentService();
