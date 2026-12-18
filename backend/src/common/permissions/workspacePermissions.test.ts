import { describe, it, expect } from "vitest";
import {
  DEFAULT_WORKSPACE_PERMISSIONS,
  applyWorkspacePermissionsUpdate,
  hasBoardPermission,
  hasWorkspacePermission,
  resolveWorkspacePermissions,
} from "./workspacePermissions";

describe("workspacePermissions engine", () => {
  it("falls back to defaults when raw permissions is null or partial", () => {
    const resolved = resolveWorkspacePermissions(null);
    expect(resolved).toEqual(DEFAULT_WORKSPACE_PERMISSIONS);

    const partial = resolveWorkspacePermissions({
      workspace: { MEMBER: { "ws.createBoard": true, "ws.managePermissions": true } },
      board: { MEMBER: { "board.deleteCards": false } },
    });
    expect(partial.workspace.MEMBER["ws.createBoard"]).toBe(true);
    // Locked guardrail: MEMBER can never gain ws.managePermissions
    expect(partial.workspace.MEMBER["ws.managePermissions"]).toBe(false);
    expect(partial.board.MEMBER["board.deleteCards"]).toBe(false);
    expect(partial.board.MEMBER["board.manageCards"]).toBe(true);
  });

  it("OWNER always has every workspace and board permission", () => {
    const locked = resolveWorkspacePermissions({
      workspace: { ADMIN: { "ws.createBoard": false } },
      board: { ADMIN: { "board.deleteCards": false } },
    });
    expect(hasWorkspacePermission(locked, "OWNER", "ws.createBoard")).toBe(true);
    expect(hasBoardPermission(locked, "OWNER", "board.deleteCards")).toBe(true);
    expect(hasWorkspacePermission(locked, "ADMIN", "ws.createBoard")).toBe(false);
    expect(hasBoardPermission(locked, "ADMIN", "board.deleteCards")).toBe(false);
  });

  it("prevents Workspace ADMIN from mutating Workspace ADMIN permissions", () => {
    const current = resolveWorkspacePermissions({
      workspace: { ADMIN: { "ws.deleteBoard": false } },
    });

    const updatedByAdmin = applyWorkspacePermissionsUpdate(
      current,
      {
        workspace: {
          ADMIN: { "ws.deleteBoard": true },
          MEMBER: { "ws.createBoard": true },
        },
        board: {
          MEMBER: { "board.manageAssignees": true },
        },
      },
      "ADMIN",
    );

    // WS ADMIN column untouched when edited by ADMIN
    expect(updatedByAdmin.workspace.ADMIN["ws.deleteBoard"]).toBe(false);
    // WS MEMBER and Board columns updated
    expect(updatedByAdmin.workspace.MEMBER["ws.createBoard"]).toBe(true);
    expect(updatedByAdmin.board.MEMBER["board.manageAssignees"]).toBe(true);

    const updatedByOwner = applyWorkspacePermissionsUpdate(
      current,
      { workspace: { ADMIN: { "ws.deleteBoard": true } } },
      "OWNER",
    );
    expect(updatedByOwner.workspace.ADMIN["ws.deleteBoard"]).toBe(true);
  });
});
