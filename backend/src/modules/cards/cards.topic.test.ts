import { describe, it, expect, vi, beforeEach } from "vitest";
import { cardsService } from "./cards.service";
import { cardsRepo } from "./cards.repo";

vi.mock("../../config/env", () => ({
  default: { CACHE_CARD_DETAIL_TTL_SEC: 60 },
}));

vi.mock("../../infrastructure/database/prisma", () => ({
  default: {},
}));

vi.mock("../../infrastructure/queue/reminders.queue", () => ({
  enqueueReminderJob: vi.fn(),
  removeReminderJob: vi.fn(),
}));

vi.mock("../../common/permissions/workspacePermissions", async (importOriginal) => {
  const actual = await importOriginal<any>();
  return {
    ...actual,
    getWorkspacePermissions: vi.fn().mockResolvedValue(actual.DEFAULT_WORKSPACE_PERMISSIONS),
    getBoardWorkspacePermissions: vi.fn().mockResolvedValue(actual.DEFAULT_WORKSPACE_PERMISSIONS),
  };
});

vi.mock("./cards.repo", () => ({
  cardsRepo: {
    findById: vi.fn(),
    findList: vi.fn(),
    isWorkspaceMember: vi.fn(),
    isBoardMember: vi.fn(),
    findTopic: vi.fn(),
    update: vi.fn(),
  },
}));

vi.mock("../activities/activities.repo", () => ({
  activitiesRepo: {
    createSafe: vi.fn(),
  },
}));

vi.mock("../../infrastructure/redis/redisCache", () => ({
  bumpBoardCacheVersion: vi.fn(),
  cacheDel: vi.fn(),
  cacheGetJson: vi.fn(),
  cacheKey: vi.fn().mockReturnValue("k"),
  cacheSetJson: vi.fn(),
}));

describe("Cards Service - topic assignment", () => {
  const baseCard = {
    id: "c1",
    listId: "l1",
    title: "Task 1",
    dueAt: null,
    isDone: false,
    topicId: null,
    list: { board: { id: "b1", workspaceId: "w1", visibility: "WORKSPACE" } },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(cardsRepo.findById).mockResolvedValue(baseCard as any);
    vi.mocked(cardsRepo.isWorkspaceMember).mockResolvedValue({ id: "wm1", role: "MEMBER" } as any);
    vi.mocked(cardsRepo.isBoardMember).mockResolvedValue({ id: "bm1", role: "MEMBER" } as any);
    vi.mocked(cardsRepo.update).mockImplementation(async (_id, data) => ({
      ...baseCard,
      topicId: data.topicId ?? null,
    }) as any);
  });

  it("assigns a topic from the same board", async () => {
    vi.mocked(cardsRepo.findTopic).mockResolvedValue({ id: "t1", boardId: "b1", name: "Backend", color: "#3B82F6" } as any);

    const res = await cardsService.update("u1", "c1", { topicId: "t1" });
    expect(cardsRepo.update).toHaveBeenCalledWith("c1", expect.objectContaining({ topicId: "t1" }));
    expect(res.card.topicId).toBe("t1");
  });

  it("rejects a topic from a different board", async () => {
    vi.mocked(cardsRepo.findTopic).mockResolvedValue({ id: "t2", boardId: "b2", name: "Other", color: null } as any);

    await expect(cardsService.update("u1", "c1", { topicId: "t2" })).rejects.toThrow(
      "Topic does not belong to the same board",
    );
  });

  it("clears topic when topicId is null", async () => {
    await cardsService.update("u1", "c1", { topicId: null });
    expect(cardsRepo.update).toHaveBeenCalledWith("c1", expect.objectContaining({ topicId: null }));
  });

  it("clears topic automatically when moving card to another board", async () => {
    vi.mocked(cardsRepo.findList).mockResolvedValue({
      id: "l2",
      archivedAt: null,
      board: { id: "b2", workspaceId: "w1", archivedAt: null, visibility: "WORKSPACE" },
    } as any);

    await cardsService.update("u1", "c1", { listId: "l2" });
    expect(cardsRepo.update).toHaveBeenCalledWith("c1", expect.objectContaining({ listId: "l2", topicId: null }));
  });

  it("sets doneAt when marking card done and clears doneAt when unmarking", async () => {
    await cardsService.update("u1", "c1", { isDone: true });
    expect(cardsRepo.update).toHaveBeenCalledWith(
      "c1",
      expect.objectContaining({ isDone: true, doneAt: expect.any(Date) }),
    );

    await cardsService.update("u1", "c1", { isDone: false });
    expect(cardsRepo.update).toHaveBeenCalledWith(
      "c1",
      expect.objectContaining({ isDone: false, doneAt: null }),
    );
  });

  it("allows changing doneAt on a completed card", async () => {
    const doneAt = "2026-12-20T14:30:00.000Z";
    vi.mocked(cardsRepo.findById).mockResolvedValue({ ...baseCard, isDone: true } as any);

    await cardsService.update("u1", "c1", { doneAt });

    expect(cardsRepo.update).toHaveBeenCalledWith(
      "c1",
      expect.objectContaining({ doneAt: new Date(doneAt) }),
    );
  });

  it("rejects changing doneAt on an incomplete card", async () => {
    await expect(
      cardsService.update("u1", "c1", { doneAt: "2026-12-20T14:30:00.000Z" }),
    ).rejects.toThrow("Only completed cards can have their completion time changed");
    expect(cardsRepo.update).not.toHaveBeenCalled();
  });
});
