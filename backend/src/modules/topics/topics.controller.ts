import { Request, Response } from "express";

import { createTopicInputSchema, topicsService, updateTopicInputSchema } from "./topics.service";

export class TopicsController {
  list = async (req: Request, res: Response) => {
    const userId = req.user!.id;
    const boardId = String(req.query.boardId ?? "");
    const result = await topicsService.list(userId, boardId);
    res.status(200).json(result);
  };

  create = async (req: Request, res: Response) => {
    const userId = req.user!.id;
    const input = createTopicInputSchema.parse(req.body);
    const result = await topicsService.create(userId, input);
    res.status(201).json(result);
  };

  update = async (req: Request, res: Response) => {
    const userId = req.user!.id;
    const topicId = String(req.params.id);
    const input = updateTopicInputSchema.parse(req.body);
    const result = await topicsService.update(userId, topicId, input);
    res.status(200).json(result);
  };

  delete = async (req: Request, res: Response) => {
    const userId = req.user!.id;
    const topicId = String(req.params.id);
    const result = await topicsService.delete(userId, topicId);
    res.status(200).json(result);
  };
}

export const topicsController = new TopicsController();
