import { z } from 'zod';
import { ApiError } from '../../common/errors/ApiError';
import { workspacesRepo } from './workspaces.repo';
import { workspace_member_role } from '@prisma/client';
import env from '../../config/env';
import { presignPutObject, buildPublicStorageUrl } from '../../infrastructure/storage';
import { enqueueDeleteObject } from "../../infrastructure/queue/blobs.queue";
import { bumpBoardCacheVersion } from "../../infrastructure/redis/redisCache";
import {
  DEFAULT_WORKSPACE_PERMISSIONS,
  applyWorkspacePermissionsUpdate,
  getWorkspacePermissions,
  hasWorkspacePermission,
  invalidateWorkspacePermissionsCache,
  resolveWorkspacePermissions,
  updateWorkspacePermissionsSchema,
} from "../../common/permissions/workspacePermissions";

export const createWorkspaceInputSchema = z.object({
  name: z.string().min(1).max(200),
  description: z.string().max(1000).optional(),
});

export const updateWorkspaceInputSchema = z.object({
  name: z.string().min(1).max(200).optional(),
  description: z.string().max(1000).nullable().optional(),
});

const workspaceBgInitBodySchema = z.object({
  fileName: z.string().min(1).max(500),
  contentType: z.string().min(1).max(200),
});

const workspaceBgCommitBodySchema = z.object({
  objectKey: z.string().min(1).max(2000),
});

function publicWorkspace(ws: {
  id: string;
  name: string;
  description?: string | null;
  backgroundImageUrl?: string | null;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: ws.id,
    name: ws.name,
    description: ws.description ?? null,
    backgroundImageUrl: ws.backgroundImageUrl ?? null,
    createdAt: ws.createdAt,
    updatedAt: ws.updatedAt,
  };
}

export const workspacesService = {
  async createWorkspace(userId: string, input: { name: string; description?: string }) {
    const ws = await workspacesRepo.createWorkspace({
      name: input.name,
      description: input.description ?? null,
    });
    await workspacesRepo.createMember({
      workspaceId: ws.id,
      userId,
      role: 'OWNER',
    });

    return { workspace: publicWorkspace(ws) };
  },

  async listMyWorkspaces(userId: string) {
    const rows = await workspacesRepo.listMyWorkspaces(userId);
    return {
      workspaces: rows.map((r) => ({
        ...publicWorkspace(r.workspace),
        role: r.role,
      })),
    };
  },

  async getWorkspaceDetail(userId: string, workspaceId: string) {
    const membership = await workspacesRepo.findMembership(workspaceId, userId);
    if (!membership) {
      throw new ApiError(403, 'WORKSPACE_FORBIDDEN', 'Not a workspace member');
    }

    const ws = await workspacesRepo.getWorkspaceById(workspaceId);
    if (!ws) {
      throw new ApiError(404, 'WORKSPACE_NOT_FOUND', 'Workspace not found');
    }

    const policy = resolveWorkspacePermissions((ws as any).permissions);
    const actor = {
      role: membership.role,
      isOwner: membership.role === 'OWNER',
      canCreateBoard: hasWorkspacePermission(policy, membership.role, 'ws.createBoard'),
      canDeleteBoard: hasWorkspacePermission(policy, membership.role, 'ws.deleteBoard'),
      canInviteMembers: hasWorkspacePermission(policy, membership.role, 'ws.inviteMembers'),
      canManageMembers: hasWorkspacePermission(policy, membership.role, 'ws.manageMembers'),
      canUpdateSettings: hasWorkspacePermission(policy, membership.role, 'ws.updateSettings'),
      canManagePermissions: hasWorkspacePermission(policy, membership.role, 'ws.managePermissions'),
    };

    return { workspace: publicWorkspace(ws), actor };
  },

  async getPermissions(userId: string, workspaceId: string) {
    const membership = await workspacesRepo.findMembership(workspaceId, userId);
    if (!membership) {
      throw new ApiError(403, 'WORKSPACE_FORBIDDEN', 'Not a workspace member');
    }

    const policy = await getWorkspacePermissions(workspaceId);
    return {
      permissions: policy,
      defaults: DEFAULT_WORKSPACE_PERMISSIONS,
      actor: {
        role: membership.role,
        canManagePermissions: hasWorkspacePermission(policy, membership.role, 'ws.managePermissions'),
        canEditWorkspaceAdmin: membership.role === 'OWNER',
      },
    };
  },

  async updatePermissions(actorId: string, workspaceId: string, rawBody: unknown) {
    const membership = await workspacesRepo.findMembership(workspaceId, actorId);
    if (!membership) {
      throw new ApiError(403, 'WORKSPACE_FORBIDDEN', 'Not a workspace member');
    }

    const current = await getWorkspacePermissions(workspaceId);
    if (!hasWorkspacePermission(current, membership.role, 'ws.managePermissions')) {
      throw new ApiError(403, 'WORKSPACE_FORBIDDEN', 'Insufficient permission to manage workspace permissions');
    }

    const patch = updateWorkspacePermissionsSchema.parse(rawBody);
    const next = applyWorkspacePermissionsUpdate(current, patch, membership.role);

    await workspacesRepo.updateWorkspace(workspaceId, { permissions: next });
    await invalidateWorkspacePermissionsCache(workspaceId);

    const boardIds = await workspacesRepo.listBoardIds(workspaceId);
    await Promise.all(boardIds.map((bid) => bumpBoardCacheVersion(bid)));

    return {
      permissions: next,
      actor: {
        role: membership.role,
        canManagePermissions: hasWorkspacePermission(next, membership.role, 'ws.managePermissions'),
        canEditWorkspaceAdmin: membership.role === 'OWNER',
      },
    };
  },

  async updateWorkspace(actorId: string, workspaceId: string, input: { name?: string; description?: string | null }) {
    const membership = await workspacesRepo.findMembership(workspaceId, actorId);
    if (!membership) throw new ApiError(403, 'WORKSPACE_FORBIDDEN', 'Not a workspace member');
    const policy = await getWorkspacePermissions(workspaceId);
    if (!hasWorkspacePermission(policy, membership.role, 'ws.updateSettings')) {
      throw new ApiError(403, 'WORKSPACE_FORBIDDEN', 'Insufficient permission to update workspace settings');
    }
    const ws = await workspacesRepo.updateWorkspace(workspaceId, input);
    return { workspace: publicWorkspace(ws) };
  },

  async deleteWorkspace(actorId: string, workspaceId: string) {
    await workspacesRepo.deleteWorkspace(workspaceId);
    return { ok: true };
  },

  async listMembers(userId: string, workspaceId: string) {
    const membership = await workspacesRepo.findMembership(workspaceId, userId);
    if (!membership) {
      throw new ApiError(403, 'WORKSPACE_FORBIDDEN', 'Not a workspace member');
    }

    const members = await workspacesRepo.listMembers(workspaceId);
    return {
      members: members.map((m) => ({
        id: m.id,
        userId: m.userId,
        email: m.user.email,
        displayName: m.user.displayName,
        avatarUrl: m.user.avatarUrl ?? null,
        role: m.role,
      })),
    };
  },

  async updateMemberRole(
    actorId: string,
    workspaceId: string,
    targetUserId: string,
    role: Extract<workspace_member_role, 'ADMIN' | 'MEMBER'>,
  ) {
    const actorMembership = await workspacesRepo.findMembership(workspaceId, actorId);
    if (!actorMembership) throw new ApiError(403, 'WORKSPACE_FORBIDDEN', 'Not a workspace member');
    const policy = await getWorkspacePermissions(workspaceId);
    if (!hasWorkspacePermission(policy, actorMembership.role, 'ws.manageMembers')) {
      throw new ApiError(403, 'WORKSPACE_FORBIDDEN', 'Insufficient permission to manage workspace members');
    }

    const target = await workspacesRepo.findMembership(workspaceId, targetUserId);
    if (!target) throw new ApiError(404, 'WORKSPACE_MEMBER_NOT_FOUND', 'Member not found');

    // Keep OWNER immutable via this endpoint.
    if (target.role === 'OWNER') {
      throw new ApiError(400, 'WORKSPACE_MEMBER_INVALID', 'Cannot change OWNER role');
    }

    await workspacesRepo.updateMemberRole(workspaceId, targetUserId, role);
    return { ok: true };
  },

  async removeMember(actorId: string, workspaceId: string, targetUserId: string) {
    const actorMembership = await workspacesRepo.findMembership(workspaceId, actorId);
    if (!actorMembership) throw new ApiError(403, 'WORKSPACE_FORBIDDEN', 'Not a workspace member');
    const policy = await getWorkspacePermissions(workspaceId);
    if (!hasWorkspacePermission(policy, actorMembership.role, 'ws.manageMembers')) {
      throw new ApiError(403, 'WORKSPACE_FORBIDDEN', 'Insufficient permission to manage workspace members');
    }

    const target = await workspacesRepo.findMembership(workspaceId, targetUserId);
    if (!target) throw new ApiError(404, 'WORKSPACE_MEMBER_NOT_FOUND', 'Member not found');

    // Prevent removing the last OWNER.
    if (target.role === 'OWNER') {
      const ownerCount = await workspacesRepo.countOwners(workspaceId);
      if (ownerCount <= 1) throw new ApiError(400, 'WORKSPACE_OWNER_REQUIRED', 'Workspace must have at least one OWNER');
    }

    await workspacesRepo.removeMember(workspaceId, targetUserId);
    return { ok: true };
  },

  async leave(userId: string, workspaceId: string) {
    const membership = await workspacesRepo.findMembership(workspaceId, userId);
    if (!membership) throw new ApiError(403, 'WORKSPACE_FORBIDDEN', 'Not a workspace member');

    if (membership.role === 'OWNER') {
      const ownerCount = await workspacesRepo.countOwners(workspaceId);
      if (ownerCount <= 1) throw new ApiError(400, 'WORKSPACE_OWNER_REQUIRED', 'Workspace must have at least one OWNER');
    }

    await workspacesRepo.removeMember(workspaceId, userId);
    return { ok: true };
  },

  async initBackgroundUpload(actorId: string, workspaceId: string, rawBody: unknown) {
    const membership = await workspacesRepo.findMembership(workspaceId, actorId);
    if (!membership) throw new ApiError(403, 'WORKSPACE_FORBIDDEN', 'Not a workspace member');
    const policy = await getWorkspacePermissions(workspaceId);
    if (!hasWorkspacePermission(policy, membership.role, 'ws.updateSettings')) {
      throw new ApiError(403, 'WORKSPACE_FORBIDDEN', 'Insufficient permission to update workspace settings');
    }

    const { fileName, contentType } = workspaceBgInitBodySchema.parse(rawBody);

    if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(contentType)) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Unsupported background content type');
    }

    const endpoint = env.STORAGE_ENDPOINT;
    const accessKeyId = env.STORAGE_ACCESS_KEY;
    const secretAccessKey = env.STORAGE_SECRET_KEY;
    const region = env.STORAGE_REGION;
    const bucket = env.STORAGE_BUCKET_PUBLIC;

    // Fixed key per workspace to prevent accumulating old backgrounds.
    const objectKey = `workspace-backgrounds/${workspaceId}`;

    const presigned = presignPutObject({
      endpoint,
      accessKeyId,
      secretAccessKey,
      region,
      bucket,
      objectKey,
      contentType,
      expiresInSeconds: 300,
    });

    return { upload: presigned };
  },

  async commitBackgroundUpload(actorId: string, workspaceId: string, rawBody: unknown) {
    const { objectKey } = workspaceBgCommitBodySchema.parse(rawBody);

    const expectedKey = `workspace-backgrounds/${workspaceId}`;
    if (objectKey !== expectedKey) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid workspace background objectKey');
    }

    const bucket = env.STORAGE_BUCKET_PUBLIC;
    const backgroundImageUrlBase = buildPublicStorageUrl(bucket, objectKey);
    const backgroundImageUrl = `${backgroundImageUrlBase}?v=${Date.now()}`;

    const existing = await workspacesRepo.getWorkspaceById(workspaceId);
    const ws = await workspacesRepo.updateWorkspace(workspaceId, { backgroundImageUrl });

    // Best-effort cleanup of legacy timestamped background keys.
    const prevUrl = existing?.backgroundImageUrl;
    if (prevUrl) {
      try {
        const u = new URL(prevUrl);
        const prevUrlBase = new URL(u.pathname, u.origin).toString();
        if (prevUrlBase !== backgroundImageUrlBase) {
          const parts = u.pathname.split('/').filter(Boolean).map(decodeURIComponent);
          const prevBucket = parts[0];
          const prevObjectKey = parts.slice(1).join('/');
          if (
            prevBucket &&
            prevObjectKey &&
            prevObjectKey.startsWith(`workspace-backgrounds/${workspaceId}/`)
          ) {
            await enqueueDeleteObject({ bucket: prevBucket, objectKey: prevObjectKey });
          }
        }
      } catch {
        // ignore
      }
    }

    // Also delete fixed key when background is later cleared (if you add such endpoint).
    return { workspace: publicWorkspace(ws) };
  },
};
