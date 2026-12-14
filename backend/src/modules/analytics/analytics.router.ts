import { Router } from "express";

import { authJwt } from "../../common/middlewares/authJwt";
import { analyticsRateLimit } from "../../common/middlewares/rateLimit";
import { analyticsController } from "./analytics.controller";

export const analyticsRoutes = Router();

analyticsRoutes.get("/boards/:id/analytics", authJwt, analyticsRateLimit, analyticsController.getBoardAnalytics);
analyticsRoutes.get("/boards/:id/analytics/weekly", authJwt, analyticsRateLimit, analyticsController.getBoardWeeklyAnalytics);
analyticsRoutes.get("/boards/:id/analytics/topics", authJwt, analyticsRateLimit, analyticsController.getBoardTopicAnalytics);
