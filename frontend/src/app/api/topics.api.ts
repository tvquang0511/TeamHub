import { httpClient } from "./http";
import type { Topic } from "../types/api";

type TopicsEnvelope = { topics: any[] };
type TopicEnvelope = { topic: any };

export const mapTopic = (t: any): Topic => ({
  id: t.id,
  name: t.name,
  color: t.color ?? "#64748B",
  boardId: t.boardId ?? "",
  isArchived: Boolean(t.isArchived),
  createdAt: t.createdAt ?? new Date().toISOString(),
});

export const topicsApi = {
  listByBoard: async (boardId: string): Promise<Topic[]> => {
    const res = await httpClient.get<TopicsEnvelope>("/topics", { params: { boardId } });
    return (res.data.topics || []).map(mapTopic);
  },

  create: async (data: { boardId: string; name: string; color?: string | null }): Promise<Topic> => {
    const res = await httpClient.post<TopicEnvelope>("/topics", {
      boardId: data.boardId,
      name: data.name,
      color: data.color ?? null,
    });
    return mapTopic(res.data.topic);
  },

  update: async (id: string, data: { name?: string; color?: string | null; isArchived?: boolean }): Promise<Topic> => {
    const res = await httpClient.patch<TopicEnvelope>(`/topics/${id}`, {
      name: data.name,
      color: data.color,
      isArchived: data.isArchived,
    });
    return mapTopic(res.data.topic);
  },

  remove: async (id: string): Promise<void> => {
    await httpClient.delete(`/topics/${id}`);
  },
};
