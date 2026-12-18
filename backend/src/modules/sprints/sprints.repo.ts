import prisma from "../../infrastructure/database/prisma";

const sprintSelect = {
  id: true,
  boardId: true,
  name: true,
  startDate: true,
  endDate: true,
  durationWeeks: true,
  status: true,
  createdAt: true,
  updatedAt: true,
};

export const sprintsRepo = {
  findBoardMember: async (boardId: string, userId: string) => {
    return prisma.board_members.findUnique({
      where: { boardId_userId: { boardId, userId } },
      select: { id: true, role: true },
    });
  },

  listByBoard: async (boardId: string) => {
    // Auto-complete any ACTIVE sprint whose endDate has passed.
    await prisma.sprints.updateMany({
      where: { boardId, status: "ACTIVE", endDate: { lt: new Date() } },
      data: { status: "COMPLETED" },
    });

    return prisma.sprints.findMany({
      where: { boardId },
      orderBy: [{ status: "asc" }, { startDate: "desc" }, { createdAt: "desc" }],
      select: sprintSelect,
    });
  },

  findById: async (sprintId: string) => {
    return prisma.sprints.findUnique({
      where: { id: sprintId },
      select: sprintSelect,
    });
  },

  createWithOptionalBacklog: async (data: {
    boardId: string;
    name: string;
    startDate: Date;
    endDate: Date;
    durationWeeks: number;
    includeUndoneBacklog: boolean;
  }) => {
    return prisma.$transaction(async (tx) => {
      // Ensure at most 1 ACTIVE sprint per board
      await tx.sprints.updateMany({
        where: { boardId: data.boardId, status: "ACTIVE" },
        data: { status: "COMPLETED" },
      });

      const created = await tx.sprints.create({
        data: {
          boardId: data.boardId,
          name: data.name,
          startDate: data.startDate,
          endDate: data.endDate,
          durationWeeks: data.durationWeeks,
          status: "ACTIVE",
        },
        select: sprintSelect,
      });

      let assignedCount = 0;
      if (data.includeUndoneBacklog) {
        // Pull undone, non-canceled cards from backlog (and most recently completed sprint if any).
        const lastCompleted = await tx.sprints.findFirst({
          where: { boardId: data.boardId, status: "COMPLETED", id: { not: created.id } },
          orderBy: { endDate: "desc" },
          select: { id: true },
        });
        const res = await tx.cards.updateMany({
          where: {
            archivedAt: null,
            isDone: false,
            isCanceled: false,
            list: { boardId: data.boardId, archivedAt: null },
            OR: lastCompleted
              ? [{ sprintId: null }, { sprintId: lastCompleted.id }]
              : [{ sprintId: null }],
          },
          data: { sprintId: created.id },
        });
        assignedCount = res.count;
      }

      return { sprint: created, assignedCount };
    });
  },

  update: async (
    sprintId: string,
    data: {
      name?: string;
      startDate?: Date;
      endDate?: Date;
      durationWeeks?: number;
      status?: "ACTIVE" | "COMPLETED";
    },
  ) => {
    return prisma.sprints.update({
      where: { id: sprintId },
      data,
      select: sprintSelect,
    });
  },

  completeAndRollover: async (params: {
    sprintId: string;
    boardId: string;
    nextSprint?: {
      name: string;
      startDate: Date;
      endDate: Date;
      durationWeeks: number;
    };
    moveUndoneToNext: boolean;
  }) => {
    return prisma.$transaction(async (tx) => {
      const completed = await tx.sprints.update({
        where: { id: params.sprintId },
        data: { status: "COMPLETED" },
        select: sprintSelect,
      });

      let nextSprint = null;
      let movedCardsCount = 0;

      if (params.nextSprint) {
        await tx.sprints.updateMany({
          where: { boardId: params.boardId, status: "ACTIVE" },
          data: { status: "COMPLETED" },
        });

        nextSprint = await tx.sprints.create({
          data: {
            boardId: params.boardId,
            name: params.nextSprint.name,
            startDate: params.nextSprint.startDate,
            endDate: params.nextSprint.endDate,
            durationWeeks: params.nextSprint.durationWeeks,
            status: "ACTIVE",
          },
          select: sprintSelect,
        });

        if (params.moveUndoneToNext) {
          const moved = await tx.cards.updateMany({
            where: {
              sprintId: params.sprintId,
              isDone: false,
              isCanceled: false,
              archivedAt: null,
            },
            data: { sprintId: nextSprint.id },
          });
          movedCardsCount = moved.count;
        }
      }

      return { completedSprint: completed, nextSprint, movedCardsCount };
    });
  },

  delete: async (sprintId: string) => {
    return prisma.sprints.delete({ where: { id: sprintId } });
  },
};
