import type { Request, Response } from "express";

import {
  analyticsService,
  analyticsQuerySchema,
  topicAnalyticsQuerySchema,
  weeklyAnalyticsQuerySchema,
} from "./analytics.service";

export const analyticsController = {
  getBoardAnalytics: async (req: Request, res: Response) => {
    const userId = (req as any).user?.id as string | undefined;
    const boardId = String(req.params.id);
    const query = analyticsQuerySchema.parse(req.query);

    const data = await analyticsService.getBoardAnalytics(userId!, boardId, query);
    res.json({ analytics: data });
  },

  getBoardWeeklyAnalytics: async (req: Request, res: Response) => {
    const userId = (req as any).user?.id as string | undefined;
    const boardId = String(req.params.id);
    const query = weeklyAnalyticsQuerySchema.parse(req.query);

    const data = await analyticsService.getBoardWeeklyAnalytics(userId!, boardId, query);
    res.json({ analytics: data });
  },

  getBoardTopicAnalytics: async (req: Request, res: Response) => {
    const userId = (req as any).user?.id as string | undefined;
    const boardId = String(req.params.id);
    const query = topicAnalyticsQuerySchema.parse(req.query);

    const data = await analyticsService.getBoardTopicAnalytics(userId!, boardId, query);
    res.json({ analytics: data });
  },
};
