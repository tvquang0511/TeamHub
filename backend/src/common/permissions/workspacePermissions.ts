import { z } from "zod";
import prisma from "../../infrastructure/database/prisma";
import { cacheDel, cacheGetJson, cacheKey, cacheSetJson } from "../../infrastructure/redis/redisCache";

export type RoleName = "OWNER" | "ADMIN" | "MEMBER";

export const WORKSPACE_PERMISSION_KEYS = [
  "ws.createBoard",
  "ws.deleteBoard",
  "ws.inviteMembers",
  "ws.manageMembers",
  "ws.updateSettings",
  "ws.viewPrivateBoards",
  "ws.managePermissions",
] as const;

export type WorkspacePermissionKey = (typeof WORKSPACE_PERMISSION_KEYS)[number];

export const BOARD_PERMISSION_KEYS = [
  "board.updateSettings",
  "board.deleteBoard",
  "board.manageMembers",
  "board.manageLists",
  "board.deleteLists",
  "board.manageCards",
  "board.deleteCards",
  "board.markCardDone",
  "board.manageAssignees",
  "board.manageLabelsTopics",
  "board.manageSprints",
  "board.deleteAnyComment",
  "board.manageAttachments",
  "board.exportBoard",
  "board.useAiBreakdown",
  "board.viewAnalytics",
] as const;

export type BoardPermissionKey = (typeof BOARD_PERMISSION_KEYS)[number];

export type WorkspacePermissionsConfig = {
  workspace: {
    ADMIN: Record<WorkspacePermissionKey, boolean>;
    MEMBER: Record<WorkspacePermissionKey, boolean>;
  };
  board: {
    ADMIN: Record<BoardPermissionKey, boolean>;
    MEMBER: Record<BoardPermissionKey, boolean>;
  };
};

// Keys that MEMBER can NEVER hold (hard security guardrail)
export const LOCKED_FALSE_WS_MEMBER_KEYS: ReadonlySet<WorkspacePermissionKey> = new Set([
  "ws.viewPrivateBoards",
  "ws.managePermissions",
]);

export const DEFAULT_WORKSPACE_PERMISSIONS: WorkspacePermissionsConfig = {
  workspace: {
    ADMIN: {
      "ws.createBoard": true,
      "ws.deleteBoard": true,
      "ws.inviteMembers": true,
      "ws.manageMembers": true,
      "ws.updateSettings": true,
      "ws.viewPrivateBoards": true,
      "ws.managePermissions": true,
    },
    MEMBER: {
      "ws.createBoard": false,
      "ws.deleteBoard": false,
      "ws.inviteMembers": false,
      "ws.manageMembers": false,
      "ws.updateSettings": false,
      "ws.viewPrivateBoards": false,
      "ws.managePermissions": false,
    },
  },
  board: {
    ADMIN: {
      "board.updateSettings": true,
      "board.deleteBoard": true,
      "board.manageMembers": true,
      "board.manageLists": true,
      "board.deleteLists": true,
      "board.manageCards": true,
      "board.deleteCards": true,
      "board.markCardDone": true,
      "board.manageAssignees": true,
      "board.manageLabelsTopics": true,
      "board.manageSprints": true,
      "board.deleteAnyComment": true,
      "board.manageAttachments": true,
      "board.exportBoard": true,
      "board.useAiBreakdown": true,
      "board.viewAnalytics": true,
    },
    MEMBER: {
      "board.updateSettings": false,
      "board.deleteBoard": false,
      "board.manageMembers": false,
      "board.manageLists": true,
      "board.deleteLists": true,
      "board.manageCards": true,
      "board.deleteCards": true,
      "board.markCardDone": true,
      "board.manageAssignees": false,
      "board.manageLabelsTopics": false,
      "board.manageSprints": false,
      "board.deleteAnyComment": false,
      "board.manageAttachments": true,
      "board.exportBoard": false,
      "board.useAiBreakdown": true,
      "board.viewAnalytics": true,
    },
  },
};

const wsRoleMapSchema = z
  .record(z.enum(WORKSPACE_PERMISSION_KEYS), z.boolean())
  .optional();

const boardRoleMapSchema = z
  .record(z.enum(BOARD_PERMISSION_KEYS), z.boolean())
  .optional();

export const updateWorkspacePermissionsSchema = z.object({
  workspace: z
    .object({
      ADMIN: wsRoleMapSchema,
      MEMBER: wsRoleMapSchema,
    })
    .optional(),
  board: z
    .object({
      ADMIN: boardRoleMapSchema,
      MEMBER: boardRoleMapSchema,
    })
    .optional(),
});

export function resolveWorkspacePermissions(raw: unknown): WorkspacePermissionsConfig {
  const src = (raw && typeof raw === "object" ? raw : {}) as any;

  const mergeWs = (
    role: "ADMIN" | "MEMBER",
  ): Record<WorkspacePermissionKey, boolean> => {
    const base = { ...DEFAULT_WORKSPACE_PERMISSIONS.workspace[role] };
    const override = src?.workspace?.[role];
    if (override && typeof override === "object") {
      for (const key of WORKSPACE_PERMISSION_KEYS) {
        if (typeof override[key] === "boolean") {
          base[key] = override[key];
        }
      }
    }
    if (role === "MEMBER") {
      for (const lockedKey of LOCKED_FALSE_WS_MEMBER_KEYS) {
        base[lockedKey] = false;
      }
    }
    return base;
  };

  const mergeBoard = (
    role: "ADMIN" | "MEMBER",
  ): Record<BoardPermissionKey, boolean> => {
    const base = { ...DEFAULT_WORKSPACE_PERMISSIONS.board[role] };
    const override = src?.board?.[role];
    if (override && typeof override === "object") {
      for (const key of BOARD_PERMISSION_KEYS) {
        if (typeof override[key] === "boolean") {
          base[key] = override[key];
        }
      }
    }
    return base;
  };

  return {
    workspace: {
      ADMIN: mergeWs("ADMIN"),
      MEMBER: mergeWs("MEMBER"),
    },
    board: {
      ADMIN: mergeBoard("ADMIN"),
      MEMBER: mergeBoard("MEMBER"),
    },
  };
}

export function hasWorkspacePermission(
  policy: WorkspacePermissionsConfig,
  role: RoleName | null | undefined,
  key: WorkspacePermissionKey,
): boolean {
  if (!role) return false;
  if (role === "OWNER") return true;
  if (role === "MEMBER" && LOCKED_FALSE_WS_MEMBER_KEYS.has(key)) return false;
  return Boolean(policy.workspace[role]?.[key]);
}

export function hasBoardPermission(
  policy: WorkspacePermissionsConfig,
  role: RoleName | null | undefined,
  key: BoardPermissionKey,
): boolean {
  if (!role) return false;
  if (role === "OWNER") return true;
  return Boolean(policy.board[role]?.[key]);
}

export function applyWorkspacePermissionsUpdate(
  current: WorkspacePermissionsConfig,
  patch: z.infer<typeof updateWorkspacePermissionsSchema>,
  actorRole: RoleName,
): WorkspacePermissionsConfig {
  const next: WorkspacePermissionsConfig = {
    workspace: {
      ADMIN: { ...current.workspace.ADMIN },
      MEMBER: { ...current.workspace.MEMBER },
    },
    board: {
      ADMIN: { ...current.board.ADMIN },
      MEMBER: { ...current.board.MEMBER },
    },
  };

  // Guardrail: Only Workspace OWNER can modify Workspace ADMIN permissions.
  if (actorRole === "OWNER" && patch.workspace?.ADMIN) {
    for (const [k, v] of Object.entries(patch.workspace.ADMIN)) {
      if (typeof v === "boolean") {
        next.workspace.ADMIN[k as WorkspacePermissionKey] = v;
      }
    }
  }

  if (patch.workspace?.MEMBER) {
    for (const [k, v] of Object.entries(patch.workspace.MEMBER)) {
      const key = k as WorkspacePermissionKey;
      if (typeof v === "boolean" && !LOCKED_FALSE_WS_MEMBER_KEYS.has(key)) {
        next.workspace.MEMBER[key] = v;
      }
    }
  }

  if (patch.board?.ADMIN) {
    for (const [k, v] of Object.entries(patch.board.ADMIN)) {
      if (typeof v === "boolean") {
        next.board.ADMIN[k as BoardPermissionKey] = v;
      }
    }
  }

  if (patch.board?.MEMBER) {
    for (const [k, v] of Object.entries(patch.board.MEMBER)) {
      if (typeof v === "boolean") {
        next.board.MEMBER[k as BoardPermissionKey] = v;
      }
    }
  }

  return next;
}

const permsCacheKey = (workspaceId: string) => cacheKey("workspace", workspaceId, "permissions");
const PERMS_TTL_SEC = 300;

export async function getWorkspacePermissions(workspaceId: string): Promise<WorkspacePermissionsConfig> {
  const key = permsCacheKey(workspaceId);
  const cached = await cacheGetJson<WorkspacePermissionsConfig>(key);
  if (cached) return resolveWorkspacePermissions(cached);

  const ws = await prisma.workspaces.findUnique({
    where: { id: workspaceId },
    select: { permissions: true },
  });

  const resolved = resolveWorkspacePermissions(ws?.permissions);
  await cacheSetJson(key, resolved, PERMS_TTL_SEC);
  return resolved;
}

export async function invalidateWorkspacePermissionsCache(workspaceId: string): Promise<void> {
  await cacheDel(permsCacheKey(workspaceId));
}

export async function getBoardWorkspacePermissions(boardId: string): Promise<WorkspacePermissionsConfig> {
  const board = await prisma.boards.findUnique({
    where: { id: boardId },
    select: { workspaceId: true },
  });
  if (!board) return DEFAULT_WORKSPACE_PERMISSIONS;
  return getWorkspacePermissions(board.workspaceId);
}
