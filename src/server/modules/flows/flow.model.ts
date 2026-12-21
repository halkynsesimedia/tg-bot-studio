import { ConflictException, Injectable } from '@nestjs/common';
import type { Flow, FlowState, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import type { FlowGraph } from './flow.entity';

/**
 * Model managing flow definitions and per-user flow sessions via Prisma.
 */
@Injectable()
export class FlowModel {
  /**
   * @param {PrismaService} prisma - Prisma ORM access service.
   */
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Parses a stored graph JSON with graceful fallback to an empty graph.
   * @param {string | null} raw - Stored `graph_json`.
   * @returns {FlowGraph} Parsed graph.
   */
  parseGraph(raw: string | null): FlowGraph {
    if (!raw) return { start: '', nodes: [] };
    try {
      const parsed = JSON.parse(raw) as FlowGraph;
      if (!parsed || !Array.isArray(parsed.nodes)) return { start: '', nodes: [] };
      return { start: String(parsed.start ?? ''), nodes: parsed.nodes };
    } catch {
      return { start: '', nodes: [] };
    }
  }

  /**
   * Lists flow definitions of a bot.
   * @param {number} botId - Owning bot id.
   * @returns {Promise<Flow[]>} Flow rows, newest first.
   */
  async list(botId: string): Promise<Flow[]> {
    return this.prisma.flow.findMany({ where: { botId }, orderBy: { id: 'desc' } });
  }

  /**
   * Finds one flow scoped to its bot.
   */
  async findById(botId: string, id: string): Promise<Flow | null> {
    return this.prisma.flow.findFirst({ where: { id, botId } });
  }

  /**
   * Finds an active flow triggered by a private-chat command or keyword.
   * @param {number} botId - Owning bot id.
   * @param {'command' | 'keyword' | 'start'} triggerType - Trigger kind.
   * @param {string} triggerValue - Normalized trigger text.
   * @returns {Promise<Flow | null>} Matching active flow.
   */
  async findByTrigger(
    botId: string,
    triggerType: 'command' | 'keyword' | 'start',
    triggerValue: string,
  ): Promise<Flow | null> {
    return this.prisma.flow.findFirst({
      where: { botId, isActive: 1, triggerType, triggerValue },
      orderBy: { id: 'asc' },
    });
  }

  /**
   * Creates a flow.
   */
  private async checkTrigger(
    tx: Prisma.TransactionClient,
    botId: string,
    name: string,
    type: string,
    value: string,
    except?: string,
  ) {
    const trigger = type === 'start' ? '/start' : value.trim().toLowerCase();
    const existing = await tx.flow.findMany({
      where: { botId, isActive: 1, ...(except ? { id: { not: except } } : {}) },
      select: { name: true, triggerType: true, triggerValue: true },
    });
    const conflict = existing.find(
      (f) =>
        (f.triggerType === type ||
          [type, f.triggerType].every((t) => t === 'start' || t === 'command')) &&
        (f.triggerType === 'start' ? '/start' : f.triggerValue.trim().toLowerCase()) === trigger,
    );
    if (conflict)
      throw new ConflictException({
        code: 'FLOW_TRIGGER_CONFLICT',
        message: JSON.stringify([name, conflict.name, trigger]),
      });
  }
  async create(data: {
    botId: string;
    name: string;
    triggerType: string;
    triggerValue: string;
    graphJson: string;
  }): Promise<Flow> {
    const now = new Date().toISOString();
    return this.prisma.$transaction(async (tx) => {
      await this.checkTrigger(tx, data.botId, data.name, data.triggerType, data.triggerValue);
      return tx.flow.create({ data: { ...data, createdAt: now, updatedAt: now } });
    });
  }

  /**
   * Updates flow definition fields.
   */
  async update(botId: string, id: string, data: Partial<Flow>): Promise<Flow> {
    return this.prisma.$transaction(async (tx) => {
      const old = await tx.flow.findFirstOrThrow({ where: { botId, id } });
      if ((data.isActive ?? old.isActive) === 1)
        await this.checkTrigger(
          tx,
          botId,
          data.name ?? old.name,
          data.triggerType ?? old.triggerType,
          data.triggerValue ?? old.triggerValue,
          id,
        );
      return tx.flow.update({
        where: { id },
        data: { ...data, updatedAt: new Date().toISOString() },
      });
    });
  }

  /**
   * Deletes a flow and (by cascade) its sessions.
   */
  async remove(botId: string, id: string): Promise<void> {
    await this.prisma.flow.deleteMany({ where: { id, botId } });
  }

  /**
   * Reads the session of a user inside a flow.
   */
  async findState(flowId: string, telegramId: bigint): Promise<FlowState | null> {
    return this.prisma.flowState.findUnique({
      where: { flowId_telegramId: { flowId, telegramId } },
    });
  }

  /**
   * Upserts the session position of a user.
   */
  async saveState(data: {
    botId: string;
    flowId: string;
    telegramId: bigint;
    nodeId: string;
    waitInput: number;
    varsJson?: string | null;
    resumeAt?: string | null;
  }): Promise<FlowState> {
    return this.prisma.flowState.upsert({
      where: {
        flowId_telegramId: { flowId: data.flowId, telegramId: data.telegramId },
      },
      create: {
        botId: data.botId,
        flowId: data.flowId,
        telegramId: data.telegramId,
        nodeId: data.nodeId,
        waitInput: data.waitInput,
        varsJson: data.varsJson ?? null,
        resumeAt: data.resumeAt ?? null,
        updatedAt: new Date().toISOString(),
      },
      update: {
        nodeId: data.nodeId,
        waitInput: data.waitInput,
        varsJson: data.varsJson ?? null,
        resumeAt: data.resumeAt ?? null,
        updatedAt: new Date().toISOString(),
      },
    });
  }

  /**
   * Removes the session of a user inside a flow.
   */
  async clearState(flowId: string, telegramId: bigint): Promise<void> {
    await this.prisma.flowState.deleteMany({ where: { flowId, telegramId } });
  }

  /** Claim only the continuation observed by this sweep. A concurrent restart, later
   * input or new session must never recreate the previous state or repeat a message. */
  async claimDueState(state: FlowState) {
    if (!state.resumeAt) return false;
    const { botId, flowId, telegramId, nodeId, resumeAt, updatedAt } = state;
    const claimed = await this.prisma.flowState.updateMany({
      where: {
        botId,
        flowId,
        telegramId,
        nodeId,
        resumeAt,
        updatedAt,
        flow: { botId, isActive: 1 },
      },
      data: { resumeAt: null, waitInput: 0, updatedAt: new Date().toISOString() },
    });
    return claimed.count === 1;
  }

  /**
   * Lists sessions whose delay elapsed, across every active flow of a bot.
   * @param {number} botId - Owning bot id.
   * @param {string} nowIso - Current time (ISO).
   * @returns {Promise<Array<{state: FlowState; flow: Flow}>>} Due continuations.
   */
  async findDueStates(
    botId: string,
    nowIso: string,
  ): Promise<Array<{ state: FlowState; flow: Flow }>> {
    const states = await this.prisma.flowState.findMany({
      where: { botId, flow: { botId, isActive: 1 }, resumeAt: { not: null, lte: nowIso } },
      orderBy: [{ resumeAt: 'asc' }, { flowId: 'asc' }, { telegramId: 'asc' }],
      take: 200,
    });
    if (states.length === 0) return [];
    const flowIds = [...new Set(states.map((s) => s.flowId))];
    const flows = await this.prisma.flow.findMany({
      where: { botId, id: { in: flowIds }, isActive: 1 },
    });
    const byId = new Map(flows.map((f) => [f.id, f]));
    return states
      .map((state) => {
        const flow = byId.get(state.flowId);
        return flow ? { state, flow } : null;
      })
      .filter((pair): pair is { state: FlowState; flow: Flow } => pair !== null);
  }

  /**
   * Deletes every session of a flow (used on flow redefinition).
   */
  async clearFlowStates(flowId: string): Promise<void> {
    await this.prisma.flowState.deleteMany({ where: { flowId } });
  }
}
