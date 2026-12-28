# TeamHub — Enterprise Realtime Kanban, Sprints, Custom RBAC, Weekly Analytics & AI Board Agent

<p align="center">
  <img src="docs/assets/teamhub-banner.svg" alt="TeamHub Enterprise Realtime Kanban Banner" width="100%" />
</p>

<p align="center">
  <a href="https://teamhub.tvquang.id.vn"><img src="https://img.shields.io/badge/Frontend-Vercel%20Live-brightgreen?style=for-the-badge&logo=vercel" alt="Frontend Live" /></a>
  <a href="https://supabase.com"><img src="https://img.shields.io/badge/Database-Supabase%20Postgres-emerald?style=for-the-badge&logo=supabase" alt="Database" /></a>
  <a href="https://aiven.io"><img src="https://img.shields.io/badge/Cache-Redis%20%2F%20Valkey-red?style=for-the-badge&logo=redis" alt="Redis" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/React_19-20232A?style=flat-square&logo=react&logoColor=61DAFB" alt="React 19" />
  <img src="https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Vite-646CFF?style=flat-square&logo=vite&logoColor=white" alt="Vite" />
  <img src="https://img.shields.io/badge/TailwindCSS-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white" alt="TailwindCSS" />
  <img src="https://img.shields.io/badge/Node.js-339933?style=flat-square&logo=nodedotjs&logoColor=white" alt="Node.js" />
  <img src="https://img.shields.io/badge/Express.js-000000?style=flat-square&logo=express&logoColor=white" alt="Express" />
  <img src="https://img.shields.io/badge/Prisma_ORM-2D3748?style=flat-square&logo=prisma&logoColor=white" alt="Prisma ORM" />
  <img src="https://img.shields.io/badge/Socket.io-010101?style=flat-square&logo=socketdotio&logoColor=white" alt="Socket.IO" />
  <img src="https://img.shields.io/badge/BullMQ-CC3534?style=flat-square&logo=bull&logoColor=white" alt="BullMQ" />
  <img src="https://img.shields.io/badge/Docker-2496ED?style=flat-square&logo=docker&logoColor=white" alt="Docker" />
</p>

> **TeamHub** là nền tảng quản lý dự án & công việc Kanban doanh nghiệp chuẩn Trello được xây dựng theo kiến trúc **Decoupled Services** hiện đại: Tích hợp **AI Board Agent (ReAct Harness + Human-in-the-Loop)**, **AI Sub-task Breakdown**, **Phân quyền RBAC 2 tầng tùy chỉnh theo từng Workspace**, **Quản lý Sprint & Rollover**, **Chủ đề (Topics) đổi màu nền thẻ thông minh**, **Thống kê hiệu suất theo tuần (Giờ thực & Task)**, **Realtime Socket.IO 2 chiều**, **Box Chat theo Board**, **Hàng đợi ngầm BullMQ + Standalone Worker**, và **Backup / Restore Board JSON**.

---

## Hỗ Trợ Kiểm Thử & Liên Hệ (For Recruiters / Reviewers)

> [!NOTE]
> **Lưu ý về Standalone Worker (BullMQ)**: Để tối ưu chi phí Cloud, tiến trình Worker (gửi email nhắc hẹn theo lịch, dọn rác S3, AI Daily Standup) mặc định chạy ở môi trường **Local/Self-hosted** (`cd worker && npm start`). Các luồng email tức thì (xác thực, quên mật khẩu) vẫn hoạt động 100% trên Cloud qua Resend API.
>
> **Để bật server Worker Cloud Staging kiểm thử toàn diện, xin vui lòng liên hệ tác giả**:
> - **Điện thoại / Zalo**: `0357131476` &nbsp;|&nbsp; **Email**: `tvquang.working@gmail.com`

---

## Hướng Dẫn Kiểm Thử Dự Án Theo 3 Chế Độ (3 Execution & Deployment Modes)

### Mode 0: Trải Nghiệm Trực Tiếp Trên Cloud (Instant Live Demo - Zero Setup)
> **Phù hợp nhất cho**: Kiểm thử ứng dụng nhanh ngay trên trình duyệt mà không cần cài đặt code.

**Ứng Dụng Trực Tiếp (Live Demo)**: **[https://qlink.tvquang.id.vn/teamhub-demo](https://qlink.tvquang.id.vn/teamhub-demo)**

#### 4 Tài Khoản Mẫu Nạp Sẵn Dữ Liệu (Mật khẩu chung: `123456`)
| Role | Email | Mật khẩu | Tính năng chính trải nghiệm |
| :--- | :--- | :--- | :--- |
| **Workspace Owner** | `owner@teamhub.local` | `123456` | Cấu hình **Phân quyền RBAC tùy chỉnh**, Quản lý Members, **Backup & Restore Board JSON**. |
| **Project Manager (Admin)** | `admin@teamhub.local` | `123456` | Quản lý **Sprint & Rollover**, **Chủ đề (Topics)**, Labels, Multi-assignee, **Thống kê tuần**. |
| **Tech Lead (Developer)** | `dev@teamhub.local` | `123456` | **AI Sub-task Breakdown**, Kéo thả Realtime, Thời gian thực (Actual Time), Done/Cancel, Up file S3. |
| **UI/UX Lead (Designer)** | `designer@teamhub.local` | `123456` | Dark/Light Mode, Custom Board Backgrounds, Timeline/Table Views, Board Chat & Comments. |

---

### Mode 1: Hybrid Development (Chạy Code Local + Cloud Managed Services)
> **Phù hợp nhất cho**: Kiểm thử và chỉnh sửa Code tại máy cục bộ nhưng dùng dữ liệu Cloud thật (Supabase PostgreSQL + Redis + Supabase S3).

1. **Clone Repository**:
   ```bash
   git clone https://github.com/tvquang0511/TeamHub.git
   cd TeamHub
   ```
2. **Kích hoạt nhóm `[MODE 2] CLOUD PRODUCTION`** trong `backend/.env`, `worker/.env` và `frontend/.env`.
3. **Chạy các Server Development**:
   - **Terminal 1 (Backend)**: `cd backend && npm install && npm run dev`
   - **Terminal 2 (Worker)**: `cd worker && npm install && npm run dev`
   - **Terminal 3 (Frontend)**: `cd frontend && npm install && npm run dev`

---

### Mode 2: Local Containerized Infrastructure (Offline 100% với Docker)
> **Phù hợp nhất cho**: Phát triển hoàn toàn Offline trên máy cá nhân với PostgreSQL, Redis, MinIO S3 chạy bằng Docker.

1. **Khởi chạy Hạ tầng Docker**:
   ```bash
   docker-compose -f infra/docker-compose.dev.yml up -d
   ```
   *(PostgreSQL `:5432`, Redis `:6379`, MinIO S3 Console `:9001`)*
2. **Chuyển sang nhóm `[MODE 1] LOCAL DEVELOPMENT`** trong `backend/.env` và `worker/.env`.
3. **Khởi tạo Database & Seed Data**:
   ```bash
   cd backend
   npm install
   npx prisma db push
   npm run seed:demo
   ```
4. **Khởi chạy các Tiến trình**:
   - **Terminal 1 (Backend API)**: `cd backend && npm run dev`
   - **Terminal 2 (Worker)**: `cd worker && npm run dev`
   - **Terminal 3 (Frontend Web)**: `cd frontend && npm run dev`

---

## Sơ Đồ Kiến Trúc Hệ Thống (Enterprise Architecture)

```mermaid
flowchart TD
    subgraph ClientLayer ["Frontend Layer (Vercel)"]
        FE["React 19 + Vite App (TailwindCSS, Recharts, React DnD, Lucide)"]
    end

    subgraph APILayer ["API & Realtime Layer (Render)"]
        API["Node.js + Express REST API (TypeScript, Prisma ORM, Zod, Custom RBAC Engine)"]
        SOCKET["Socket.IO Server (Realtime Kanban Sync & Board Chat)"]
        AI["Smart AI Engine (Multi-Provider Fallback: DeepSeek -> Gemini -> Groq -> OpenAI -> ...)"]
    end

    subgraph DataLayer ["Data & Cache Layer (Cloud Managed)"]
        DB[("Supabase PostgreSQL Managed DB")]
        REDIS[("Redis / Valkey (Board & RBAC Cache + BullMQ State)")]
    end

    subgraph WorkerLayer ["Async Worker Layer (Local / Self-hosted)"]
        WORKER["Standalone BullMQ Worker (Email Reminders, Blob Sweeper, Rollups)"]
    end

    subgraph StorageLayer ["Object Storage Layer"]
        S3[("Supabase Storage S3 / MinIO Presigned URL Uploads")]
    end

    subgraph EmailLayer ["Email Delivery Service"]
        RESEND["Resend Email API"]
    end

    FE <-->|"REST API / HTTP"| API
    FE <-->|"WebSocket 2-Way"| SOCKET
    API <-->|"AI Service API"| AI
    API <-->|"Prisma Client"| DB
    API <-->|"ioredis / Cache"| REDIS
    API -->|"SigV4 Presigned Put"| S3
    FE -->|"Direct Upload PUT"| S3
    API -->|"Instant Emails (Resend HTTP API)"| RESEND

    REDIS <-->|"Pull Jobs / Push Queue"| WORKER
    WORKER <-->|"Direct SQL Pool"| DB
    WORKER -->|"Delete Orphan Blobs"| S3
    WORKER -->|"Send Email Reminders"| RESEND
```

---

## Tính Năng Nổi Bật & Minh Họa (Features & Showcase)

### 1. Bắt Đầu & Không Gian Làm Việc (Workspaces)

#### 1.1. Trang Giới Thiệu & Xác Thực Bảo Mật
- Giao diện giới thiệu rõ ràng, hỗ trợ đăng ký/đăng nhập với JWT Access + Refresh Token Rotation, xác thực Email, Quên mật khẩu và Rate Limiting theo Redis.

![Landing Page](docs/assets/screenshots/landing-page.png)

![Xác thực & Đăng nhập](docs/assets/screenshots/auth.png)

#### 1.2. Quản Lý Không Gian Làm Việc (Workspaces)
- Quản lý nhiều Workspace độc lập, tùy biến ảnh nền Workspace, tạo mới hoặc nhập Board từ file sao lưu JSON.

![Danh sách Workspaces](docs/assets/screenshots/workspaces.png)

![Chi tiết Workspace](docs/assets/screenshots/in-workspace.png)

#### 1.3. Quản Lý Thành Viên & Lời Mời
- Mời thành viên qua Email/Link có thời hạn và quản lý vai trò thành viên (`Owner / Admin / Member`) trong Workspace.

![Quản lý thành viên Workspace](docs/assets/screenshots/member.png)

#### 1.4. Phân Quyền RBAC 2 Tầng Tùy Chỉnh Riêng Cho Từng Workspace
- Thay vì hardcode quyền cố định, ngay trên mỗi Workspace có tab **Phân quyền** (kế bên *Boards* và *Thành viên*) với **23 quyền chi tiết** chia 2 tầng:
  - **Tầng Workspace (7 quyền)**: Tạo/nhập Board, Xóa Board bất kỳ, Mời thành viên, Quản lý thành viên, Cài đặt Workspace, Xem Board Private (chỉ đọc), Cấu hình Phân quyền.
  - **Tầng Board (16 quyền)**: Cài đặt Board, Xóa Board, Quản lý thành viên Board, Tạo/sửa List, **Xóa List**, Thao tác Card, **Xóa Card**, **Đánh dấu Done/Cancel**, Giao/gỡ Assignee, Quản lý Labels/Chủ đề, Quản lý Sprint, Xóa bình luận người khác, Quản lý Attachments, **Xuất JSON**, **AI Breakdown**, Xem Thống kê.
- **3 Bộ cấu hình mẫu 1-click**: *Tiêu chuẩn*, *Linh hoạt*, *Chặt chẽ*.
- **Guardrails bảo mật**: `Owner` luôn có toàn quyền; `Admin` không thể tự bật/tắt quyền của cột `Workspace Admin`; cache Redis tốc độ cao & đồng bộ trực tiếp vào object `actor` cho Frontend.

![Workspace Custom RBAC](docs/assets/screenshots/workspace-permissions.jpg)

---

### 2. Bảng Công Việc (Board & Lists)

#### 2.1. Bảng Kanban Kéo Thả Realtime 2 Chiều & Bộ Lọc Đa Tiêu Chí
- Kéo thả thẻ (Card) hoặc cột (List) cập nhật mượt mà với Optimistic UI và đồng bộ 2 chiều qua **Socket.IO** không cần F5.
- Bộ lọc linh hoạt theo từ khóa, *Thẻ của tôi*, thành viên, nhãn, hạn chót và **chọn Sprint ngay góc phải thanh Filter**.
- Thẻ tự đổi màu nền theo **Chủ đề (Topic)** kèm thuật toán tính độ sáng (W3C Luminance) để **tự chuyển màu chữ trắng/đen** tương phản rõ nét; tự ẩn khoảng trống khi thẻ chưa gắn Label.

![Kanban Board Realtime](docs/assets/screenshots/kanban-view.png)

#### 2.2. Quản Lý Theo Sprint (Tùy Chọn), Tự Động Đóng & Trạng Thái `Cancel`
- **Không bắt buộc**: Board chưa tạo Sprint hoạt động như Kanban truyền thống; khi cần gom việc theo chu kỳ (1–4 tuần, mặc định 1 tuần), bật Sprint ngay trong 1 thao tác.
- **Tránh tồn đọng task `Done`**: Board mặc định mở ở **Sprint đang chạy**, các task `Done` của Sprint trước được lưu gọn ở lịch sử Sprint cũ để xem lại bất cứ lúc nào.
- **Tự động kết thúc & Rollover thông minh**: Sprint tự động chuyển sang `COMPLETED` khi hết ngày (hoặc kết thúc sớm chủ động). Khi sang Sprint mới, hệ thống tự động **đẩy các task chưa Done sang Sprint mới**, đồng thời **bỏ qua các task đã bấm `Cancel`** (vẫn lưu lại trong Sprint cũ để track log).

![Sprint Rollover](docs/assets/screenshots/sprint-rollover.jpg)

#### 2.3. Chủ Đề (Topics) & Nhãn Dán Đa Sắc (Custom Labels)
- **Chủ đề (Topic)**: Tạo riêng cho từng Board, **mỗi thẻ chỉ thuộc tối đa 1 Chủ đề duy nhất**, quyết định màu nền thẻ và phục vụ thống kê thời gian theo chủ đề.
- **Nhãn dán (Labels)**: Gắn nhiều nhãn đa sắc trên cùng 1 thẻ để phân loại nhanh theo độ ưu tiên hoặc loại công việc.

![Board Topics](docs/assets/screenshots/topics.jpg)

![Custom Labels](docs/assets/screenshots/label.png)

#### 2.4. Cá Nhân Hóa Hình Nền Board
- Tùy chỉnh hình nền Gradient 2 màu với thanh trượt chia tỷ lệ sống động theo phong cách từng dự án.

![Board Backgrounds](docs/assets/screenshots/background.png)

#### 2.5. Đa Chế Độ Xem Trên Board: Timeline (Gantt) & Table View
- Chuyển đổi tức thì giữa **Kanban**, **Timeline / Gantt** (trực quan hóa hạn chót & tiến độ theo trục thời gian) và **Table View** (bảng dữ liệu hàng ngang gọn gàng).

![Timeline & Gantt View](docs/assets/screenshots/timeline-view.jpg)

![Table View](docs/assets/screenshots/table-view.jpg)

#### 2.6. Thống Kê Hiệu Suất Theo Tuần (Giờ Thực, Task & Chủ Đề)
- **Tính theo Thời gian thực (Actual Time) & mốc bấm `Done`**: Không dùng số ước tính (Estimate); khi thẻ có nhiều người thực hiện, thời gian thực được chia đều công bằng.
- **3 Biểu đồ chuyên sâu — mỗi biểu đồ có panel Settings độc lập bên phải** (chọn **Theo Giờ / Theo Task**, điều hướng **Tuần trước / Tuần sau**, lọc **Tất cả / Chỉ mình tôi / từng thành viên** — tính lại tức thì ở Frontend):
  1. **Biểu đồ cột xếp chồng (7 ngày T2 -> CN)**: Tổng giờ thực hoặc tổng số task đã Done theo từng ngày, mỗi thành viên một màu.
  2. **Biểu đồ tròn đặc ruột — Đóng góp theo thành viên (%)**: Tỷ trọng giờ thực hoặc số task mỗi người đóng góp trong tuần.
  3. **Biểu đồ tròn đặc ruột — Tỷ trọng theo Chủ đề (%)**: Cho biết tuần vừa rồi chủ đề nào chiếm nhiều thời gian nhất.

![Weekly Pie Analytics](docs/assets/screenshots/analytics-pie.jpg)

#### 2.7. Board Chat Realtime & Chuyển Tin Nhắn Thành Card
- Mỗi Board có phòng Chat riêng đồng bộ realtime qua **Socket.IO**, hỗ trợ đính kèm tệp S3 và **biến trực tiếp tin nhắn thảo luận thành Card** trên Board.

![Board Chat Realtime](docs/assets/screenshots/chat.png)

#### 2.8. Nhật Ký Hoạt Động (Audit Log) & Backup / Restore Board JSON
- **Audit Log**: Ghi nhận đầy đủ lịch sử tạo/sửa/di chuyển thẻ, đánh dấu Done/Cancel, gắn nhãn, thêm tệp tin giúp truy vết minh bạch.
- **Backup & Restore JSON**: Xuất toàn bộ dữ liệu Board (Lists, Cards, Checklists, Labels, thời gian log) ra file JSON và khôi phục nguyên trạng ở bất kỳ Workspace nào (có kiểm soát qua quyền `board.exportBoard` và `ws.createBoard`).

![Audit Log](docs/assets/screenshots/audit-log.png)

---

### 3. Thẻ Công Việc (Card)

#### 3.1. Chi Tiết Thẻ, Thời Gian Thực (Time Tracking) & Trạng Thái `Done` / `Cancel`
- Quản lý tập trung: Tiêu đề, Mô tả, Ngày đến hạn & Reminder (đồng bộ đúng múi giờ địa phương), Labels, Chủ đề, Sprint, Checklists, Attachments và Assignees.
- **Theo dõi Thời gian thực linh hoạt**: Bấm giờ trực tiếp (`Start / Stop`), cộng nhanh (`+15p`, `+30p`, `+1h`, `+2h`) hoặc **Sửa trực tiếp** tổng giờ/phút để phục vụ thống kê.
- 2 nút trạng thái đối lập **`Done`** và **`Cancel`** ngay tại footer modal.

![Card Detail & Time Tracking](docs/assets/screenshots/card.png)

#### 3.2. AI Board Agent (Human-in-the-Loop) & AI Sub-task Breakdown
- **Interactive AI Board Agent (ReAct Harness + 8 Tools)**:
  - Kiến trúc Agent 4 thành phần (**Goal, Tools, Loop, Termination**) đi kèm **Working Memory Scratchpad**, **Session Store (Redis + Memory)** và **Self-Correction Loop**.
  - Cho phép dán tài liệu lộ trình Markdown dài hoặc nhập yêu cầu tự do để tự động tạo đồng loạt Cards kèm Topic, Labels, Description, Checklists, Deliverables và Comment mẫu — đồng thời hỗ trợ hỏi đáp tra cứu trực tiếp trạng thái Board (thẻ quá hạn, tiến độ, chống trùng thẻ).
  - **Human Approval Gate & Execution Trace**: Người dùng xem trực tiếp quá trình suy luận (`Thought -> Tool Call -> Observation`), chat yêu cầu chỉnh sửa hoặc sửa tay trên bản nháp, và chỉ ghi vào Database (batch `createMany` trong 1 Prisma `$transaction`, `< 400ms`) sau khi bấm **Chốt**.
  - Xem báo cáo kiến trúc chi tiết tại [docs/ai-agent-architecture.md](docs/ai-agent-architecture.md).
- **AI Sub-task Breakdown Engine**: Tự động đọc Tiêu đề & Mô tả của từng thẻ công việc để phân rã thành **3–5 đầu việc con (Checklist items)** sẵn sàng thực hiện bằng Tiếng Việt chỉ trong 1 click.
- **Cơ chế Fallback đa nhà cung cấp**: Tự động định tuyến ưu tiên và xoay vòng qua 7 AI Provider (`FIT-AI Qwen-27B -> DeepSeek -> Gemini -> Groq -> Together -> OpenAI -> OpenRouter`) — nếu một provider hết hạn mức hoặc lỗi, hệ thống tự chuyển sang provider tiếp theo không gián đoạn.

![AI Sub-task Breakdown](docs/assets/screenshots/ai-breakdown.png)

#### 3.3. Bình Luận Trên Card & Thông Báo Realtime
- Trao đổi trực tiếp trong từng thẻ công việc, hỗ trợ phân quyền xóa bình luận theo chính sách Workspace và đẩy thông báo tức thì khi được giao việc.

![Card Comments](docs/assets/screenshots/comment.png)

---

### 4. Tiện Ích & Hạ Tầng Nền
- **Global Command Palette (`Ctrl + K`)**: Tìm kiếm và nhảy nhanh tới bất kỳ Workspace, Board hay Card nào từ mọi trang.
- **Standalone BullMQ Worker & S3 Presigned Upload**: Tải file trực tiếp từ trình duyệt lên Supabase S3 / MinIO qua Presigned PUT URL; Worker độc lập lo gửi Email nhắc hẹn theo lịch (`Email Reminder`) và dọn tệp rác mồ côi (`Blob Sweeper`).
- **Hồ sơ cá nhân & Góp ý**: Cập nhật thông tin tài khoản, ảnh đại diện, đổi mật khẩu và gửi phản hồi trực tiếp qua widget Góp ý.

![Command Palette](docs/assets/screenshots/command-palette.jpg)

![Hồ sơ cá nhân](docs/assets/screenshots/profile.png)

![Đóng góp ý kiến](docs/assets/screenshots/feedback.png)

---

## License & Contact
Bản quyền đồ án phát triển bởi **Trần Vũ Quang**.
- **Điện thoại**: `0357131476`
- **Email**: `tvquang.working@gmail.com`
