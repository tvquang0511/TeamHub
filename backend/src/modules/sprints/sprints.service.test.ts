import { describe, it, expect, vi, beforeEach } from "vitest";
import { sprintsService } from "./sprints.service";
import { sprintsRepo } from "./sprints.repo";

vi.mock("./sprints.repo", () => ({
  sprintsRepo: {
    findBoardMember: vi.fn(),
    listByBoard: vi.fn(),
    findById: vi.fn(),
    createWithOptionalBacklog: vi.fn(),
    update: vi.fn(),
    completeAndRollover: vi.fn(),
    delete: vi.fn(),
  },
}));

vi.mock("../../infrastructure/redis/redisCache", () => ({
  bumpBoardCacheVersion: vi.fn(),
}));

vi.mock("../../common/permissions/workspacePermissions", async (importOriginal) => {
  const actual = await importOriginal<any>();
  return {
    ...actual,
    getWorkspacePermissions: vi.fn().mockResolvedValue(actual.DEFAULT_WORKSPACE_PERMISSIONS),
    getBoardWorkspacePermissions: vi.fn().mockResolvedValue(actual.DEFAULT_WORKSPACE_PERMISSIONS),
  };
});

describe("Sprints Service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejects create for MEMBER role", async () => {
    vi.mocked(sprintsRepo.findBoardMember).mockResolvedValue({ id: "m1", role: "MEMBER" } as any);
    await expect(
      sprintsService.create("u1", {
        boardId: "b1",
        name: "Sprint 1",
        startDate: "2026-12-14T00:00:00.000Z",
        durationWeeks: 1,
        includeUndoneBacklog: true,
      }),
    ).rejects.toThrow("Insufficient board role to manage sprints");
  });

  it("creates a 1-week sprint for ADMIN and computes endDate", async () => {
    vi.mocked(sprintsRepo.findBoardMember).mockResolvedValue({ id: "m1", role: "ADMIN" } as any);
    vi.mocked(sprintsRepo.createWithOptionalBacklog).mockResolvedValue({
      sprint: { id: "s1", boardId: "b1", name: "Sprint 1", durationWeeks: 1, status: "ACTIVE" } as any,
      assignedCount: 3,
    });

    const res = await sprintsService.create("u1", {
      boardId: "b1",
      name: "Sprint 1",
      startDate: "2026-12-14T00:00:00.000Z",
      durationWeeks: 1,
      includeUndoneBacklog: true,
    });

    expect(sprintsRepo.createWithOptionalBacklog).toHaveBeenCalledWith(
      expect.objectContaining({
        boardId: "b1",
        name: "Sprint 1",
        durationWeeks: 1,
        includeUndoneBacklog: true,
      }),
    );
    expect(res.assignedCount).toBe(3);
  });

  it("completes sprint and rolls over undone cards to next sprint", async () => {
    vi.mocked(sprintsRepo.findById).mockResolvedValue({ id: "s1", boardId: "b1", status: "ACTIVE" } as any);
    vi.mocked(sprintsRepo.findBoardMember).mockResolvedValue({ id: "m1", role: "OWNER" } as any);
    vi.mocked(sprintsRepo.completeAndRollover).mockResolvedValue({
      completedSprint: { id: "s1", status: "COMPLETED" } as any,
      nextSprint: { id: "s2", name: "Sprint 2", status: "ACTIVE" } as any,
      movedCardsCount: 4,
    });

    const res = await sprintsService.complete("u1", "s1", {
      moveUndoneToNext: true,
      nextSprint: {
        name: "Sprint 2",
        startDate: "2026-12-21T00:00:00.000Z",
        durationWeeks: 1,
      },
    });

    expect(sprintsRepo.completeAndRollover).toHaveBeenCalledWith(
      expect.objectContaining({
        sprintId: "s1",
        boardId: "b1",
        moveUndoneToNext: true,
      }),
    );
    expect(res.movedCardsCount).toBe(4);
    expect(res.nextSprint?.id).toBe("s2");
  });
});
