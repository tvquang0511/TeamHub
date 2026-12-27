import { z } from "zod";

import { ApiError } from "../../common/errors/ApiError";
import { getBoardWorkspacePermissions, hasBoardPermission } from "../../common/permissions/workspacePermissions";
import { bumpBoardCacheVersion } from "../../infrastructure/redis/redisCache";
import { topicsRepo } from "./topics.repo";

export const createTopicInputSchema = z.object({
  boardId: z.string().uuid(),
  name: z.string().trim().min(1).max(80),
  color: z.string().max(30).nullable().optional(),
});

export const updateTopicInputSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  color: z.string().max(30).nullable().optional(),
  isArchived: z.boolean().optional(),
});

async function requireBoardAccess(boardId: string, userId: string, requireManager: boolean) {
  const membership = await topicsRepo.findBoardMember(boardId, userId);
  if (!membership) {
    throw new ApiError(403, "BOARD_FORBIDDEN", "You are not a member of this board");
  }
  if (requireManager) {
    const policy = await getBoardWorkspacePermissions(boardId);
    if (!hasBoardPermission(policy, membership.role, "board.manageLabelsTopics")) {
      throw new ApiError(403, "BOARD_FORBIDDEN", "Insufficient board role to manage topics");
    }
  }
  return membership;
}

export class TopicsService {
  async list(userId: string, boardId: string) {
    if (!boardId) throw new ApiError(400, "BOARD_INVALID", "boardId is required");
    await requireBoardAccess(boardId, userId, false);
    const topics = await topicsRepo.listByBoard(boardId);
    return { topics };
  }

  async create(userId: string, input: z.infer<typeof createTopicInputSchema>) {
    await requireBoardAccess(input.boardId, userId, true);
    const topic = await topicsRepo.create(input.boardId, {
      name: input.name,
      color: input.color ?? null,
    });
    await bumpBoardCacheVersion(input.boardId);
    return { topic };
  }

  async update(userId: string, topicId: string, input: z.infer<typeof updateTopicInputSchema>) {
    const existing = await topicsRepo.findById(topicId);
    if (!existing) throw new ApiError(404, "TOPIC_NOT_FOUND", "Topic not found");

    await requireBoardAccess(existing.boardId, userId, true);
    const topic = await topicsRepo.update(topicId, {
      name: input.name,
      color: input.color === undefined ? undefined : input.color,
      isArchived: input.isArchived,
    });
    await bumpBoardCacheVersion(existing.boardId);
    return { topic };
  }

  async delete(userId: string, topicId: string) {
    const existing = await topicsRepo.findById(topicId);
    if (!existing) throw new ApiError(404, "TOPIC_NOT_FOUND", "Topic not found");

    await requireBoardAccess(existing.boardId, userId, true);
    await topicsRepo.delete(topicId);
    await bumpBoardCacheVersion(existing.boardId);
    return { ok: true };
  }
}

export const topicsService = new TopicsService();
