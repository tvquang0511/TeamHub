import { Request, Response } from "express";

import {
  createBoardInputSchema,
  updateBoardInputSchema,
  updateBoardVisibilityInputSchema,
  updateBoardBackgroundInputSchema,
  boardsService,
} from "./boards.service";
import {
  agentTurnInputSchema,
  boardAiAgentService,
  executeCardsInputSchema,
} from "./boardAiAgent.service";

export class BoardsController {
  create = async (req: Request, res: Response) => {
    const userId = req.user!.id;
    const input = createBoardInputSchema.parse(req.body);
    const result = await boardsService.create(userId, input);
    res.status(201).json(result);
  };

  list = async (req: Request, res: Response) => {
    const userId = req.user!.id;
    const workspaceId = String(req.query.workspaceId ?? "");
    const result = await boardsService.list(userId, workspaceId);
    res.status(200).json(result);
  };

  get = async (req: Request, res: Response) => {
    const userId = req.user!.id;
    const boardId = String(req.params.id);
    const result = await boardsService.get(userId, boardId);
    res.status(200).json(result);
  };

  getDetail = async (req: Request, res: Response) => {
    const userId = req.user!.id;
    const boardId = String(req.params.id);
    const result = await boardsService.getDetail(userId, boardId);
    res.status(200).json(result);
  };

  update = async (req: Request, res: Response) => {
    const userId = req.user!.id;
    const boardId = String(req.params.id);
    const input = updateBoardInputSchema.parse(req.body);
    const result = await boardsService.update(userId, boardId, input);
    res.status(200).json(result);
  };

  updateVisibility = async (req: Request, res: Response) => {
    const userId = req.user!.id;
    const boardId = String(req.params.id);
    const input = updateBoardVisibilityInputSchema.parse(req.body);
    const result = await boardsService.updateVisibility(userId, boardId, input);
    res.status(200).json(result);
  };

  updateBackground = async (req: Request, res: Response) => {
    const userId = req.user!.id;
    const boardId = String(req.params.id);
    const input = updateBoardBackgroundInputSchema.parse(req.body);
    const result = await boardsService.updateBackground(userId, boardId, input);
    res.status(200).json(result);
  };

  delete = async (req: Request, res: Response) => {
    const userId = req.user!.id;
    const boardId = String(req.params.id);
    const result = await boardsService.delete(userId, boardId);
    res.status(200).json(result);
  };

  leave = async (req: Request, res: Response) => {
    const userId = req.user!.id;
    const boardId = String(req.params.id);
    const result = await boardsService.leaveBoard(userId, boardId);
    res.status(200).json(result);
  };

  exportBoard = async (req: Request, res: Response) => {
    const userId = req.user!.id;
    const boardId = String(req.params.id);
    const data = await boardsService.exportBoard(userId, boardId);
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Content-Disposition", `attachment; filename="board-export-${boardId}.json"`);
    res.status(200).json(data);
  };

  importBoard = async (req: Request, res: Response) => {
    const userId = req.user!.id;
    const workspaceId = String(req.body.workspaceId);
    const importData = req.body.importData || req.body;
    const result = await boardsService.importBoard(userId, workspaceId, importData);
    res.status(201).json(result);
  };

  aiAgentTurn = async (req: Request, res: Response) => {
    const userId = req.user!.id;
    const boardId = String(req.params.id);
    const input = agentTurnInputSchema.parse(req.body);
    const result = await boardAiAgentService.runAgentTurn(userId, boardId, input);
    res.status(200).json(result);
  };

  aiExecuteCards = async (req: Request, res: Response) => {
    const userId = req.user!.id;
    const boardId = String(req.params.id);
    const input = executeCardsInputSchema.parse(req.body);
    const result = await boardAiAgentService.executeApprovedPlan(
      userId,
      boardId,
      input.plan,
      input.sessionId,
    );
    res.status(201).json(result);
  };
}

export const boardsController = new BoardsController();
