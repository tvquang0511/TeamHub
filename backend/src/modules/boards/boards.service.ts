import { z } from "zod";
import { Prisma } from "@prisma/client";
import prisma from "../../infrastructure/database/prisma";

import { ApiError } from "../../common/errors/ApiError";
import {
  getWorkspacePermissions,
  hasBoardPermission,
  hasWorkspacePermission,
  type WorkspacePermissionsConfig,
} from "../../common/permissions/workspacePermissions";
import env from "../../config/env";
import {
  bumpBoardCacheVersion,
  cacheGetJson,
  cacheKey,
  cacheSetJson,
  getBoardCacheVersion,
} from "../../infrastructure/redis/redisCache";
import { boardsRepo } from "./boards.repo";

export const createBoardInputSchema = z.object({
  workspaceId: z.string().uuid(),
  name: z.string().min(1).max(120),
  description: z.string().max(2000).optional(),
  // PRIVATE = only board members can see; WORKSPACE = any workspace member can see.
  visibility: z.enum(["PRIVATE", "WORKSPACE"]).optional(),
  backgroundColor: z.string().max(30).optional(),
  backgroundLeftColor: z.string().max(30).optional(),
  backgroundRightColor: z.string().max(30).optional(),
  backgroundSplitPct: z.number().int().min(0).max(100).optional(),
  // position is numeric(65,30); we accept number for MVP.
  position: z.number().optional(),
});

export const updateBoardInputSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  description: z.string().max(2000).nullable().optional(),
  position: z.number().nullable().optional(),
  visibility: z.enum(["PRIVATE", "WORKSPACE"]).optional(),
  backgroundColor: z.string().max(30).nullable().optional(),
  backgroundLeftColor: z.string().max(30).nullable().optional(),
  backgroundRightColor: z.string().max(30).nullable().optional(),
  backgroundSplitPct: z.number().int().min(0).max(100).nullable().optional(),
  archived: z.boolean().optional(),
});

export const updateBoardVisibilityInputSchema = z.object({
  visibility: z.enum(["PRIVATE", "WORKSPACE"]),
});

export const updateBoardBackgroundInputSchema = z
  .object({
    backgroundColor: z.string().max(30).nullable().optional(),
    backgroundLeftColor: z.string().max(30).nullable().optional(),
    backgroundRightColor: z.string().max(30).nullable().optional(),
    backgroundSplitPct: z.number().int().min(0).max(100).nullable().optional(),
  })
  .refine(
    (v) =>
      v.backgroundColor !== undefined ||
      v.backgroundLeftColor !== undefined ||
      v.backgroundRightColor !== undefined ||
      v.backgroundSplitPct !== undefined,
    { message: "At least one background field must be provided" },
  );

export class BoardsService {
  private buildBoardActorPermissions(params: {
    workspaceRole: "OWNER" | "ADMIN" | "MEMBER";
    boardVisibility: "PRIVATE" | "WORKSPACE";
    boardMemberRole?: "OWNER" | "ADMIN" | "MEMBER";
    policy: WorkspacePermissionsConfig;
  }) {
    const isBoardMember = Boolean(params.boardMemberRole);
    const { policy, workspaceRole, boardMemberRole } = params;

    const canViewPrivate = hasWorkspacePermission(policy, workspaceRole, "ws.viewPrivateBoards");
    const canReadBoard =
      params.boardVisibility === "WORKSPACE" || isBoardMember || canViewPrivate;

    const canManageCards = hasBoardPermission(policy, boardMemberRole, "board.manageCards");
    const canDeleteCards = hasBoardPermission(policy, boardMemberRole, "board.deleteCards");
    const canMarkCardDone = hasBoardPermission(policy, boardMemberRole, "board.markCardDone");
    const canManageLists = hasBoardPermission(policy, boardMemberRole, "board.manageLists");
    const canDeleteLists = hasBoardPermission(policy, boardMemberRole, "board.deleteLists");
    const canManageAssignees = hasBoardPermission(policy, boardMemberRole, "board.manageAssignees");
    const canManageLabelsTopics = hasBoardPermission(policy, boardMemberRole, "board.manageLabelsTopics");
    const canManageSprints = hasBoardPermission(policy, boardMemberRole, "board.manageSprints");
    const canDeleteAnyComment = hasBoardPermission(policy, boardMemberRole, "board.deleteAnyComment");
    const canManageAttachments = hasBoardPermission(policy, boardMemberRole, "board.manageAttachments");
    const canExportBoard = hasBoardPermission(policy, boardMemberRole, "board.exportBoard");
    const canUseAiBreakdown = hasBoardPermission(policy, boardMemberRole, "board.useAiBreakdown");
    const canViewAnalytics = isBoardMember
      ? hasBoardPermission(policy, boardMemberRole, "board.viewAnalytics")
      : canViewPrivate;

    const canWriteBoard = isBoardMember && canManageCards;
    const canManageBoardMembers = hasBoardPermission(policy, boardMemberRole, "board.manageMembers");
    const canInviteToBoard = canManageBoardMembers;
    const canUpdateBoardSettings = hasBoardPermission(policy, boardMemberRole, "board.updateSettings");
    const canDeleteBoard =
      hasBoardPermission(policy, boardMemberRole, "board.deleteBoard") ||
      hasWorkspacePermission(policy, workspaceRole, "ws.deleteBoard");
    const canLeaveBoard = isBoardMember;

    const readOnlyReason =
      canReadBoard && !canWriteBoard
        ? !isBoardMember && canViewPrivate
          ? "WORKSPACE_ADMIN_READ_ONLY"
          : "WORKSPACE_READ_ONLY"
        : null;

    return {
      workspaceRole,
      boardVisibility: params.boardVisibility,
      isBoardMember,
      boardRole: boardMemberRole ?? null,
      canReadBoard,
      canWriteBoard,
      canManageBoardMembers,
      canInviteToBoard,
      canUpdateBoardSettings,
      canDeleteBoard,
      canLeaveBoard,
      canManageLists,
      canDeleteLists,
      canManageCards,
      canDeleteCards,
      canMarkCardDone,
      canManageAssignees,
      canManageLabelsTopics,
      canManageSprints,
      canDeleteAnyComment,
      canManageAttachments,
      canExportBoard,
      canUseAiBreakdown,
      canViewAnalytics,
      readOnlyReason,
    };
  }
  async create(userId: string, input: z.infer<typeof createBoardInputSchema>) {
    const membership = await boardsRepo.isWorkspaceMember(input.workspaceId, userId);
    if (!membership) {
      throw new ApiError(403, "WORKSPACE_FORBIDDEN", "You are not a member of this workspace");
    }
    const policy = await getWorkspacePermissions(input.workspaceId);
    if (!hasWorkspacePermission(policy, membership.role, "ws.createBoard")) {
      throw new ApiError(403, "WORKSPACE_FORBIDDEN", "Insufficient workspace permission to create board");
    }

    const board = await boardsRepo.create({
      workspaceId: input.workspaceId,
      name: input.name,
      description: input.description ?? null,
      visibility: input.visibility ?? "PRIVATE",
      backgroundColor: input.backgroundColor ?? null,
      backgroundLeftColor: input.backgroundLeftColor ?? null,
      backgroundRightColor: input.backgroundRightColor ?? null,
      backgroundSplitPct: input.backgroundSplitPct ?? null,
      position: input.position === undefined ? null : new Prisma.Decimal(input.position),
    });

    // Board creator becomes OWNER of this board.
    await boardsRepo.addBoardMember({ boardId: board.id, userId, role: "OWNER" });

    return { board };
  }

  async list(userId: string, workspaceId: string) {
    const membership = await boardsRepo.isWorkspaceMember(workspaceId, userId);
    if (!membership) {
      throw new ApiError(403, "WORKSPACE_FORBIDDEN", "You are not a member of this workspace");
    }

    const [boards, policy] = await Promise.all([
      boardsRepo.listByWorkspaceVisibleToUser(workspaceId, userId),
      getWorkspacePermissions(workspaceId),
    ]);
    return {
      boards: (boards as any[]).map((b) => {
        const boardMemberRole = Array.isArray(b.members) && b.members.length > 0 ? b.members[0]?.role : undefined;
        const actor = this.buildBoardActorPermissions({
          workspaceRole: membership.role,
          boardVisibility: b.visibility,
          boardMemberRole,
          policy,
        });

        // Don't leak the board member relation in list payload; keep only actor.
        const { members: _members, ...rest } = b as any;
        return { ...rest, actor };
      }),
    };
  }

  async get(userId: string, boardId: string) {
    const board = await boardsRepo.findById(boardId);
    if (!board) throw new ApiError(404, "BOARD_NOT_FOUND", "Board not found");

    const wsMembership = await boardsRepo.isWorkspaceMember(board.workspaceId, userId);
    if (!wsMembership) {
      throw new ApiError(403, "WORKSPACE_FORBIDDEN", "You are not a member of this workspace");
    }

    const [boardMember, policy] = await Promise.all([
      boardsRepo.isBoardMember(board.id, userId),
      getWorkspacePermissions(board.workspaceId),
    ]);

    if (board.visibility !== "WORKSPACE") {
      if (!boardMember) {
        if (!hasWorkspacePermission(policy, wsMembership.role, "ws.viewPrivateBoards")) {
          // Hide the board existence when it is private.
          throw new ApiError(404, "BOARD_NOT_FOUND", "Board not found");
        }
      }
    }

    const actor = this.buildBoardActorPermissions({
      workspaceRole: wsMembership.role,
      boardVisibility: board.visibility,
      boardMemberRole: boardMember?.role,
      policy,
    });

    return { board, actor };
  }

  async listMembers(userId: string, boardId: string) {
    const board = await boardsRepo.findById(boardId);
    if (!board) throw new ApiError(404, "BOARD_NOT_FOUND", "Board not found");

    const wsMembership = await boardsRepo.isWorkspaceMember(board.workspaceId, userId);
    if (!wsMembership) {
      throw new ApiError(403, "WORKSPACE_FORBIDDEN", "You are not a member of this workspace");
    }

    const members = await boardsRepo.listBoardMembers(boardId);
    return {
      members: members.map((m: any) => ({
        id: m.id,
        userId: m.userId,
        email: m.user?.email,
        displayName: m.user?.displayName,
        avatarUrl: m.user?.avatarUrl ?? null,
        role: m.role,
        createdAt: m.createdAt,
      })),
    };
  }

  async updateMemberRole(
    actorId: string,
    boardId: string,
    targetUserId: string,
    role: "ADMIN" | "MEMBER",
  ) {
    const board = await boardsRepo.findById(boardId);
    if (!board) throw new ApiError(404, "BOARD_NOT_FOUND", "Board not found");

    const target = await boardsRepo.isBoardMember(boardId, targetUserId);
    if (!target) throw new ApiError(404, "BOARD_MEMBER_NOT_FOUND", "Member not found");
    if (target.role === "OWNER") {
      throw new ApiError(400, "BOARD_MEMBER_INVALID", "Cannot change OWNER role");
    }

    await boardsRepo.updateBoardMemberRole(boardId, targetUserId, role);
    await bumpBoardCacheVersion(boardId);
    return { ok: true };
  }

  async getDetail(userId: string, boardId: string) {
    const board = await boardsRepo.findById(boardId);
    if (!board) throw new ApiError(404, "BOARD_NOT_FOUND", "Board not found");

    const wsMembership = await boardsRepo.isWorkspaceMember(board.workspaceId, userId);
    if (!wsMembership) {
      throw new ApiError(403, "WORKSPACE_FORBIDDEN", "You are not a member of this workspace");
    }

    const [boardMember, policy] = await Promise.all([
      boardsRepo.isBoardMember(board.id, userId),
      getWorkspacePermissions(board.workspaceId),
    ]);

    if (board.visibility !== "WORKSPACE") {
      if (!boardMember) {
        if (!hasWorkspacePermission(policy, wsMembership.role, "ws.viewPrivateBoards")) {
          // Hide the board existence when it is private.
          throw new ApiError(404, "BOARD_NOT_FOUND", "Board not found");
        }
      }
    }

    // Cache board view payload (lists + cards + members + labels).
    // Do NOT cache `actor` because it's user-specific.
    const boardVer = await getBoardCacheVersion(boardId);
    const cacheKeyStr = cacheKey("board", boardId, "detail", "ver", String(boardVer));

    const cached = await cacheGetJson<{
      board: any;
      lists: any[];
      cards: any[];
      members: any[];
      labels: any[];
      topics: any[];
      sprints: any[];
    }>(cacheKeyStr);

    const actor = this.buildBoardActorPermissions({
      workspaceRole: wsMembership.role,
      boardVisibility: board.visibility,
      boardMemberRole: boardMember?.role,
      policy,
    });

    if (cached) {
      return { ...cached, actor };
    }

    const [lists, cards, members, labels, topics, sprints] = await Promise.all([
      boardsRepo.listListsByBoard(boardId),
      boardsRepo.listCardsByBoard(boardId),
      boardsRepo.listBoardMembers(boardId),
      boardsRepo.listLabelsByBoard(boardId),
      boardsRepo.listTopicsByBoard(boardId),
      boardsRepo.listSprintsByBoard(boardId),
    ]);

    // Normalize card.labels shape for API clients:
    // Prisma returns [{ label: {...} }], we expose [{...}]
    const normalizedCards = (cards as any[]).map((c) => ({
      ...c,
      labels: (c.cardLabels || []).map((cl: any) => cl.label),
    }));

    const responseBase = { board, lists, cards: normalizedCards, members, labels, topics, sprints };
    await cacheSetJson(cacheKeyStr, responseBase, env.CACHE_BOARD_VIEW_TTL_SEC);

    return { ...responseBase, actor };
  }

  async update(userId: string, boardId: string, input: z.infer<typeof updateBoardInputSchema>) {
    const existing = await boardsRepo.findById(boardId);
    if (!existing) throw new ApiError(404, "BOARD_NOT_FOUND", "Board not found");

    const wsMembership = await boardsRepo.isWorkspaceMember(existing.workspaceId, userId);
    if (!wsMembership) throw new ApiError(403, "WORKSPACE_FORBIDDEN", "You are not a member of this workspace");

    const archivedAt =
      input.archived === undefined ? undefined : input.archived ? new Date() : null;

    const board = await boardsRepo.update(boardId, {
      name: input.name,
      description: input.description ?? undefined,
      visibility: input.visibility,
      backgroundColor:
        input.backgroundColor === undefined ? undefined : input.backgroundColor,
      backgroundLeftColor:
        input.backgroundLeftColor === undefined ? undefined : input.backgroundLeftColor,
      backgroundRightColor:
        input.backgroundRightColor === undefined ? undefined : input.backgroundRightColor,
      backgroundSplitPct:
        input.backgroundSplitPct === undefined ? undefined : input.backgroundSplitPct,
      position:
        input.position === undefined
          ? undefined
          : input.position === null
            ? null
            : new Prisma.Decimal(input.position),
      archivedAt,
    });

    await bumpBoardCacheVersion(boardId);
    return { board };
  }

  async updateVisibility(
    userId: string,
    boardId: string,
    input: z.infer<typeof updateBoardVisibilityInputSchema>,
  ) {
    const existing = await boardsRepo.findById(boardId);
    if (!existing) throw new ApiError(404, "BOARD_NOT_FOUND", "Board not found");

    const wsMembership = await boardsRepo.isWorkspaceMember(existing.workspaceId, userId);
    if (!wsMembership) {
      throw new ApiError(403, "WORKSPACE_FORBIDDEN", "You are not a member of this workspace");
    }

    const board = await boardsRepo.update(boardId, { visibility: input.visibility });
    await bumpBoardCacheVersion(boardId);
    return { board };
  }

  async updateBackground(
    userId: string,
    boardId: string,
    input: z.infer<typeof updateBoardBackgroundInputSchema>,
  ) {
    const existing = await boardsRepo.findById(boardId);
    if (!existing) throw new ApiError(404, "BOARD_NOT_FOUND", "Board not found");

    const wsMembership = await boardsRepo.isWorkspaceMember(existing.workspaceId, userId);
    if (!wsMembership) {
      throw new ApiError(403, "WORKSPACE_FORBIDDEN", "You are not a member of this workspace");
    }

    const board = await boardsRepo.update(boardId, {
      backgroundColor:
        input.backgroundColor === undefined ? undefined : input.backgroundColor,
      backgroundLeftColor:
        input.backgroundLeftColor === undefined ? undefined : input.backgroundLeftColor,
      backgroundRightColor:
        input.backgroundRightColor === undefined ? undefined : input.backgroundRightColor,
      backgroundSplitPct:
        input.backgroundSplitPct === undefined ? undefined : input.backgroundSplitPct,
    });

    await bumpBoardCacheVersion(boardId);
    return { board };
  }

  async delete(userId: string, boardId: string) {
    const existing = await boardsRepo.findById(boardId);
    if (!existing) throw new ApiError(404, "BOARD_NOT_FOUND", "Board not found");

    const wsMembership = await boardsRepo.isWorkspaceMember(existing.workspaceId, userId);
    if (!wsMembership) throw new ApiError(403, "WORKSPACE_FORBIDDEN", "You are not a member of this workspace");

    const [boardMember, policy] = await Promise.all([
      boardsRepo.isBoardMember(existing.id, userId),
      getWorkspacePermissions(existing.workspaceId),
    ]);
    const canDeleteByWorkspace = hasWorkspacePermission(policy, wsMembership.role, "ws.deleteBoard");
    const canDeleteByBoard = hasBoardPermission(policy, boardMember?.role, "board.deleteBoard");

    if (!canDeleteByBoard && !canDeleteByWorkspace) {
      throw new ApiError(403, "BOARD_FORBIDDEN", "You are not allowed to delete this board");
    }

    await boardsRepo.update(boardId, { archivedAt: new Date() });
    await bumpBoardCacheVersion(boardId);
    return { ok: true };
  }
  async addMember(
    actorId: string,
    boardId: string,
    input: { userId: string; role?: "OWNER" | "ADMIN" | "MEMBER" },
  ) {
    const board = await boardsRepo.findById(boardId);
    if (!board) throw new ApiError(404, "BOARD_NOT_FOUND", "Board not found");

    const wsMembership = await boardsRepo.isWorkspaceMember(board.workspaceId, actorId);
    if (!wsMembership) throw new ApiError(403, "WORKSPACE_FORBIDDEN", "You are not a member of this workspace");

    const targetWsMembership = await boardsRepo.isWorkspaceMember(board.workspaceId, input.userId);
    if (!targetWsMembership) {
      throw new ApiError(400, "BOARD_MEMBER_INVALID", "User is not a member of this workspace");
    }

    const role = input.role ?? "MEMBER";
    const member = await boardsRepo.addBoardMember({ boardId, userId: input.userId, role });
    await bumpBoardCacheVersion(boardId);
    return { member };
  }

  async addMemberByEmail(
    actorId: string,
    boardId: string,
    input: { email: string; role?: "OWNER" | "ADMIN" | "MEMBER" },
  ) {
    const board = await boardsRepo.findById(boardId);
    if (!board) throw new ApiError(404, "BOARD_NOT_FOUND", "Board not found");

    const wsMembership = await boardsRepo.isWorkspaceMember(board.workspaceId, actorId);
    if (!wsMembership) throw new ApiError(403, "WORKSPACE_FORBIDDEN", "You are not a member of this workspace");

    const user = await boardsRepo.findUserByEmail(input.email);
    if (!user) throw new ApiError(400, "BOARD_MEMBER_INVALID", "User with this email does not exist");

    const targetWsMembership = await boardsRepo.isWorkspaceMember(board.workspaceId, user.id);
    if (!targetWsMembership) {
      throw new ApiError(400, "BOARD_MEMBER_INVALID", "User is not a member of this workspace");
    }

    const role = input.role ?? "MEMBER";
    const member = await boardsRepo.addBoardMember({ boardId, userId: user.id, role });
    await bumpBoardCacheVersion(boardId);
    return { member };
  }

  async removeMember(actorId: string, boardId: string, memberUserId: string) {
    const board = await boardsRepo.findById(boardId);
    if (!board) throw new ApiError(404, "BOARD_NOT_FOUND", "Board not found");

    const wsMembership = await boardsRepo.isWorkspaceMember(board.workspaceId, actorId);
    if (!wsMembership) throw new ApiError(403, "WORKSPACE_FORBIDDEN", "You are not a member of this workspace");

    const actorBoardMember = await boardsRepo.isBoardMember(boardId, actorId);
    if (!actorBoardMember) throw new ApiError(403, "BOARD_FORBIDDEN", "Not a board member");

    // Prevent removing yourself if you're the last OWNER (simple guard)
    if (memberUserId === actorId && actorBoardMember.role === "OWNER") {
      const members = await boardsRepo.listBoardMembers(boardId);
      const ownerCount = members.filter((m: any) => m.role === "OWNER").length;
      if (ownerCount <= 1) {
        throw new ApiError(400, "BOARD_OWNER_REQUIRED", "Board must have at least one OWNER");
      }
    }

    await boardsRepo.removeBoardMember(boardId, memberUserId);
    await bumpBoardCacheVersion(boardId);
    return { ok: true };
  }

  async leaveBoard(userId: string, boardId: string) {
    const board = await boardsRepo.findById(boardId);
    if (!board) throw new ApiError(404, "BOARD_NOT_FOUND", "Board not found");

    const wsMembership = await boardsRepo.isWorkspaceMember(board.workspaceId, userId);
    if (!wsMembership) {
      throw new ApiError(403, "WORKSPACE_FORBIDDEN", "You are not a member of this workspace");
    }

    const actorBoardMember = await boardsRepo.isBoardMember(boardId, userId);
    if (!actorBoardMember) {
      throw new ApiError(400, "BOARD_MEMBER_INVALID", "You are not a member of this board");
    }

    // Prevent leaving if you're the last OWNER.
    if (actorBoardMember.role === "OWNER") {
      const members = await boardsRepo.listBoardMembers(boardId);
      const ownerCount = members.filter((m: any) => m.role === "OWNER").length;
      if (ownerCount <= 1) {
        throw new ApiError(400, "BOARD_OWNER_REQUIRED", "Board must have at least one OWNER");
      }
    }

    await boardsRepo.removeBoardMember(boardId, userId);
    await bumpBoardCacheVersion(boardId);
    return { ok: true };
  }

  async exportBoard(userId: string, boardId: string) {
    const board = await boardsRepo.findById(boardId);
    if (!board || board.archivedAt) throw new ApiError(404, "BOARD_NOT_FOUND", "Board not found");

    const wsMembership = await boardsRepo.isWorkspaceMember(board.workspaceId, userId);
    if (!wsMembership) throw new ApiError(403, "WORKSPACE_FORBIDDEN", "Not a workspace member");

    const [boardMember, policy] = await Promise.all([
      boardsRepo.isBoardMember(board.id, userId),
      getWorkspacePermissions(board.workspaceId),
    ]);
    if (!hasBoardPermission(policy, boardMember?.role, "board.exportBoard") && wsMembership.role !== "OWNER") {
      throw new ApiError(403, "BOARD_FORBIDDEN", "Insufficient permission to export board");
    }

    const fullBoard = await prisma.boards.findUnique({
      where: { id: boardId },
      include: {
        labels: true,
        lists: {
          where: { archivedAt: null },
          orderBy: { position: "asc" },
          include: {
            cards: {
              where: { archivedAt: null },
              orderBy: { position: "asc" },
              include: {
                checklists: {
                  include: {
                    items: { orderBy: { position: "asc" } },
                  },
                  orderBy: { position: "asc" },
                },
                cardLabels: {
                  include: { label: true },
                },
              },
            },
          },
        },
      },
    });

    if (!fullBoard) throw new ApiError(404, "BOARD_NOT_FOUND", "Board not found");

    return {
      version: "1.0",
      exportedAt: new Date().toISOString(),
      board: {
        name: fullBoard.name,
        description: fullBoard.description,
        visibility: fullBoard.visibility,
        backgroundColor: fullBoard.backgroundColor,
        labels: fullBoard.labels.map((l) => ({ name: l.name, color: l.color })),
        lists: fullBoard.lists.map((l) => ({
          name: l.name,
          position: typeof l.position === "number" ? l.position : Number(l.position),
          isDoing: l.isDoing,
          isDone: l.isDone,
          cards: l.cards.map((c) => ({
            title: c.title,
            description: c.description,
            position: typeof c.position === "number" ? c.position : Number(c.position),
            dueAt: c.dueAt,
            isDone: c.isDone,
            estimatedHours: c.estimatedHours,
            loggedSeconds: c.loggedSeconds,
            labels: c.cardLabels.map((cl) => cl.label.name),
            checklists: c.checklists.map((chk) => ({
              title: chk.title,
              position: typeof chk.position === "number" ? chk.position : Number(chk.position),
              items: chk.items.map((item) => ({
                title: item.title,
                isDone: item.isDone,
                position: typeof item.position === "number" ? item.position : Number(item.position),
              })),
            })),
          })),
        })),
      },
    };
  }

  async importBoard(userId: string, workspaceId: string, importData: any) {
    const wsMembership = await boardsRepo.isWorkspaceMember(workspaceId, userId);
    if (!wsMembership) throw new ApiError(403, "WORKSPACE_FORBIDDEN", "Not a workspace member");

    const policy = await getWorkspacePermissions(workspaceId);
    if (!hasWorkspacePermission(policy, wsMembership.role, "ws.createBoard")) {
      throw new ApiError(403, "WORKSPACE_FORBIDDEN", "Insufficient permission to import/create board");
    }

    if (!importData || !importData.board || !importData.board.name) {
      throw new ApiError(400, "INVALID_IMPORT_DATA", "Invalid JSON format for board import");
    }

    const bData = importData.board;

    const newBoard = await prisma.boards.create({
      data: {
        workspaceId,
        name: `${bData.name} (Imported)`,
        description: bData.description ?? null,
        visibility: bData.visibility === "PRIVATE" ? "PRIVATE" : "WORKSPACE",
        backgroundColor: bData.backgroundColor ?? "#667eea",
        members: {
          create: {
            userId,
            role: "OWNER",
          },
        },
      },
    });

    const labelMap: Record<string, string> = {};
    if (Array.isArray(bData.labels)) {
      for (const l of bData.labels) {
        const createdLabel = await prisma.labels.create({
          data: {
            boardId: newBoard.id,
            name: l.name,
            color: l.color ?? "#64748B",
          },
        });
        labelMap[l.name] = createdLabel.id;
      }
    }

    if (Array.isArray(bData.lists)) {
      for (const l of bData.lists) {
        const createdList = await prisma.lists.create({
          data: {
            boardId: newBoard.id,
            name: l.name,
            position: l.position ?? 1000,
            isDoing: l.isDoing ?? false,
            isDone: l.isDone ?? false,
          },
        });

        if (Array.isArray(l.cards)) {
          for (const c of l.cards) {
            const createdCard = await prisma.cards.create({
              data: {
                listId: createdList.id,
                title: c.title,
                description: c.description ?? null,
                position: c.position ?? 1000,
                dueAt: c.dueAt ? new Date(c.dueAt) : null,
                isDone: c.isDone ?? false,
                estimatedHours: c.estimatedHours ?? null,
                loggedSeconds: c.loggedSeconds ?? 0,
              },
            });

            if (Array.isArray(c.labels)) {
              for (const labelName of c.labels) {
                const labelId = labelMap[labelName];
                if (labelId) {
                  await prisma.card_labels.create({
                    data: {
                      cardId: createdCard.id,
                      labelId,
                    },
                  }).catch(() => {});
                }
              }
            }

            if (Array.isArray(c.checklists)) {
              for (const chk of c.checklists) {
                const createdChk = await prisma.checklists.create({
                  data: {
                    cardId: createdCard.id,
                    title: chk.title,
                    position: chk.position ?? 1000,
                  },
                });

                if (Array.isArray(chk.items)) {
                  for (const item of chk.items) {
                    await prisma.checklist_items.create({
                      data: {
                        checklistId: createdChk.id,
                        title: item.title,
                        isDone: item.isDone ?? false,
                        position: item.position ?? 1000,
                      },
                    });
                  }
                }
              }
            }
          }
        }
      }
    }

    return { board: newBoard };
  }
}

export const boardsService = new BoardsService();
