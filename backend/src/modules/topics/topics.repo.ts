import prisma from "../../infrastructure/database/prisma";

const topicSelect = {
  id: true,
  boardId: true,
  name: true,
  color: true,
  isArchived: true,
  createdAt: true,
};

export const topicsRepo = {
  findBoardMember: async (boardId: string, userId: string) => {
    return prisma.board_members.findUnique({
      where: { boardId_userId: { boardId, userId } },
      select: { id: true, role: true },
    });
  },

  listByBoard: async (boardId: string) => {
    return (prisma as any).topics.findMany({
      where: { boardId },
      orderBy: [{ isArchived: "asc" }, { createdAt: "asc" }, { id: "asc" }],
      select: topicSelect,
    });
  },

  create: async (boardId: string, data: { name: string; color?: string | null }) => {
    return (prisma as any).topics.create({
      data: {
        boardId,
        name: data.name,
        color: data.color ?? null,
      },
      select: topicSelect,
    });
  },

  findById: async (topicId: string) => {
    return (prisma as any).topics.findUnique({
      where: { id: topicId },
      select: topicSelect,
    });
  },

  update: async (topicId: string, data: { name?: string; color?: string | null; isArchived?: boolean }) => {
    return (prisma as any).topics.update({
      where: { id: topicId },
      data: {
        name: data.name,
        color: data.color === undefined ? undefined : data.color,
        isArchived: data.isArchived,
      },
      select: topicSelect,
    });
  },

  delete: async (topicId: string) => {
    // cards.topicId has onDelete: SetNull, so deleting a topic cleanly unassigns it from cards.
    return (prisma as any).topics.delete({ where: { id: topicId } });
  },
};
