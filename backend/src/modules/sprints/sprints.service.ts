import { z } from "zod";

import { ApiError } from "../../common/errors/ApiError";
import { getBoardWorkspacePermissions, hasBoardPermission } from "../../common/permissions/workspacePermissions";
import { bumpBoardCacheVersion } from "../../infrastructure/redis/redisCache";
import { sprintsRepo } from "./sprints.repo";

const DAY_MS = 24 * 60 * 60 * 1000;

export const createSprintInputSchema = z.object({
  boardId: z.string().uuid(),
  name: z.string().trim().min(1).max(100),
  startDate: z.string().min(1),
  durationWeeks: z.number().int().min(1).max(12).default(1),
  endDate: z.string().optional(),
  includeUndoneBacklog: z.boolean().optional().default(true),
});

export const updateSprintInputSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  durationWeeks: z.number().int().min(1).max(12).optional(),
});

export const completeSprintInputSchema = z.object({
  moveUndoneToNext: z.boolean().default(true),
  nextSprint: z
    .object({
      name: z.string().trim().min(1).max(100),
      startDate: z.string().min(1),
      durationWeeks: z.number().int().min(1).max(12).default(1),
      endDate: z.string().optional(),
    })
    .optional(),
});

function computeEndDate(start: Date, durationWeeks: number, explicitEnd?: string): Date {
  if (explicitEnd) {
    const d = new Date(explicitEnd);
    if (!Number.isNaN(d.getTime())) return d;
  }
  return new Date(start.getTime() + durationWeeks * 7 * DAY_MS - 1);
}

async function requireBoardAccess(boardId: string, userId: string, requireManager: boolean) {
  const membership = await sprintsRepo.findBoardMember(boardId, userId);
  if (!membership) {
    throw new ApiError(403, "BOARD_FORBIDDEN", "You are not a member of this board");
  }
  if (requireManager) {
    const policy = await getBoardWorkspacePermissions(boardId);
    if (!hasBoardPermission(policy, membership.role, "board.manageSprints")) {
      throw new ApiError(403, "BOARD_FORBIDDEN", "Insufficient board role to manage sprints");
    }
  }
  return membership;
}

export class SprintsService {
  async list(userId: string, boardId: string) {
    if (!boardId) throw new ApiError(400, "BOARD_INVALID", "boardId is required");
    await requireBoardAccess(boardId, userId, false);
    const sprints = await sprintsRepo.listByBoard(boardId);
    return { sprints };
  }

  async create(userId: string, input: z.infer<typeof createSprintInputSchema>) {
    await requireBoardAccess(input.boardId, userId, true);

    const startDate = new Date(input.startDate);
    if (Number.isNaN(startDate.getTime())) {
      throw new ApiError(400, "SPRINT_INVALID", "Invalid startDate");
    }
    const endDate = computeEndDate(startDate, input.durationWeeks, input.endDate);

    const result = await sprintsRepo.createWithOptionalBacklog({
      boardId: input.boardId,
      name: input.name,
      startDate,
      endDate,
      durationWeeks: input.durationWeeks,
      includeUndoneBacklog: input.includeUndoneBacklog ?? true,
    });

    await bumpBoardCacheVersion(input.boardId);
    return result;
  }

  async update(userId: string, sprintId: string, input: z.infer<typeof updateSprintInputSchema>) {
    const existing = await sprintsRepo.findById(sprintId);
    if (!existing) throw new ApiError(404, "SPRINT_NOT_FOUND", "Sprint not found");

    await requireBoardAccess(existing.boardId, userId, true);

    const nextStart = input.startDate ? new Date(input.startDate) : undefined;
    if (nextStart && Number.isNaN(nextStart.getTime())) {
      throw new ApiError(400, "SPRINT_INVALID", "Invalid startDate");
    }
    const nextDuration = input.durationWeeks ?? existing.durationWeeks;
    const nextEnd =
      input.endDate !== undefined
        ? new Date(input.endDate)
        : nextStart || input.durationWeeks !== undefined
          ? computeEndDate(nextStart ?? existing.startDate, nextDuration)
          : undefined;

    const sprint = await sprintsRepo.update(sprintId, {
      name: input.name,
      startDate: nextStart,
      endDate: nextEnd,
      durationWeeks: input.durationWeeks,
    });

    await bumpBoardCacheVersion(existing.boardId);
    return { sprint };
  }

  async complete(userId: string, sprintId: string, input: z.infer<typeof completeSprintInputSchema>) {
    const existing = await sprintsRepo.findById(sprintId);
    if (!existing) throw new ApiError(404, "SPRINT_NOT_FOUND", "Sprint not found");

    await requireBoardAccess(existing.boardId, userId, true);

    let nextSprintData:
      | { name: string; startDate: Date; endDate: Date; durationWeeks: number }
      | undefined;

    if (input.nextSprint) {
      const startDate = new Date(input.nextSprint.startDate);
      if (Number.isNaN(startDate.getTime())) {
        throw new ApiError(400, "SPRINT_INVALID", "Invalid nextSprint.startDate");
      }
      const endDate = computeEndDate(startDate, input.nextSprint.durationWeeks, input.nextSprint.endDate);
      nextSprintData = {
        name: input.nextSprint.name,
        startDate,
        endDate,
        durationWeeks: input.nextSprint.durationWeeks,
      };
    }

    const result = await sprintsRepo.completeAndRollover({
      sprintId,
      boardId: existing.boardId,
      nextSprint: nextSprintData,
      moveUndoneToNext: Boolean(input.moveUndoneToNext && nextSprintData),
    });

    await bumpBoardCacheVersion(existing.boardId);
    return result;
  }

  async delete(userId: string, sprintId: string) {
    const existing = await sprintsRepo.findById(sprintId);
    if (!existing) throw new ApiError(404, "SPRINT_NOT_FOUND", "Sprint not found");

    await requireBoardAccess(existing.boardId, userId, true);
    await sprintsRepo.delete(sprintId);
    await bumpBoardCacheVersion(existing.boardId);
    return { ok: true };
  }
}

export const sprintsService = new SprintsService();
