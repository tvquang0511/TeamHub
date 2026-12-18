import { describe, it, expect, vi, beforeEach } from "vitest";
import { analyticsService } from "./analytics.service";
import { boardsRepo } from "../boards/boards.repo";
import prisma from "../../infrastructure/database/prisma";

vi.mock("../../config/env", () => ({
  default: { CACHE_ANALYTICS_TTL_SEC: 60 },
}));

vi.mock("../../infrastructure/redis/redisCache", () => ({
  cacheGetJson: vi.fn(),
  cacheSetJson: vi.fn(),
  cacheKey: vi.fn().mockReturnValue("k"),
  getAnalyticsCacheVersion: vi.fn().mockResolvedValue(1),
}));

vi.mock("../../common/permissions/workspacePermissions", async (importOriginal) => {
  const actual = await importOriginal<any>();
  return {
    ...actual,
    getWorkspacePermissions: vi.fn().mockResolvedValue(actual.DEFAULT_WORKSPACE_PERMISSIONS),
    getBoardWorkspacePermissions: vi.fn().mockResolvedValue(actual.DEFAULT_WORKSPACE_PERMISSIONS),
  };
});

vi.mock("../boards/boards.repo", () => ({
  boardsRepo: {
    findById: vi.fn(),
    isWorkspaceMember: vi.fn(),
    isBoardMember: vi.fn(),
    listBoardMembers: vi.fn(),
  },
}));

vi.mock("../../infrastructure/database/prisma", () => ({
  default: {
    topics: {
      findMany: vi.fn(),
    },
    cards: {
      findMany: vi.fn(),
    },
  },
}));

describe("Analytics Service - getBoardTopicAnalytics", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("should throw 404 when board is missing or archived", async () => {
    vi.mocked(boardsRepo.findById).mockResolvedValue(null);
    await expect(
      analyticsService.getBoardTopicAnalytics("u1", "b1", { range: "7d" }),
    ).rejects.toThrow("Board not found");
  });

  it("should reject non-member on PRIVATE board", async () => {
    vi.mocked(boardsRepo.findById).mockResolvedValue({
      id: "b1",
      workspaceId: "w1",
      visibility: "PRIVATE",
      archivedAt: null,
    } as any);
    vi.mocked(boardsRepo.isWorkspaceMember).mockResolvedValue({ id: "wm1", role: "MEMBER" } as any);
    vi.mocked(boardsRepo.isBoardMember).mockResolvedValue(null);

    await expect(
      analyticsService.getBoardTopicAnalytics("u1", "b1", { range: "7d" }),
    ).rejects.toThrow("You are not a member of this board");
  });

  it("should aggregate loggedSeconds by topic, sort descending, and pick topTopic", async () => {
    vi.mocked(boardsRepo.findById).mockResolvedValue({
      id: "b1",
      workspaceId: "w1",
      visibility: "WORKSPACE",
      archivedAt: null,
    } as any);
    vi.mocked(boardsRepo.isWorkspaceMember).mockResolvedValue({ id: "wm1", role: "MEMBER" } as any);

    vi.mocked((prisma as any).topics.findMany).mockResolvedValue([
      { id: "t1", name: "Backend", color: "#3B82F6" },
      { id: "t2", name: "Frontend", color: "#10B981" },
      { id: "t3", name: "DevOps", color: "#F59E0B" },
    ]);

    vi.mocked((prisma as any).cards.findMany).mockResolvedValue([
      { id: "c1", topicId: "t1", isDone: true, loggedSeconds: 3600, estimatedHours: 2 },
      { id: "c2", topicId: "t2", isDone: false, loggedSeconds: 7200, estimatedHours: 3 },
      { id: "c3", topicId: "t2", isDone: true, loggedSeconds: 3600, estimatedHours: 1 },
      { id: "c4", topicId: null, isDone: false, loggedSeconds: 1800, estimatedHours: 0.5 },
    ]);

    const res = await analyticsService.getBoardTopicAnalytics("u1", "b1", { range: "7d" });

    expect(res.range).toBe("7d");
    expect(res.totalCards).toBe(4);
    expect(res.totalLoggedSeconds).toBe(16200);
    expect(res.totalLoggedHours).toBe(4.5);
    expect(res.topTopic?.topic?.id).toBe("t2");
    expect(res.topTopic?.loggedHours).toBe(3);
    expect(res.topTopic?.percentage).toBe(66.7);

    // Order: t2 (10800s) -> t1 (3600s) -> unassigned (1800s) -> t3 (0s)
    expect(res.topics.map((t) => t.topic?.id ?? null)).toEqual(["t2", "t1", null, "t3"]);
  });

  it("getBoardWeeklyAnalytics returns week bounds, members, topics, and doneCards", async () => {
    vi.mocked(boardsRepo.findById).mockResolvedValue({
      id: "b1",
      workspaceId: "w1",
      visibility: "WORKSPACE",
      archivedAt: null,
    } as any);
    vi.mocked(boardsRepo.isWorkspaceMember).mockResolvedValue({ id: "wm1", role: "MEMBER" } as any);
    vi.mocked(boardsRepo.listBoardMembers).mockResolvedValue([
      { user: { id: "u1", displayName: "Alice", email: "a@test.com", avatarUrl: null } },
    ] as any);
    vi.mocked((prisma as any).topics.findMany).mockResolvedValue([
      { id: "t1", name: "Backend", color: "#3B82F6" },
    ]);
    const doneDate = new Date("2026-12-15T10:00:00.000Z");
    vi.mocked((prisma as any).cards.findMany).mockResolvedValue([
      {
        id: "c1",
        title: "Build API",
        doneAt: doneDate,
        updatedAt: doneDate,
        loggedSeconds: 5400,
        topicId: "t1",
        assignees: [
          { userId: "u1", user: { id: "u1", displayName: "Alice", email: "a@test.com", avatarUrl: null } },
        ],
      },
    ]);

    const res = await analyticsService.getBoardWeeklyAnalytics("u1", "b1", {
      weekStart: "2026-12-14",
      tzOffsetMinutes: -420,
    });

    expect(res.weekStart).toBe("2026-12-14");
    expect(res.weekEnd).toBe("2026-12-20");
    expect(res.members).toHaveLength(1);
    expect(res.doneCards).toEqual([
      {
        id: "c1",
        title: "Build API",
        doneAt: doneDate.toISOString(),
        loggedSeconds: 5400,
        topicId: "t1",
        assigneeIds: ["u1"],
      },
    ]);
  });
});
