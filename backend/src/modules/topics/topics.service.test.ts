import { describe, it, expect, vi, beforeEach } from "vitest";
import { topicsService } from "./topics.service";
import { topicsRepo } from "./topics.repo";

vi.mock("./topics.repo", () => ({
  topicsRepo: {
    findBoardMember: vi.fn(),
    listByBoard: vi.fn(),
    create: vi.fn(),
    findById: vi.fn(),
    update: vi.fn(),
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

describe("Topics Service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("create", () => {
    it("should reject non-members", async () => {
      vi.mocked(topicsRepo.findBoardMember).mockResolvedValue(null);
      await expect(
        topicsService.create("u1", { boardId: "b1", name: "Backend" }),
      ).rejects.toThrow("You are not a member of this board");
    });

    it("should reject MEMBER role", async () => {
      vi.mocked(topicsRepo.findBoardMember).mockResolvedValue({ id: "m1", role: "MEMBER" } as any);
      await expect(
        topicsService.create("u1", { boardId: "b1", name: "Backend" }),
      ).rejects.toThrow("Insufficient board role to manage topics");
    });

    it("should create topic for ADMIN", async () => {
      vi.mocked(topicsRepo.findBoardMember).mockResolvedValue({ id: "m1", role: "ADMIN" } as any);
      vi.mocked(topicsRepo.create).mockResolvedValue({ id: "t1", boardId: "b1", name: "Backend", color: null } as any);

      const res = await topicsService.create("u1", { boardId: "b1", name: "Backend" });
      expect(topicsRepo.create).toHaveBeenCalledWith("b1", { name: "Backend", color: null });
      expect(res.topic.id).toBe("t1");
    });
  });

  describe("delete", () => {
    it("should throw 404 when topic not found", async () => {
      vi.mocked(topicsRepo.findById).mockResolvedValue(null);
      await expect(topicsService.delete("u1", "t1")).rejects.toThrow("Topic not found");
    });

    it("should delete topic for OWNER", async () => {
      vi.mocked(topicsRepo.findById).mockResolvedValue({ id: "t1", boardId: "b1" } as any);
      vi.mocked(topicsRepo.findBoardMember).mockResolvedValue({ id: "m1", role: "OWNER" } as any);
      vi.mocked(topicsRepo.delete).mockResolvedValue({} as any);

      await expect(topicsService.delete("u1", "t1")).resolves.toEqual({ ok: true });
      expect(topicsRepo.delete).toHaveBeenCalledWith("t1");
    });
  });
});
