import crypto from "crypto";
import { cacheDel, cacheGetJson, cacheKey, cacheSetJson } from "../redis/redisCache";
import type { AgentSession } from "./agent.types";

const SESSION_TTL_SEC = 3600; // 1 hour
const MAX_MEMORY_SESSIONS = 200;

export class AgentSessionStore<TScratchpad = Record<string, unknown>> {
  private memory = new Map<string, AgentSession<TScratchpad>>();

  private key(sessionId: string) {
    return cacheKey("agent", "session", sessionId);
  }

  private putMemory(session: AgentSession<TScratchpad>) {
    if (this.memory.size >= MAX_MEMORY_SESSIONS) {
      const oldestKey = this.memory.keys().next().value;
      if (oldestKey) this.memory.delete(oldestKey);
    }
    this.memory.set(session.sessionId, session);
  }

  async get(sessionId: string, boardId: string, actorId: string): Promise<AgentSession<TScratchpad> | null> {
    const cached = await cacheGetJson<AgentSession<TScratchpad>>(this.key(sessionId));
    const found = cached ?? this.memory.get(sessionId) ?? null;
    if (!found) return null;
    if (found.boardId !== boardId || found.actorId !== actorId) return null;
    return found;
  }

  async create(boardId: string, actorId: string, initialScratchpad: TScratchpad): Promise<AgentSession<TScratchpad>> {
    const session: AgentSession<TScratchpad> = {
      sessionId: crypto.randomUUID(),
      boardId,
      actorId,
      history: [],
      scratchpad: initialScratchpad,
      updatedAt: new Date().toISOString(),
    };
    await this.save(session);
    return session;
  }

  async save(session: AgentSession<TScratchpad>): Promise<void> {
    session.updatedAt = new Date().toISOString();
    this.putMemory(session);
    await cacheSetJson(this.key(session.sessionId), session, SESSION_TTL_SEC);
  }

  async delete(sessionId: string): Promise<void> {
    this.memory.delete(sessionId);
    await cacheDel(this.key(sessionId));
  }
}
