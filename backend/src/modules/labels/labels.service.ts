import { z } from "zod";

import { ApiError } from "../../common/errors/ApiError";
import { getBoardWorkspacePermissions, hasBoardPermission } from "../../common/permissions/workspacePermissions";
import { bumpBoardCacheVersion } from "../../infrastructure/redis/redisCache";
import { labelsRepo } from "./labels.repo";

export const createLabelInputSchema = z.object({
  boardId: z.string().uuid(),
  name: z.string().min(1).max(80),
  color: z.string().max(30).nullable().optional(),
});

export const updateLabelInputSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  color: z.string().max(30).nullable().optional(),
  isArchived: z.boolean().optional(),
});

export class LabelsService {
  async list(userId: string, boardId: string) {
    if (!boardId) throw new ApiError(400, "BOARD_INVALID", "boardId is required");

    const membership = await labelsRepo.findBoardMember(boardId, userId);
    if (!membership) {
      throw new ApiError(403, "BOARD_FORBIDDEN", "You are not a member of this board");
    }

    const labels = await labelsRepo.listByBoard(boardId);
    return { labels };
  }

  async create(userId: string, input: z.infer<typeof createLabelInputSchema>) {
    const membership = await labelsRepo.findBoardMember(input.boardId, userId);
    if (!membership) {
      throw new ApiError(403, "BOARD_FORBIDDEN", "You are not a member of this board");
    }

    const policy = await getBoardWorkspacePermissions(input.boardId);
    if (!hasBoardPermission(policy, membership.role, "board.manageLabelsTopics")) {
      throw new ApiError(403, "BOARD_FORBIDDEN", "Insufficient board role to manage labels");
    }

    const label = await labelsRepo.create(input.boardId, {
      name: input.name,
      color: input.color ?? null,
    });

    await bumpBoardCacheVersion(input.boardId);

    return { label };
  }

  async update(userId: string, labelId: string, input: z.infer<typeof updateLabelInputSchema>) {
    const existing = await labelsRepo.findById(labelId);
    if (!existing) throw new ApiError(404, "LABEL_NOT_FOUND", "Label not found");

    const membership = await labelsRepo.findBoardMember(existing.boardId, userId);
    if (!membership) {
      throw new ApiError(403, "BOARD_FORBIDDEN", "You are not a member of this board");
    }
    const policy = await getBoardWorkspacePermissions(existing.boardId);
    if (!hasBoardPermission(policy, membership.role, "board.manageLabelsTopics")) {
      throw new ApiError(403, "BOARD_FORBIDDEN", "Insufficient board role to manage labels");
    }

    const label = await labelsRepo.update(labelId, {
      name: input.name,
      color: input.color === undefined ? undefined : input.color,
      isArchived: input.isArchived,
    });

    await bumpBoardCacheVersion(existing.boardId);

    return { label };
  }

  async delete(userId: string, labelId: string) {
    const existing = await labelsRepo.findById(labelId);
    if (!existing) throw new ApiError(404, "LABEL_NOT_FOUND", "Label not found");

    const membership = await labelsRepo.findBoardMember(existing.boardId, userId);
    if (!membership) {
      throw new ApiError(403, "BOARD_FORBIDDEN", "You are not a member of this board");
    }
    const policy = await getBoardWorkspacePermissions(existing.boardId);
    if (!hasBoardPermission(policy, membership.role, "board.manageLabelsTopics")) {
      throw new ApiError(403, "BOARD_FORBIDDEN", "Insufficient board role to manage labels");
    }

    await labelsRepo.delete(labelId);

    await bumpBoardCacheVersion(existing.boardId);
    return { ok: true };
  }
}

export const labelsService = new LabelsService();
