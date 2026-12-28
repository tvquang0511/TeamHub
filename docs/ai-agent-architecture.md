# Báo cáo Kỹ thuật: Phân hệ AI & Board Agent Architecture — TeamHub

> **Tài liệu lưu trữ nội bộ & bảo vệ kiến trúc**  
> **Cập nhật lần cuối:** 2026-12-28  
> **Phạm vi:** Multi-Provider LLM Infrastructure, Core Agent Runtime & Harness, Board Operations Agent (8 Tools), Human-in-the-Loop UI, và Atomic Batch Execution.

---

## 1. Tổng quan Phân hệ AI của TeamHub

Phân hệ AI của TeamHub gồm **2 năng lực chính**, dùng chung một tầng hạ tầng gọi mô hình ngôn ngữ lớn (`AiService`) có cơ chế định tuyến ưu tiên và dự phòng tự động:

1. **AI Breakdown (Card-level):** Phân rã nhanh 1 thẻ công việc (tiêu đề + mô tả) thành 3–5 bước hành động (checklist items) ngay trong chi tiết thẻ.
2. **Interactive AI Board Agent (Board-level — Human-in-the-Loop):** Một **Agent Runtime & Harness hoàn chỉnh** với 4 thành phần tường minh (**Goal, Tools, Loop, Termination**), cho phép:
   - Phân tích tài liệu lộ trình dài (Markdown có cấu trúc) hoặc ý tưởng tự do thành hàng loạt thẻ (Cards) kèm Topic, Labels, Description, Checklists, Deliverables và Comment mẫu.
   - Đối thoại nhiều vòng để chỉnh sửa bản nháp bằng ngôn ngữ tự nhiên hoặc sửa trực tiếp bằng tay trước khi con người bấm **Chốt**.
   - Tra cứu trực tiếp dữ liệu trên Board (hỏi thẻ quá hạn, tóm tắt tiến độ, kiểm tra trùng lặp thẻ).

---

## 2. Hạ tầng Multi-Provider LLM & Định tuyến (`AiService`)

### 2.1. Danh sách Provider & Thứ tự Ưu tiên
Khi `AI_PROVIDER=auto` (mặc định), `AiService` tự động thử tuần tự các provider đã có API Key theo thứ tự:

```text
1. FIT-AI (Qwen-27B — OpenAI-compatible, HCMUS)  [ƯU TIÊN SỐ 1]
2. DeepSeek (deepseek-chat)
3. Google Gemini (gemini-2.5-flash / 2.0-flash / 1.5-flash)
4. Groq (llama-3.3-70b-versatile / llama-3.1-8b-instant)
5. Together AI (Llama-3.3-70B-Instruct-Turbo)
6. OpenAI (gpt-4o-mini / gpt-4o)
7. OpenRouter (google/gemini-2.0-flash-001 / gpt-4o-mini)
```

### 2.2. Biến môi trường cấu hình (`backend/.env` / Render)
| Biến môi trường | Mặc định | Mô tả |
| :--- | :--- | :--- |
| `AI_PROVIDER` | `auto` | `auto` hoặc chỉ định cứng 1 provider (`fitai`, `gemini`, `groq`, `deepseek`, `openai`, `openrouter`, `together`). |
| `AI_MODEL` | *(trống)* | Ghi đè model mặc định của provider nếu cần. |
| `FITAI_API_KEY` | *(secret)* | API Key FIT-AI (chỉ đặt trong `.env` / Render Environment, **không commit lên Git**). |
| `FITAI_BASE_URL` | `https://api-fit.hcmus.edu.vn/v1` | Base URL chuẩn OpenAI-compatible của FIT-AI. |
| `FITAI_MODEL` | `Qwen-27B` | Model mặc định của FIT-AI. |
| `GEMINI_API_KEY`, `GROQ_API_KEY`, ... | *(tùy chọn)* | Các key dự phòng khi FIT-AI chạm hạn mức ngày (`422 Budget has been exceeded`) hoặc quá tải (`429`). |

### 2.3. Các cơ chế tương thích & chống lỗi ở tầng LLM
- **Bóc tách suy luận `<think>...</think>` (`splitThinkAndContent`):** Các model suy luận dòng Qwen thường trả thẻ `<think>...</think>` hoặc trường `reasoning_content`. Hệ thống tự động tách phần suy luận này ra để hiển thị vào `step.thought` trên Trace UI, giữ sạch phần nội dung/JSON chính.
- **Dual-Protocol Tool Calling (`runToolCallingStep`):**
  - Với các endpoint tương thích OpenAI (`fitai`, `deepseek`, `groq`, `together`, `openai`, `openrouter`): sử dụng **Native Function Calling (`tools` + `tool_choice: "auto"`)**.
  - Với `gemini`: tự động chuyển sang **Structured JSON-ReAct Protocol** (`{ thought, toolCalls, content }`) dùng chung một định nghĩa `ToolRegistry`.
- **Tương thích `response_format`:** Trong `generateStructuredJson`, nếu một gateway OpenAI-compatible từ chối `response_format: { type: "json_object" }` (HTTP `400`), hệ thống tự động gọi lại 1 lần không có `response_format` rồi bóc JSON bằng `extractJsonObject` + validate bằng Zod.

---

## 3. Kiến trúc Agent Runtime & Harness (4 Thành phần Cốt lõi)

Tầng Agent Harness được xây dựng độc lập trong `backend/src/infrastructure/agent/` để có thể tái sử dụng cho mọi Agent khác trong TeamHub về sau.

```mermaid
flowchart TD
  U["Người dùng (Prompt / Tài liệu .md / Câu hỏi Board)"] --> H["Agent Harness (Session + Budgets + RBAC Policy)"]
  H --> G["1. GOAL (Objective + Permissions + Success Criteria)"]
  G --> L["3. AGENT LOOP (ReAct + Self-Correction, maxSteps=6)"]

  subgraph Loop ["Vòng lặp Suy luận & Gọi Tool"]
    L --> LLM["AiService.runToolCallingStep (FIT-AI Qwen-27B -> Fallback)"]
    LLM -- "Tool Call(s)" --> TR["2. TOOL REGISTRY (Zod Arg Guard + RBAC)"]
    TR -- "read" --> DB[("PostgreSQL (Board Data)")]
    TR -- "draft" --> WM["Working Memory (Scratchpad: rawDocument, draftPlan)"]
    DB -- "Observation" --> LLM
    WM -- "Observation / Validation Error (Self-Heal)" --> LLM
  end

  LLM -- "interrupt tool" --> T["4. TERMINATION (AgentStopReason)"]
  T --> T1["AWAITING_HUMAN_APPROVAL"]
  T --> T2["ANSWERED / NEED_CLARIFICATION"]
  T --> T3["MAX_STEPS_REACHED / TIMEOUT / PROVIDER_BUDGET_EXCEEDED"]

  T1 --> GATE{"Human Approval Gate (UI)"}
  GATE -- "Sửa tay hoặc Chat góp ý tiếp" --> H
  GATE -- "Con người bấm CHỐT" --> COMMIT["Atomic Batch Commit ($transaction + createMany)"]
```

### 3.1. Bốn thành phần cốt lõi
1. **Goal (`AgentGoal`):** Định nghĩa tường minh `objective`, `boardId`, `actorId`, bộ quyền `permissions` từ Workspace Two-Tier RBAC, và danh sách `successCriteria`.
2. **Tools (`AgentTool<TInput, TScratchpad>`):** Mỗi tool có `name`, `description`, mức phân quyền `access` (`"read" | "draft" | "interrupt"`), `parametersSchema` (Zod) và `jsonSchema` (cho LLM). **Tuyệt đối không đăng ký Write Tool ghi DB vào trong vòng lặp tự trị.**
3. **Loop (`runAgentLoop`):**
   - Chạy tuần tự từng bước `step = 1..maxSteps` (mặc định `maxSteps = 6`, `timeoutMs = 35_000ms`) để tránh vượt giới hạn 4 concurrent requests của FIT-AI.
   - **Self-Correction (Tự sửa lỗi trong vòng lặp):**
     - Nếu LLM gọi sai tên tool → trả `Observation: TOOL_NOT_FOUND (...)` kèm danh sách tool đúng.
     - Nếu LLM truyền sai cú pháp JSON hoặc sai kiểu Zod → trả `Observation: TOOL_ARG_VALIDATION_ERROR (...)` để Agent tự gọi lại đúng ở step kế tiếp, **không crash HTTP 500**.
     - Nếu LLM gọi `request_human_approval` khi bản nháp còn lỗi → tool tự chặn dừng và trả `Observation: PLAN_INVALID_CANNOT_APPROVE (...)` ép Agent dùng `modify_draft_cards` tự sửa xong mới được trình duyệt.
4. **Termination (`AgentStopReason`):** Mọi lượt chạy luôn kết thúc bằng đúng 1 trạng thái rõ ràng:
   - `AWAITING_HUMAN_APPROVAL`: Bản nháp hợp lệ 100%, bàn giao sang Human Approval Gate.
   - `ANSWERED`: Trả lời xong câu hỏi tra cứu Board (không tạo thẻ).
   - `NEED_CLARIFICATION`: Yêu cầu mơ hồ, Agent hỏi lại con người.
   - `MAX_STEPS_REACHED` / `TIMEOUT` / `PROVIDER_BUDGET_EXCEEDED` / `FAILED`: Dừng an toàn, bảo toàn trạng thái phiên.

### 3.2. Các cơ chế bảo vệ của Agent Harness
- **Working Memory (`BoardAgentScratchpad`):**
  - Tài liệu Markdown dài (vd: 1.500 từ, ~95 mục checklist) được lưu vào `scratchpad.rawDocument` trên server thay vì nhồi nguyên văn vào `messages` ở mọi bước lặp.
  - Bản nháp `draftPlan` nằm trong `scratchpad.draftPlan`; khi con người yêu cầu sửa 1–2 thẻ, Agent gọi `modify_draft_cards` sửa đúng index cần sửa thay vì sinh lại 3.500 token JSON → **tiết kiệm ~85% token cho FIT-AI và giữ nguyên 100% các thẻ không liên quan**.
- **Session Persistence (`AgentSessionStore`):**
  - Lưu phiên theo `sessionId` vào **Redis (`cacheSetJson`, TTL 1 giờ)** kèm **In-Memory LRU Map fallback** (tối đa 200 phiên) để chạy ổn định ngay cả khi local dev tắt Redis.
  - Tự động **hydrate** các chỉnh sửa tay mà người dùng thực hiện trên cột phải UI vào `scratchpad.draftPlan` trước mỗi lượt chat mới → đồng bộ 2 chiều giữa thao tác tay và thao tác Agent.
- **Execution Trace (`AgentStepTrace[]`):**
  - Ghi lại đầy đủ từng bước `{ step, thought, toolName, argsSummary, observationSummary, status, durationMs, provider }` và hiển thị thành timeline đóng/mở trực tiếp trong bong bóng chat trên Frontend.

---

## 4. Danh mục 8 Tools của Board Operations Agent

| # | Tên Tool | Mức quyền | Chức năng & Cơ chế |
| :-: | :--- | :---: | :--- |
| 1 | `get_board_overview` | `read` | Đọc Lists (kèm số lượng thẻ mỗi cột), Topics (đang hoạt động & đã ẩn), Labels, Sprints và Members của Board. |
| 2 | `search_board_cards` | `read` | Truy vấn thẻ hiện có trên Board (lọc theo `query`, `listId`, `status`: `all`/`done`/`undone`/`overdue`, tối đa 25 thẻ) để trả lời Q&A hoặc kiểm tra trùng lặp. |
| 3 | `extract_markdown_roadmap` | `draft` | Bóc tách **nguyên văn 100%** tài liệu Markdown từ `scratchpad.rawDocument` (nhận diện `## CARD`, `**Topic:**`, `**Labels:**`, `### Description`, `### Definition of Done`, `### Checklist`, tách `### Attachments` thành Checklist thứ 2 `Deliverables / Tài liệu bàn giao`, trích `### Comment template` vào `initialComment`, và nhận diện `# OVERALL COMPLETION CRITERIA`). |
| 4 | `propose_draft_cards` | `draft` | Sinh bản nháp thẻ mới từ mô tả tự do của người dùng vào `scratchpad.draftPlan`. |
| 5 | `modify_draft_cards` | `draft` | Sửa phẫu thuật bản nháp theo `index` (1-based): xóa thẻ (`removeIndexes`), sửa từng trường (`patches`), thêm thẻ (`addCards`), đổi `defaultListId` / `sprintId`, tự tái đối chiếu màu Topic/Label. |
| 6 | `validate_draft_plan` | `draft` | Kiểm định Zod schema (`title <= 200`, `description <= 4800`, `item <= 200`, `<= 5 labels/card`, `<= 30 cards`), kiểm tra `listId` hợp lệ và **cảnh báo trùng tiêu đề với thẻ đã có trên Board**. |
| 7 | `request_human_approval` | `interrupt` | Chạy `validate_draft_plan` nội bộ; nếu pass thì dừng vòng lặp với `AWAITING_HUMAN_APPROVAL` để người dùng duyệt & chốt. |
| 8 | `reply_or_clarify` | `interrupt` | Kết thúc vòng lặp với `ANSWERED` (trả lời Q&A Board) hoặc `NEED_CLARIFICATION` (hỏi làm rõ yêu cầu). |

### Ví dụ luồng chạy thực tế
- **Kịch bản A — Dán tài liệu Markdown lộ trình dài:**
  `Step 1: extract_markdown_roadmap()` → `Step 2: validate_draft_plan()` → `Step 3: request_human_approval()` → Dừng (`AWAITING_HUMAN_APPROVAL`).
- **Kịch bản B — Chat chỉnh sửa bản nháp ("Bỏ thẻ 7, chuyển thẻ 1 sang cột In Progress"):**
  `Step 1: modify_draft_cards({ removeIndexes: [7], patches: [{ index: 1, listId: "..." }] })` → `Step 2: request_human_approval()` → Dừng (`AWAITING_HUMAN_APPROVAL`).
- **Kịch bản C — Hỏi thông tin Board ("Có thẻ nào đang quá hạn không?"):**
  `Step 1: search_board_cards({ status: "overdue" })` → `Step 2: reply_or_clarify({ mode: "answered", ... })` → Dừng (`ANSWERED`).

---

## 5. Thực thi Nguyên tử (Atomic Batch Commit) & Bảo mật RBAC

### 5.1. Tại sao dùng Batch `createMany` thay vì tạo tuần tự?
Với một lộ trình 6–7 thẻ (~95 mục checklist + 12 checklists + 6 comments + topics/labels), tạo tuần tự từng dòng cần **~130 round-trips mạng** sang Supabase (`ap-south-1`), mất ~8–10 giây và dễ văng lỗi Prisma `P2028 (Transaction already closed)`.

**Giải pháp đã cài đặt trong `executeApprovedPlan`:**
1. Sinh sẵn toàn bộ UUID bằng `crypto.randomUUID()` tại tầng ứng dụng Node.js.
2. Truy vấn `max(position)` của các cột đích trong **1 câu `groupBy`**.
3. Thực thi toàn bộ ghi dữ liệu trong **1 `prisma.$transaction(..., { timeout: 15000 })`** với tối đa **9 câu lệnh batch**:
   - `topics.updateMany` (tự bật lại `isArchived: false` nếu trùng tên Topic đang ẩn) + `topics.createMany` (Topic mới).
   - `labels.updateMany` (tự bật lại Label đang ẩn) + `labels.createMany` (Label mới).
   - `cards.createMany` → `card_labels.createMany` → `checklists.createMany` → `checklist_items.createMany` → `card_comments.createMany` → `activities.createMany` (`CARD_CREATED`).
4. Xóa `sessionId` khỏi `AgentSessionStore` và gọi `bumpBoardCacheVersion(boardId)`.
→ Tổng thời gian thực thi **< 400ms**, toàn vẹn dữ liệu tuyệt đối (lỗi 1 bước rollback sạch toàn bộ).

### 5.2. Ma trận phân quyền RBAC áp dụng cho phân hệ AI
| Quyền (`WorkspacePermissionsConfig`) | Áp dụng tại | Hành vi nếu không có quyền |
| :--- | :--- | :--- |
| `board.manageCards` | `agent-turn`, `execute-cards` | Trả `403 BOARD_FORBIDDEN`, ẩn nút AI Agent trên taskbar. |
| `board.useAiBreakdown` | `agent-turn`, `AI Breakdown` | Trả `403 BOARD_FORBIDDEN`. |
| `board.manageLabelsTopics` | `execute-cards` | Vẫn cho phép tạo thẻ bình thường và gắn Topic/Label sẵn có; tự động bỏ qua thao tác tạo mới hoặc bật lại Topic/Label ẩn. |

---

## 6. Bản đồ Mã nguồn & API Endpoints

### API Endpoints
- `POST /boards/:id/ai/agent-turn` — Chạy 1 lượt vòng lặp Agent (nhận `sessionId?`, `message`, `defaultListId?`, `sprintId?`, `currentPlan?`, `history?`; trả về `sessionId`, `stopReason`, `assistantMessage`, `diffSummary`, `checks`, `trace`, `plan`, `provider`).
- `POST /boards/:id/ai/execute-cards` — Cổng thực thi sau khi con người bấm Chốt (nhận `sessionId?`, `plan`; trả về số lượng thẻ/checklist/topic/label/comment đã tạo).
- `POST /cards/:id/ai-breakdown` — Phân rã 1 thẻ đơn lẻ thành checklist.

### Danh sách File chính
- **AI Infrastructure:**
  - `backend/src/config/env.ts` — Khai báo & validate env cho 7 AI providers (gồm `FITAI_*`).
  - `backend/src/infrastructure/ai/ai.service.ts` — `generateSubtasks`, `generateStructuredJson`, `runToolCallingStep`.
  - `backend/src/infrastructure/ai/providers/fitai.provider.ts` — Provider FIT-AI (`Qwen-27B`).
- **Agent Harness (dùng chung):**
  - `backend/src/infrastructure/agent/agent.types.ts`
  - `backend/src/infrastructure/agent/agent.session.ts`
  - `backend/src/infrastructure/agent/agent.harness.ts`
- **Board Operations Agent (Domain):**
  - `backend/src/modules/boards/boardAiAgent.parser.ts` (+ `boardAiAgent.parser.test.ts`)
  - `backend/src/modules/boards/agent/boardAgent.tools.ts` (+ `boardAgent.tools.test.ts`)
  - `backend/src/modules/boards/boardAiAgent.service.ts`
  - `backend/src/modules/boards/boards.controller.ts` & `boards.router.ts`
- **Frontend UI:**
  - `frontend/src/app/api/boards.api.ts`
  - `frontend/src/app/features/board/components/BoardAiAgentDialog.tsx`
  - `frontend/src/app/features/board/components/BoardHeader.tsx` & `BoardPage.tsx`

---

## 7. Kiểm thử & Hướng mở rộng

### 7.1. Kiểm thử tự động (Unit Tests)
Chạy lệnh tại thư mục `backend/`:
```powershell
npx vitest run src/modules/boards/boardAiAgent.parser.test.ts src/modules/boards/agent/boardAgent.tools.test.ts
```
Bao phủ **7 test cases cốt lõi**:
1. Nhận diện đúng tài liệu Markdown cấu trúc vs mô tả tự do.
2. Bóc tách nguyên văn Cards, Checklists, Deliverables, Comment template và Overall Criteria.
3. Đối chiếu Topic/Label đang có, đang ẩn (`unarchive`) và mới (`new`) không tạo trùng.
4. Vòng lặp ReAct đa bước (`extract → modify → request_human_approval`).
5. **Self-Correction:** Agent tự sửa khi gọi `request_human_approval` lúc bản nháp chưa hợp lệ.
6. Luồng Q&A chỉ đọc (`search_board_cards → reply_or_clarify` với `stopReason = "ANSWERED"`).
7. Dừng an toàn khi chạm trần bước (`MAX_STEPS_REACHED`).

### 7.2. Hướng mở rộng tương lai (không cần sửa Agent Harness)
Nhờ kiến trúc tách biệt `infrastructure/agent/` và `modules/*/agent/`, có thể mở rộng dễ dàng bằng cách đăng ký thêm Tool mới:
- **Sprint Triage Tool:** Đọc tiến độ Sprint hiện tại, đề xuất thẻ nào nên đẩy sang Sprint sau hoặc cắt giảm scope.
- **Workload Balancer Tool:** Đọc `BoardAnalytics` theo tuần để gợi ý phân công `assigneeIds` cân bằng giờ làm giữa các thành viên.
- **Persistent Audit Table (tùy chọn):** Lưu `AgentStepTrace` xuống một bảng `agent_runs` trong PostgreSQL nếu sau này cần thống kê lượng token/chi phí AI theo từng Workspace.
