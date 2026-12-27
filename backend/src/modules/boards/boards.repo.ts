import { Prisma } from "@prisma/client";

import prisma from "../../infrastructure/database/prisma";
import { cacheDel, cacheGetJsonNullable, cacheKey, cacheSetJson } from "../../infrastructure/redis/redisCache";
import env from "../../config/env";

export type CreateBoardData = {
  workspaceId: string;
  name: string;
  description?: string | null;
  visibility?: "PRIVATE" | "WORKSPACE";
  backgroundColor?: string | null;
  backgroundLeftColor?: string | null;
  backgroundRightColor?: string | null;
  backgroundSplitPct?: number | null;
  position?: Prisma.Decimal | null;
};

type MemberRole = "OWNER" | "ADMIN" | "MEMBER";

export class BoardsRepo {
  async isWorkspaceMember(workspaceId: string, userId: string) {
    const cacheKeyStr = cacheKey("member", "workspace", workspaceId, "user", userId);

    const cached = await cacheGetJsonNullable<{ id: string; role: MemberRole }>(cacheKeyStr);
    if (cached.hit) return cached.value;

    const membership = await prisma.workspace_members.findUnique({
      where: { workspaceId_userId: { workspaceId, userId } },
      select: { id: true, role: true },
    });

    await cacheSetJson(cacheKeyStr, membership, env.CACHE_MEMBERSHIP_TTL_SEC);
    return membership;
  }

  async isBoardMember(boardId: string, userId: string) {
    // NOTE: if Prisma Client typings haven't been regenerated yet,
    // access via `any` to unblock compilation; runtime works once `prisma generate` is run.
    const cacheKeyStr = cacheKey("member", "board", boardId, "user", userId);

    const cached = await cacheGetJsonNullable<{ id: string; role: MemberRole }>(cacheKeyStr);
    if (cached.hit) return cached.value;

    const membership = await (prisma as any).board_members.findUnique({
      where: { boardId_userId: { boardId, userId } },
      select: { id: true, role: true },
    });

    await cacheSetJson(cacheKeyStr, membership, env.CACHE_MEMBERSHIP_TTL_SEC);
    return membership;
  }

  async addBoardMember(data: { boardId: string; userId: string; role: "OWNER" | "ADMIN" | "MEMBER" }) {
    const created = await (prisma as any).board_members.create({
      data: {
        boardId: data.boardId,
        userId: data.userId,
        role: data.role as any,
      },
      select: { id: true, boardId: true, userId: true, role: true, createdAt: true },
    });

    // Invalidate membership cache for this user+board.
    await cacheDel(cacheKey("member", "board", data.boardId, "user", data.userId));
    return created;
  }

  async listBoardMembers(boardId: string) {
    return (prisma as any).board_members.findMany({
      where: { boardId },
      include: {
        user: { select: { id: true, email: true, displayName: true, avatarUrl: true } },
      },
      orderBy: { createdAt: "asc" },
    });
  }

  async findUserByEmail(email: string) {
    return prisma.users.findUnique({
      where: { email },
      select: { id: true, email: true, displayName: true },
    });
  }

  async removeBoardMember(boardId: string, userId: string) {
    const deleted = await (prisma as any).board_members.delete({
      where: { boardId_userId: { boardId, userId } },
    });

    await cacheDel(cacheKey("member", "board", boardId, "user", userId));
    return deleted;
  }

  async updateBoardMemberRole(boardId: string, userId: string, role: "ADMIN" | "MEMBER") {
    const updated = await (prisma as any).board_members.update({
      where: { boardId_userId: { boardId, userId } },
      data: { role: role as any },
      select: { id: true, boardId: true, userId: true, role: true, createdAt: true },
    });

    await cacheDel(cacheKey("member", "board", boardId, "user", userId));
    return updated;
  }

  async create(data: CreateBoardData) {
    return (prisma as any).boards.create({
      data: {
        workspaceId: data.workspaceId,
        name: data.name,
        description: data.description ?? null,
        visibility: (data.visibility ?? "PRIVATE") as any,
        backgroundColor: data.backgroundColor ?? null,
        backgroundLeftColor: data.backgroundLeftColor ?? null,
        backgroundRightColor: data.backgroundRightColor ?? null,
        backgroundSplitPct: data.backgroundSplitPct ?? null,
        position: data.position ?? null,
      },
      select: {
        id: true,
        workspaceId: true,
        name: true,
        description: true,
        // visibility field exists in schema; may require `prisma generate` for typings.
        visibility: true as any,
        backgroundColor: true as any,
        backgroundLeftColor: true as any,
        backgroundRightColor: true as any,
        backgroundSplitPct: true as any,
        position: true,
        archivedAt: true,
        createdAt: true,
        updatedAt: true,
      },
    });
  }

  async listByWorkspaceVisibleToUser(workspaceId: string, userId: string) {
    return (prisma as any).boards.findMany({
      where: {
        workspaceId,
        archivedAt: null,
      },
      orderBy: [{ position: "asc" }, { createdAt: "asc" }],
      select: {
        id: true,
        workspaceId: true,
        name: true,
        description: true,
        visibility: true as any,
        backgroundColor: true as any,
        backgroundLeftColor: true as any,
        backgroundRightColor: true as any,
        backgroundSplitPct: true as any,
        position: true,
        archivedAt: true,
        createdAt: true,
        updatedAt: true,
        members: {
          where: { userId },
          select: { role: true },
        },
      },
    });
  }

  async findById(boardId: string) {
    return (prisma as any).boards.findUnique({
      where: { id: boardId },
      select: {
        id: true,
        workspaceId: true,
        name: true,
        description: true,
        visibility: true as any,
        backgroundColor: true as any,
        backgroundLeftColor: true as any,
        backgroundRightColor: true as any,
        backgroundSplitPct: true as any,
        position: true,
        archivedAt: true,
        createdAt: true,
        updatedAt: true,
      },
    });
  }

  async update(
    boardId: string,
    data: Partial<Pick<CreateBoardData, "name" | "description" | "position" | "visibility" | "backgroundColor" | "backgroundLeftColor" | "backgroundRightColor" | "backgroundSplitPct">> & {
      archivedAt?: Date | null;
    },
  ) {
    return (prisma as any).boards.update({
      where: { id: boardId },
      data: {
        name: data.name,
        description: data.description ?? undefined,
        visibility: data.visibility as any,
        backgroundColor: data.backgroundColor ?? undefined,
        backgroundLeftColor: data.backgroundLeftColor ?? undefined,
        backgroundRightColor: data.backgroundRightColor ?? undefined,
        backgroundSplitPct: data.backgroundSplitPct ?? undefined,
        position: data.position ?? undefined,
        archivedAt: data.archivedAt ?? undefined,
      },
      select: {
        id: true,
        workspaceId: true,
        name: true,
        description: true,
        visibility: true as any,
        backgroundColor: true as any,
        backgroundLeftColor: true as any,
        backgroundRightColor: true as any,
        backgroundSplitPct: true as any,
        position: true,
        archivedAt: true,
        createdAt: true,
        updatedAt: true,
      },
    });
  }

  async listListsByBoard(boardId: string) {
    return prisma.lists.findMany({
      where: { boardId, archivedAt: null },
      orderBy: [{ position: "asc" }, { createdAt: "asc" }],
      select: {
        id: true,
        boardId: true,
        name: true,
        position: true,
        archivedAt: true,
        createdAt: true,
        updatedAt: true,
      },
    });
  }

  async listCardsByBoard(boardId: string) {
    // NOTE: if Prisma Client typings haven't been regenerated yet,
    // access via `any` to unblock compilation; runtime works once `prisma generate` is run.
    return (prisma as any).cards.findMany({
      where: { archivedAt: null, list: { boardId } },
      orderBy: [{ position: "asc" }, { createdAt: "asc" }],
      select: {
        id: true,
        listId: true,
        title: true,
        description: true,
        dueAt: true,
        isDone: true,
        doneAt: true,
        isCanceled: true,
        canceledAt: true,
        estimatedHours: true,
        loggedSeconds: true,
        timerStartedAt: true,
        timerStartedBy: true,
        _count: {
          select: {
            checklists: true,
          },
        },
        checklists: {
          select: {
            _count: {
              select: {
                items: true,
              },
            },
            items: {
              where: { isDone: true },
              select: { id: true },
            },
          },
        },
        position: true,
        topicId: true,
        sprintId: true,
        topic: {
          select: {
            id: true,
            boardId: true,
            name: true,
            color: true,
            isArchived: true,
            createdAt: true,
          },
        },
        cardLabels: {
          select: {
            label: {
              select: {
                id: true,
                boardId: true,
                name: true,
                color: true,
                isArchived: true,
                createdAt: true,
              },
            },
          },
        },
        archivedAt: true,
        createdAt: true,
        updatedAt: true,
      },
    });
  }

  async listLabelsByBoard(boardId: string) {
    // Labels are board-scoped in schema.
    return prisma.labels.findMany({
      where: { boardId },
      orderBy: [{ isArchived: "asc" }, { createdAt: "asc" }],
      select: {
        id: true,
        boardId: true,
        name: true,
        color: true,
        isArchived: true,
        createdAt: true,
      },
    });
  }

  async listTopicsByBoard(boardId: string) {
    return (prisma as any).topics.findMany({
      where: { boardId },
      orderBy: [{ isArchived: "asc" }, { createdAt: "asc" }],
      select: {
        id: true,
        boardId: true,
        name: true,
        color: true,
        isArchived: true,
        createdAt: true,
      },
    });
  }

  async listSprintsByBoard(boardId: string) {
    // Auto-complete any ACTIVE sprint whose endDate has passed.
    await prisma.sprints.updateMany({
      where: { boardId, status: "ACTIVE", endDate: { lt: new Date() } },
      data: { status: "COMPLETED" },
    });

    return prisma.sprints.findMany({
      where: { boardId },
      orderBy: [{ status: "asc" }, { startDate: "desc" }, { createdAt: "desc" }],
      select: {
        id: true,
        boardId: true,
        name: true,
        startDate: true,
        endDate: true,
        durationWeeks: true,
        status: true,
        createdAt: true,
        updatedAt: true,
      },
    });
  }
}

export const boardsRepo = new BoardsRepo();
