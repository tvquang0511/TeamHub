import { httpClient } from "./http";
import type { Sprint } from "../types/api";

export const mapSprint = (s: any): Sprint => ({
  id: s.id,
  boardId: s.boardId ?? "",
  name: s.name,
  startDate: s.startDate,
  endDate: s.endDate,
  durationWeeks: Number(s.durationWeeks ?? 1),
  status: s.status === "COMPLETED" ? "COMPLETED" : "ACTIVE",
  createdAt: s.createdAt,
  updatedAt: s.updatedAt,
});

export const sprintsApi = {
  listByBoard: async (boardId: string): Promise<Sprint[]> => {
    const res = await httpClient.get<{ sprints: any[] }>("/sprints", { params: { boardId } });
    return (res.data.sprints || []).map(mapSprint);
  },

  create: async (data: {
    boardId: string;
    name: string;
    startDate: string;
    durationWeeks: number;
    endDate?: string;
    includeUndoneBacklog?: boolean;
  }): Promise<{ sprint: Sprint; assignedCount: number }> => {
    const res = await httpClient.post<{ sprint: any; assignedCount: number }>("/sprints", data);
    return {
      sprint: mapSprint(res.data.sprint),
      assignedCount: res.data.assignedCount ?? 0,
    };
  },

  update: async (
    id: string,
    data: { name?: string; startDate?: string; endDate?: string; durationWeeks?: number },
  ): Promise<Sprint> => {
    const res = await httpClient.patch<{ sprint: any }>(`/sprints/${id}`, data);
    return mapSprint(res.data.sprint);
  },

  completeAndRollover: async (
    id: string,
    data: {
      moveUndoneToNext: boolean;
      nextSprint?: {
        name: string;
        startDate: string;
        durationWeeks: number;
        endDate?: string;
      };
    },
  ): Promise<{ completedSprint: Sprint; nextSprint: Sprint | null; movedCardsCount: number }> => {
    const res = await httpClient.post<{
      completedSprint: any;
      nextSprint: any | null;
      movedCardsCount: number;
    }>(`/sprints/${id}/complete`, data);
    return {
      completedSprint: mapSprint(res.data.completedSprint),
      nextSprint: res.data.nextSprint ? mapSprint(res.data.nextSprint) : null,
      movedCardsCount: res.data.movedCardsCount ?? 0,
    };
  },

  remove: async (id: string): Promise<void> => {
    await httpClient.delete(`/sprints/${id}`);
  },
};
