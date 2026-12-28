import { describe, expect, it } from "vitest";
import {
  isStructuredCardMarkdown,
  parseMarkdownToRawCards,
  reconcilePlanWithBoard,
} from "./boardAiAgent.parser";

const SAMPLE_DOC = `# Applied AI & Business Solutions

**Mục tiêu tổng thể**

Phát triển năng lực Applied AI theo hướng ứng dụng và triển khai thực tế.

---

## CARD 01 – AI Literacy & LLM Engineering

**Topic:** AI Engineering  
**Labels:** Core, Learning, Implementation

### Description

**Objective:** Hiểu hệ sinh thái AI hiện đại.

**Tech stack:** TypeScript, NestJS, Gemini API.

### Checklist

- [ ] Hiểu các khái niệm nền tảng của LLM.
- [ ] Tích hợp LLM API vào NestJS.

### Definition of Done

Hoàn thành ứng dụng AI cơ bản.

### Attachments
- Source code LLM Application Platform.
- Architecture Diagram.

### Comment template

- Những khái niệm quan trọng đã hiểu:
- Những vấn đề gặp phải:

---

## CARD 02 – AI Automation & Enterprise Integration

**Topic:** AI Automation  
**Labels:** Core, Implementation, Business Value

### Description

**Objective:** Tích hợp AI vào quy trình doanh nghiệp.

### Checklist

- [ ] Làm quen với n8n.
- [x] Xây dựng workflow Trigger & Webhook.

### Attachments
- n8n Workflow Export.

---

# OVERALL COMPLETION CRITERIA

Chương trình được xem là hoàn thành khi:

- [ ] Có thể tự xây dựng ứng dụng LLM.
- [ ] Có ít nhất 2 sản phẩm AI hoàn chỉnh.
`;

describe("boardAiAgent.parser", () => {
  const listId = "11111111-1111-4111-8111-111111111111";

  it("detects structured roadmap markdown", () => {
    expect(isStructuredCardMarkdown(SAMPLE_DOC)).toBe(true);
    expect(isStructuredCardMarkdown("Hãy giúp tôi lập kế hoạch làm app bán hàng")).toBe(false);
  });

  it("extracts cards, checklists, deliverables, comment template, and overall criteria verbatim", () => {
    const raw = parseMarkdownToRawCards(SAMPLE_DOC, listId);
    expect(raw).toHaveLength(3);

    expect(raw[0].title).toBe("CARD 01 – AI Literacy & LLM Engineering");
    expect(raw[0].topicName).toBe("AI Engineering");
    expect(raw[0].labelNames).toEqual(["Core", "Learning", "Implementation"]);
    expect(raw[0].description).toContain("Objective:");
    expect(raw[0].description).toContain("Definition of Done");
    expect(raw[0].checklists).toHaveLength(2);
    expect(raw[0].checklists?.[0].items).toHaveLength(2);
    expect(raw[0].checklists?.[1].title).toContain("Deliverables");
    expect(raw[0].checklists?.[1].items).toHaveLength(2);
    expect(raw[0].initialComment).toContain("Những khái niệm quan trọng đã hiểu:");

    expect(raw[1].checklists?.[0].items[1]).toEqual({
      title: "Xây dựng workflow Trigger & Webhook.",
      isDone: true,
    });

    expect(raw[2].title).toContain("OVERALL COMPLETION CRITERIA");
    expect(raw[2].checklists?.[0].items).toHaveLength(2);
  });

  it("reconciles existing, archived, and new topics/labels without duplicates", () => {
    const raw = parseMarkdownToRawCards(SAMPLE_DOC, listId);
    const { plan, checks } = reconcilePlanWithBoard({
      rawCards: raw,
      boardLists: [{ id: listId, name: "To Do" }],
      boardTopics: [
        { id: "t1", name: "AI Engineering", color: "#2563EB", isArchived: true },
      ],
      boardLabels: [
        { id: "l1", name: "Core", color: "#EF4444", isArchived: false },
      ],
      defaultListId: listId,
      sprintId: null,
    });

    expect(plan.topics).toEqual([
      { name: "AI Engineering", color: "#2563EB", status: "unarchive" },
      expect.objectContaining({ name: "AI Automation", status: "new" }),
    ]);
    expect(plan.labels.find((l) => l.name === "Core")?.status).toBe("existing");
    expect(plan.labels.find((l) => l.name === "Business Value")?.status).toBe("new");
    expect(checks.some((c) => c.level === "ok")).toBe(true);
  });
});
