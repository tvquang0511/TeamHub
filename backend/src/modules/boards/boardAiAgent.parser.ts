import crypto from "crypto";
import { z } from "zod";

export const AGENT_COLOR_PALETTE = [
  "#2563EB", // blue
  "#10B981", // emerald
  "#8B5CF6", // violet
  "#F59E0B", // amber
  "#EC4899", // pink
  "#06B6D4", // cyan
  "#EF4444", // red
  "#14B8A6", // teal
  "#F97316", // orange
  "#6366F1", // indigo
];

export const draftChecklistItemSchema = z.object({
  title: z.string().trim().min(1).max(200),
  isDone: z.boolean().default(false),
});

export const draftChecklistSchema = z.object({
  title: z.string().trim().min(1).max(200),
  items: z.array(draftChecklistItemSchema).max(50),
});

export const draftCardSchema = z.object({
  tempId: z.string().min(1),
  selected: z.boolean().default(true),
  title: z.string().trim().min(1).max(200),
  description: z.string().max(4800).default(""),
  listId: z.string().uuid(),
  dueAt: z.string().nullable().optional().default(null),
  topicName: z.string().trim().max(80).nullable().default(null),
  labelNames: z.array(z.string().trim().min(1).max(80)).max(5).default([]),
  checklists: z.array(draftChecklistSchema).max(5).default([]),
  initialComment: z.string().max(4000).nullable().default(null),
});

export const plannedSprintSchema = z.object({
  name: z.string().trim().min(1).max(80),
  startDate: z.string().min(8).max(40),
  durationWeeks: z.number().int().min(1).max(4).default(1),
});

export const plannedTagSchema = z.object({
  name: z.string().trim().min(1).max(80),
  color: z.string().trim().min(4).max(30),
  status: z.enum(["existing", "unarchive", "new"]),
});

export const bulkCardPlanSchema = z.object({
  defaultListId: z.string().uuid(),
  sprintId: z.string().uuid().nullable().default(null),
  plannedSprint: plannedSprintSchema.nullable().optional().default(null),
  topics: z.array(plannedTagSchema).default([]),
  labels: z.array(plannedTagSchema).default([]),
  cards: z.array(draftCardSchema).min(1).max(30),
});

export const agentCheckSchema = z.object({
  level: z.enum(["ok", "info", "warning"]),
  message: z.string(),
});

export type DraftCard = z.infer<typeof draftCardSchema>;
export type PlannedSprint = z.infer<typeof plannedSprintSchema>;
export type PlannedTag = z.infer<typeof plannedTagSchema>;
export type BulkCardPlan = z.infer<typeof bulkCardPlanSchema>;
export type AgentCheck = z.infer<typeof agentCheckSchema>;

export function normalizeDueAtIso(raw?: string | null): string | null {
  if (!raw || !raw.trim()) return null;
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const d = new Date(`${trimmed}T17:00:00+07:00`);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  const d = new Date(trimmed);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export interface BoardTagSummary {
  id: string;
  name: string;
  color: string | null;
  isArchived: boolean;
}

export interface RawDraftCardInput {
  tempId?: string;
  selected?: boolean;
  title: string;
  description?: string;
  listId?: string;
  dueAt?: string | null;
  topicName?: string | null;
  labelNames?: string[];
  checklists?: Array<{
    title: string;
    items: Array<string | { title: string; isDone?: boolean }>;
  }>;
  initialComment?: string | null;
}

const clampStr = (s: string, max: number) => (s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`);

export function isStructuredCardMarkdown(content: string): boolean {
  const cardHeadings = content.match(/^##\s+.+$/gm) ?? [];
  if (cardHeadings.length < 2) return false;
  const hasCardPattern = /^##\s*(?:card\s*\d+|thẻ\s*\d+)/im.test(content);
  const hasChecklistOrMeta =
    /^###\s*(?:checklist|description|mô tả|attachments|comment)/im.test(content) ||
    /^\*\*(?:topic|labels|chủ đề|nhãn)\s*:\*\*/im.test(content) ||
    /^-\s*\[[ xX]\]\s+/m.test(content);
  return hasCardPattern || hasChecklistOrMeta;
}

function parseBulletItems(sectionBody: string): Array<{ title: string; isDone: boolean }> {
  const items: Array<{ title: string; isDone: boolean }> = [];
  for (const rawLine of sectionBody.split(/\r?\n/)) {
    const line = rawLine.trim();
    const checkMatch = line.match(/^[-*]\s*\[([ xX])\]\s+(.+)$/);
    if (checkMatch) {
      items.push({
        isDone: checkMatch[1].toLowerCase() === "x",
        title: clampStr(checkMatch[2].trim(), 200),
      });
      continue;
    }
    const bulletMatch = line.match(/^[-*]\s+(.+)$/);
    if (bulletMatch) {
      items.push({
        isDone: false,
        title: clampStr(bulletMatch[1].trim(), 200),
      });
    }
  }
  return items.slice(0, 50);
}

function parseCardSection(title: string, body: string, defaultListId: string): RawDraftCardInput {
  let topicName: string | null = null;
  let labelNames: string[] = [];

  const topicMatch = body.match(/^\*\*(?:Topic|Chủ đề)\s*:\*\*\s*(.+)$/im) ?? body.match(/^(?:Topic|Chủ đề)\s*:\s*(.+)$/im);
  if (topicMatch) {
    topicName = clampStr(topicMatch[1].replace(/\*\*/g, "").trim(), 80) || null;
  }

  let dueAt: string | null = null;
  const dueMatch =
    body.match(/^\*\*(?:Due|Due Date|Hạn chót|Ngày hết hạn)\s*:\*\*\s*(.+)$/im) ??
    body.match(/^(?:Due|Due Date|Hạn chót|Ngày hết hạn)\s*:\s*(.+)$/im);
  if (dueMatch) {
    dueAt = normalizeDueAtIso(dueMatch[1].replace(/\*\*/g, "").trim());
  }

  const labelsMatch = body.match(/^\*\*(?:Labels?|Nhãn)\s*:\*\*\s*(.+)$/im) ?? body.match(/^(?:Labels?|Nhãn)\s*:\s*(.+)$/im);
  if (labelsMatch) {
    const seen = new Set<string>();
    labelNames = labelsMatch[1]
      .replace(/\*\*/g, "")
      .split(",")
      .map((s) => clampStr(s.trim(), 80))
      .filter((s) => {
        if (!s) return false;
        const k = s.toLowerCase();
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      })
      .slice(0, 5);
  }

  // Split by ### subsections
  const subRegex = /^###\s+(.+)$/gm;
  const matches = [...body.matchAll(subRegex)];

  const descParts: string[] = [];
  const checklists: Array<{ title: string; items: Array<{ title: string; isDone: boolean }> }> = [];
  let initialComment: string | null = null;

  if (matches.length === 0) {
    // No ### subheadings: strip Topic/Labels lines and keep remaining body as description (and extract checkboxes if any)
    const cleaned = body
      .replace(/^\*\*(?:Topic|Chủ đề|Labels?|Nhãn)\s*:\*\*.*$/gim, "")
      .replace(/^(?:Topic|Chủ đề|Labels?|Nhãn)\s*:.*$/gim, "")
      .replace(/^---+$/gm, "")
      .trim();
    const checkItems = parseBulletItems(cleaned);
    if (/^-\s*\[[ xX]\]\s+/m.test(cleaned) && checkItems.length > 0) {
      const nonCheckLines = cleaned
        .split(/\r?\n/)
        .filter((l) => !/^\s*[-*]\s*\[[ xX]\]\s+/.test(l))
        .join("\n")
        .trim();
      if (nonCheckLines) descParts.push(nonCheckLines);
      checklists.push({ title: "Checklist", items: checkItems });
    } else if (cleaned) {
      descParts.push(cleaned);
    }
  } else {
    for (let i = 0; i < matches.length; i++) {
      const heading = matches[i][1].trim();
      const startIdx = (matches[i].index ?? 0) + matches[i][0].length;
      const endIdx = i + 1 < matches.length ? (matches[i + 1].index ?? body.length) : body.length;
      const sectionText = body.slice(startIdx, endIdx).replace(/\n?---+\s*$/g, "").trim();
      if (!sectionText) continue;

      const lower = heading.toLowerCase();
      if (lower.includes("checklist")) {
        const items = parseBulletItems(sectionText);
        if (items.length > 0) {
          checklists.push({ title: clampStr(heading, 200), items });
        }
      } else if (lower.includes("attachment") || lower.includes("deliverable") || lower.includes("tài liệu")) {
        const items = parseBulletItems(sectionText);
        if (items.length > 0) {
          checklists.push({ title: "Deliverables / Tài liệu bàn giao", items });
        } else {
          descParts.push(`### ${heading}\n${sectionText}`);
        }
      } else if (lower.includes("comment")) {
        initialComment = clampStr(sectionText, 4000);
      } else if (lower.includes("description") || lower.includes("mô tả")) {
        descParts.push(sectionText);
      } else {
        descParts.push(`### ${heading}\n${sectionText}`);
      }
    }
  }

  return {
    tempId: crypto.randomUUID(),
    selected: true,
    title: clampStr(title.trim(), 200),
    description: clampStr(descParts.join("\n\n").trim(), 4800),
    listId: defaultListId,
    dueAt,
    topicName,
    labelNames,
    checklists: checklists.slice(0, 5),
    initialComment,
  };
}

export function parseMarkdownToRawCards(content: string, defaultListId: string): RawDraftCardInput[] {
  const normalized = content.replace(/\r\n/g, "\n").trim();
  const h1Matches = [...normalized.matchAll(/^#\s+(.+)$/gm)];
  const docTitle = h1Matches[0]?.[1]?.trim() ?? "";

  // Find all ## headings AND any trailing # OVERALL / CRITERIA / COMPLETION heading
  const sectionRegex = /^(#{1,2})\s+(.+)$/gm;
  const allHeadings = [...normalized.matchAll(sectionRegex)];

  const cardAnchors: Array<{ title: string; start: number; end: number; isOverall: boolean }> = [];

  for (let i = 0; i < allHeadings.length; i++) {
    const level = allHeadings[i][1].length;
    const headingText = allHeadings[i][2].trim();
    const start = (allHeadings[i].index ?? 0) + allHeadings[i][0].length;
    const end = i + 1 < allHeadings.length ? (allHeadings[i + 1].index ?? normalized.length) : normalized.length;

    if (level === 2) {
      cardAnchors.push({ title: headingText, start, end, isOverall: false });
    } else if (level === 1 && i > 0) {
      const body = normalized.slice(start, end);
      const hasCheckboxes = /^-\s*\[[ xX]\]\s+/m.test(body);
      if (hasCheckboxes || /overall|criteria|completion|tổng kết|tiêu chí/i.test(headingText)) {
        const overallTitle = docTitle ? `${headingText} – ${docTitle}` : headingText;
        cardAnchors.push({ title: overallTitle, start, end, isOverall: true });
      }
    }
  }

  const cards: RawDraftCardInput[] = [];
  for (const anchor of cardAnchors.slice(0, 30)) {
    const body = normalized.slice(anchor.start, anchor.end).trim();
    if (!body) continue;
    cards.push(parseCardSection(anchor.title, body, defaultListId));
  }

  return cards;
}

export function reconcilePlanWithBoard(params: {
  rawCards: RawDraftCardInput[];
  boardLists: Array<{ id: string; name: string }>;
  boardTopics: BoardTagSummary[];
  boardLabels: BoardTagSummary[];
  defaultListId: string;
  sprintId: string | null;
  plannedSprint?: PlannedSprint | null;
  existingTopicColors?: Map<string, string>;
  existingLabelColors?: Map<string, string>;
}): { plan: BulkCardPlan; checks: AgentCheck[] } {
  const {
    rawCards,
    boardLists,
    boardTopics,
    boardLabels,
    defaultListId,
    sprintId,
    plannedSprint = null,
    existingTopicColors,
    existingLabelColors,
  } = params;

  const validListIds = new Set(boardLists.map((l) => l.id));
  const topicByLower = new Map(boardTopics.map((t) => [t.name.trim().toLowerCase(), t]));
  const labelByLower = new Map(boardLabels.map((l) => [l.name.trim().toLowerCase(), l]));

  const plannedTopicsMap = new Map<string, PlannedTag>();
  const plannedLabelsMap = new Map<string, PlannedTag>();

  let topicColorIdx = 0;
  let labelColorIdx = 2;

  const ensureTopic = (rawName: string | null | undefined): string | null => {
    const name = rawName ? clampStr(rawName.trim(), 80) : "";
    if (!name) return null;
    const key = name.toLowerCase();
    const existing = topicByLower.get(key);
    if (existing) {
      if (!plannedTopicsMap.has(key)) {
        plannedTopicsMap.set(key, {
          name: existing.name,
          color: existing.color || AGENT_COLOR_PALETTE[topicColorIdx++ % AGENT_COLOR_PALETTE.length],
          status: existing.isArchived ? "unarchive" : "existing",
        });
      }
      return existing.name;
    }
    if (!plannedTopicsMap.has(key)) {
      plannedTopicsMap.set(key, {
        name,
        color: existingTopicColors?.get(key) || AGENT_COLOR_PALETTE[topicColorIdx++ % AGENT_COLOR_PALETTE.length],
        status: "new",
      });
    }
    return plannedTopicsMap.get(key)!.name;
  };

  const ensureLabel = (rawName: string): string | null => {
    const name = clampStr(rawName.trim(), 80);
    if (!name) return null;
    const key = name.toLowerCase();
    const existing = labelByLower.get(key);
    if (existing) {
      if (!plannedLabelsMap.has(key)) {
        plannedLabelsMap.set(key, {
          name: existing.name,
          color: existing.color || AGENT_COLOR_PALETTE[labelColorIdx++ % AGENT_COLOR_PALETTE.length],
          status: existing.isArchived ? "unarchive" : "existing",
        });
      }
      return existing.name;
    }
    if (!plannedLabelsMap.has(key)) {
      plannedLabelsMap.set(key, {
        name,
        color: existingLabelColors?.get(key) || AGENT_COLOR_PALETTE[labelColorIdx++ % AGENT_COLOR_PALETTE.length],
        status: "new",
      });
    }
    return plannedLabelsMap.get(key)!.name;
  };

  const cards: DraftCard[] = rawCards.slice(0, 30).map((c) => {
    const targetListId = c.listId && validListIds.has(c.listId) ? c.listId : defaultListId;
    const topicName = ensureTopic(c.topicName);
    const seenLabels = new Set<string>();
    const labelNames: string[] = [];
    for (const rawLbl of c.labelNames ?? []) {
      const resolved = ensureLabel(rawLbl);
      if (resolved && !seenLabels.has(resolved.toLowerCase()) && labelNames.length < 5) {
        seenLabels.add(resolved.toLowerCase());
        labelNames.push(resolved);
      }
    }

    const checklists = (c.checklists ?? [])
      .slice(0, 5)
      .map((cl) => ({
        title: clampStr(cl.title.trim() || "Checklist", 200),
        items: (cl.items ?? [])
          .slice(0, 50)
          .map((it) =>
            typeof it === "string"
              ? { title: clampStr(it.trim(), 200), isDone: false }
              : { title: clampStr(it.title.trim(), 200), isDone: Boolean(it.isDone) },
          )
          .filter((it) => it.title.length > 0),
      }))
      .filter((cl) => cl.items.length > 0);

    return {
      tempId: c.tempId || crypto.randomUUID(),
      selected: c.selected ?? true,
      title: clampStr(c.title.trim() || "Untitled Card", 200),
      description: clampStr((c.description ?? "").trim(), 4800),
      listId: targetListId,
      dueAt: normalizeDueAtIso(c.dueAt),
      topicName,
      labelNames,
      checklists,
      initialComment: c.initialComment ? clampStr(c.initialComment.trim(), 4000) : null,
    };
  });

  const topics = Array.from(plannedTopicsMap.values());
  const labels = Array.from(plannedLabelsMap.values());

  const totalChecklistItems = cards.reduce(
    (sum, card) => sum + card.checklists.reduce((s, cl) => s + cl.items.length, 0),
    0,
  );
  const cardsWithComment = cards.filter((c) => Boolean(c.initialComment)).length;
  const newTopicsCount = topics.filter((t) => t.status === "new").length;
  const unarchiveTopicsCount = topics.filter((t) => t.status === "unarchive").length;
  const newLabelsCount = labels.filter((l) => l.status === "new").length;
  const unarchiveLabelsCount = labels.filter((l) => l.status === "unarchive").length;
  const missingTopicCards = cards.filter((c) => !c.topicName).length;

  const scheduledCount = cards.filter((c) => Boolean(c.dueAt)).length;

  const checks: AgentCheck[] = [
    {
      level: "ok",
      message: `Đã chuẩn bị ${cards.length} thẻ với tổng cộng ${totalChecklistItems} mục checklist${scheduledCount > 0 ? ` (${scheduledCount} thẻ đã lên lịch hạn chót)` : ""}.`,
    },
  ];

  if (plannedSprint) {
    checks.push({
      level: "info",
      message: `Sẽ tạo Sprint mới "${plannedSprint.name}" (bắt đầu ${plannedSprint.startDate.slice(0, 10)}, ${plannedSprint.durationWeeks} tuần) và gán các thẻ vào Sprint này.`,
    });
  }

  if (newTopicsCount > 0 || unarchiveTopicsCount > 0) {
    checks.push({
      level: "info",
      message: `Chủ đề (Topics): ${newTopicsCount} tạo mới${unarchiveTopicsCount > 0 ? `, ${unarchiveTopicsCount} bật lại từ mục đã ẩn` : ""}.`,
    });
  }

  if (newLabelsCount > 0 || unarchiveLabelsCount > 0) {
    checks.push({
      level: "info",
      message: `Nhãn (Labels): ${newLabelsCount} tạo mới${unarchiveLabelsCount > 0 ? `, ${unarchiveLabelsCount} bật lại từ mục đã ẩn` : ""}.`,
    });
  }

  if (cardsWithComment > 0) {
    checks.push({
      level: "ok",
      message: `Tự động đính kèm bình luận mẫu (Comment template) cho ${cardsWithComment} thẻ.`,
    });
  }

  if (missingTopicCards > 0) {
    checks.push({
      level: "warning",
      message: `Có ${missingTopicCards} thẻ chưa có Chủ đề (Topic) — bạn có thể chọn thêm hoặc chat yêu cầu Agent gán.`,
    });
  }

  return {
    plan: {
      defaultListId,
      sprintId: plannedSprint ? null : sprintId,
      plannedSprint,
      topics,
      labels,
      cards,
    },
    checks,
  };
}
