import { Request, Response } from "express";

import {
  completeSprintInputSchema,
  createSprintInputSchema,
  sprintsService,
  updateSprintInputSchema,
} from "./sprints.service";

export class SprintsController {
  list = async (req: Request, res: Response) => {
    const userId = req.user!.id;
    const boardId = String(req.query.boardId ?? "");
    const result = await sprintsService.list(userId, boardId);
    res.status(200).json(result);
  };

  create = async (req: Request, res: Response) => {
    const userId = req.user!.id;
    const input = createSprintInputSchema.parse(req.body);
    const result = await sprintsService.create(userId, input);
    res.status(201).json(result);
  };

  update = async (req: Request, res: Response) => {
    const userId = req.user!.id;
    const sprintId = String(req.params.id);
    const input = updateSprintInputSchema.parse(req.body);
    const result = await sprintsService.update(userId, sprintId, input);
    res.status(200).json(result);
  };

  complete = async (req: Request, res: Response) => {
    const userId = req.user!.id;
    const sprintId = String(req.params.id);
    const input = completeSprintInputSchema.parse(req.body ?? {});
    const result = await sprintsService.complete(userId, sprintId, input);
    res.status(200).json(result);
  };

  delete = async (req: Request, res: Response) => {
    const userId = req.user!.id;
    const sprintId = String(req.params.id);
    const result = await sprintsService.delete(userId, sprintId);
    res.status(200).json(result);
  };
}

export const sprintsController = new SprintsController();
