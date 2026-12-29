import { httpClient } from "./http";
import type {
  Card,
  CreateCardRequest,
  Label,
  Topic,
  ReminderJob,
  UpdateCardRequest,
  MoveCardRequest,
  User,
} from "../types/api";

type CardEnvelope = { card: any };
type CardsEnvelope = { cards: any[] };
type RemindersEnvelope = { reminders: ReminderJob[] };
type ReminderEnvelope = { reminder: ReminderJob };

const mapLabel = (l: any): Label => ({
  id: l.id,
  name: l.name,
  color: l.color ?? "#64748B",
  boardId: l.boardId ?? "",
  createdAt: l.createdAt ?? new Date().toISOString(),
});

const mapTopic = (t: any): Topic => ({
  id: t.id,
  name: t.name,
  color: t.color ?? "#64748B",
  boardId: t.boardId ?? "",
  createdAt: t.createdAt ?? new Date().toISOString(),
});

const mapUser = (u: any): User => ({
  id: u.id,
  email: u.email ?? "",
  displayName: u.displayName ?? "",
  avatarUrl: u.avatarUrl ?? null,
  createdAt: u.createdAt ?? new Date().toISOString(),
});

const mapCard = (c: any): Card => ({
  id: c.id,
  title: c.title,
  description: c.description ?? undefined,
  listId: c.listId,
  position: typeof c.position === "number" ? c.position : Number(c.position ?? 0),
  dueAt: c.dueAt ?? undefined,
  isDone: c.isDone ?? undefined,
  doneAt: c.doneAt ?? null,
  isCanceled: c.isCanceled ?? false,
  canceledAt: c.canceledAt ?? null,
  estimatedHours: c.estimatedHours !== undefined ? c.estimatedHours : null,
  loggedSeconds: c.loggedSeconds ?? 0,
  timerStartedAt: c.timerStartedAt ?? null,
  timerStartedBy: c.timerStartedBy ?? null,
  labels: Array.isArray(c.labels) ? c.labels.map(mapLabel) : [],
  topicId: c.topicId ?? c.topic?.id ?? null,
  topic: c.topic ? mapTopic(c.topic) : null,
  sprintId: c.sprintId ?? null,
  assignees: Array.isArray(c.assignees) ? c.assignees.map(mapUser) : [],
  createdAt: c.createdAt ?? new Date().toISOString(),
  updatedAt: c.updatedAt ?? new Date().toISOString(),
});

export const cardsApi = {
  // Get card by ID
  getById: async (id: string): Promise<Card> => {
    const response = await httpClient.get<CardEnvelope>(`/cards/${id}`);
    return mapCard(response.data.card);
  },

  // Create card
  create: async (data: CreateCardRequest & { dueAt?: string }): Promise<Card> => {
    const response = await httpClient.post<CardEnvelope>("/cards", {
      title: data.title,
      description: data.description,
      listId: data.listId,
      sprintId: data.sprintId ?? undefined,
      dueAt: data.dueAt ?? undefined,
    });
    return mapCard(response.data.card);
  },

  // List cards by list
  listByList: async (listId: string): Promise<Card[]> => {
    const response = await httpClient.get<CardsEnvelope>("/cards", {
      params: { listId },
    });
    return (response.data.cards || []).map(mapCard);
  },

  // Update card
  update: async (id: string, data: UpdateCardRequest): Promise<Card> => {
    const response = await httpClient.patch<CardEnvelope>(`/cards/${id}`, {
      title: data.title,
      description: data.description,
      dueAt: data.dueAt === undefined ? data.dueDate : data.dueAt,
      isDone: data.isDone,
      doneAt: data.doneAt,
      isCanceled: data.isCanceled,
      topicId: data.topicId,
      sprintId: data.sprintId,
    });
    return mapCard(response.data.card);
  },

  setDueDate: async (id: string, dueAt: string | null): Promise<Card> => {
    const response = await httpClient.patch<CardEnvelope>(`/cards/${id}/due-date`, { dueAt });
    return mapCard(response.data.card);
  },

  setDone: async (id: string, isDone: boolean): Promise<Card> => {
    const response = await httpClient.patch<CardEnvelope>(`/cards/${id}/done`, { isDone });
    return mapCard(response.data.card);
  },

  // Delete card
  delete: async (id: string): Promise<void> => {
    await httpClient.delete(`/cards/${id}`);
  },

  // Move card (between lists or reorder within list)
  move: async (id: string, data: MoveCardRequest): Promise<Card> => {
    const response = await httpClient.post<CardEnvelope>(`/cards/${id}/move`, {
      listId: data.toListId ?? undefined,
      prevId: data.prevCardId ?? null,
      nextId: data.nextCardId ?? null,
    });
    return mapCard(response.data.card);
  },

  // Reminders (per-user)
  listReminders: async (cardId: string): Promise<ReminderJob[]> => {
    const response = await httpClient.get<RemindersEnvelope>(`/cards/${cardId}/reminders`);
    return response.data.reminders ?? [];
  },

  setReminder: async (cardId: string, remindAt: string): Promise<ReminderJob> => {
    const response = await httpClient.put<ReminderEnvelope>(`/cards/${cardId}/reminders`, { remindAt });
    return response.data.reminder;
  },

  cancelReminder: async (cardId: string, reminderJobId: string): Promise<void> => {
    await httpClient.delete(`/cards/${cardId}/reminders/${reminderJobId}`);
  },

  startTimer: async (cardId: string): Promise<Card> => {
    const response = await httpClient.patch<any>(`/cards/${cardId}/timer/start`);
    return mapCard(response.data.card || response.data);
  },

  stopTimer: async (cardId: string): Promise<Card> => {
    const response = await httpClient.patch<any>(`/cards/${cardId}/timer/stop`);
    return mapCard(response.data.card || response.data);
  },

  logTimeManual: async (cardId: string, seconds: number): Promise<Card> => {
    const response = await httpClient.post<any>(`/cards/${cardId}/log-time`, { seconds });
    return mapCard(response.data.card || response.data);
  },

  setLoggedTime: async (cardId: string, loggedSeconds: number): Promise<Card> => {
    const response = await httpClient.patch<any>(`/cards/${cardId}/logged-time`, { loggedSeconds });
    return mapCard(response.data.card || response.data);
  },

  setEstimate: async (cardId: string, estimatedHours: number | null): Promise<Card> => {
    const response = await httpClient.patch<any>(`/cards/${cardId}/estimate`, { estimatedHours });
    return mapCard(response.data.card || response.data);
  },

  createCardFromMessage: async (payload: {
    listId: string;
    messageId?: string;
    title: string;
    description?: string;
  }): Promise<Card> => {
    const response = await httpClient.post<any>(`/cards/from-message`, payload);
    return mapCard(response.data.card || response.data);
  },

  aiBreakdown: async (cardId: string): Promise<{ checklist: any; provider?: string; fallbackErrors?: Record<string, string> }> => {
    const response = await httpClient.post<{ checklist: any; provider?: string; fallbackErrors?: Record<string, string> }>(`/cards/${cardId}/ai-breakdown`);
    return response.data;
  },
};
