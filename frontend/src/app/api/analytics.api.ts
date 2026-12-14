import { httpClient } from "./http";
import type { BoardAnalyticsResponse } from "../types/api";

type AnalyticsEnvelope = { analytics: BoardAnalyticsResponse };

export interface BoardTopicStatItem {
  topic: { id: string; name: string; color: string | null } | null;
  cardCount: number;
  doneCount: number;
  loggedSeconds: number;
  loggedHours: number;
  estimatedHours: number;
  percentage: number;
}

export interface BoardTopicAnalyticsResponse {
  range: "7d" | "30d" | "90d" | "all";
  totalLoggedSeconds: number;
  totalLoggedHours: number;
  totalCards: number;
  topTopic: BoardTopicStatItem | null;
  topics: BoardTopicStatItem[];
}

export interface BoardWeeklyDoneCard {
  id: string;
  title: string;
  doneAt: string;
  loggedSeconds: number;
  topicId: string | null;
  assigneeIds: string[];
}

export interface BoardWeeklyMember {
  id: string;
  displayName: string;
  email: string;
  avatarUrl: string | null;
}

export interface BoardWeeklyAnalyticsResponse {
  weekStart: string;
  weekEnd: string;
  members: BoardWeeklyMember[];
  topics: Array<{ id: string; name: string; color: string | null }>;
  doneCards: BoardWeeklyDoneCard[];
}

type TopicAnalyticsEnvelope = { analytics: BoardTopicAnalyticsResponse };
type WeeklyAnalyticsEnvelope = { analytics: BoardWeeklyAnalyticsResponse };

export const analyticsApi = {
  getBoardAnalytics: async (
    boardId: string,
    params?: { range?: "7d" | "30d" | "90d" | "1y"; from?: string; to?: string },
  ): Promise<BoardAnalyticsResponse> => {
    const res = await httpClient.get<AnalyticsEnvelope>(`/boards/${boardId}/analytics`, {
      params,
    });
    return res.data.analytics;
  },

  getBoardWeeklyAnalytics: async (
    boardId: string,
    params?: { weekStart?: string; tzOffsetMinutes?: number },
  ): Promise<BoardWeeklyAnalyticsResponse> => {
    const res = await httpClient.get<WeeklyAnalyticsEnvelope>(`/boards/${boardId}/analytics/weekly`, {
      params: {
        weekStart: params?.weekStart,
        tzOffsetMinutes: params?.tzOffsetMinutes ?? new Date().getTimezoneOffset(),
      },
    });
    return res.data.analytics;
  },

  getBoardTopicAnalytics: async (
    boardId: string,
    params?: { range?: "7d" | "30d" | "90d" | "all" },
  ): Promise<BoardTopicAnalyticsResponse> => {
    const res = await httpClient.get<TopicAnalyticsEnvelope>(`/boards/${boardId}/analytics/topics`, {
      params,
    });
    return res.data.analytics;
  },
};
