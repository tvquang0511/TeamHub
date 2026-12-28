import React, { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowRight,
  CalendarRange,
  Database,
  Download,
  LayoutGrid,
  Lock,
  ShieldCheck,
  SlidersHorizontal,
  Table2,
  Zap,
} from "lucide-react";
import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import { useAuth } from "../../../providers/AuthProvider";
import "./landing.css";

const SANS = "'Geist Variable', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif";
const MONO = "'Geist Mono Variable', ui-monospace, SFMono-Regular, Menlo, monospace";

/* ------------------------------------------------------------------ */
/* Small building blocks                                               */
/* ------------------------------------------------------------------ */

const Reveal: React.FC<{ children: React.ReactNode; delay?: number; className?: string }> = ({
  children,
  delay = 0,
  className = "",
}) => {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          el.dataset.in = "true";
          io.disconnect();
        }
      },
      { threshold: 0.12, rootMargin: "0px 0px -8% 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      style={{ "--lp-delay": `${delay}ms` } as React.CSSProperties}
      className={`lp-reveal ${className}`}
    >
      {children}
    </div>
  );
};

/** Cursor spotlight. Writes CSS variables directly, never triggers a React render. */
const Spot: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className = "" }) => {
  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty("--mx", `${e.clientX - rect.left}px`);
    e.currentTarget.style.setProperty("--my", `${e.clientY - rect.top}px`);
  };
  return (
    <div onPointerMove={onMove} className={`lp-spot ${className}`}>
      {children}
    </div>
  );
};

const Frame: React.FC<{
  src: string;
  alt: string;
  className?: string;
  eager?: boolean;
  fallbackSrc?: string;
}> = ({ src, alt, className = "", eager = false, fallbackSrc }) => (
  <div
    className={`overflow-hidden rounded-2xl border border-white/10 bg-zinc-900 shadow-[0_40px_90px_-30px_rgba(79,70,229,0.45)] ${className}`}
  >
    <div className="flex h-9 items-center gap-2 border-b border-white/10 bg-zinc-900 px-4">
      <span className="h-2.5 w-2.5 rounded-full bg-zinc-700" />
      <span className="h-2.5 w-2.5 rounded-full bg-zinc-700" />
      <span className="h-2.5 w-2.5 rounded-full bg-zinc-700" />
      <div
        className="mx-auto hidden h-5 w-60 items-center justify-center rounded-md bg-white/5 text-[10px] text-zinc-500 sm:flex"
        style={{ fontFamily: MONO }}
      >
        teamhub.tvquang.id.vn
      </div>
    </div>
    <img
      src={src}
      alt={alt}
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      onError={(e) => {
        if (fallbackSrc && !e.currentTarget.src.endsWith(fallbackSrc)) {
          e.currentTarget.src = fallbackSrc;
        }
      }}
      className="block h-auto w-full"
    />
  </div>
);

const ImageTile: React.FC<{
  src: string;
  alt: string;
  title: string;
  desc: string;
  className?: string;
  heightClass?: string;
}> = ({ src, alt, title, desc, className = "", heightClass = "h-64" }) => (
  <Spot
    className={`group overflow-hidden rounded-2xl border border-white/10 bg-zinc-900/60 ${className}`}
  >
    <div className={`relative overflow-hidden ${heightClass}`}>
      <img
        src={src}
        alt={alt}
        loading="lazy"
        decoding="async"
        className="h-full w-full object-cover object-top transition-transform duration-700 group-hover:scale-[1.04]"
      />
      <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-zinc-950/90 to-transparent" />
    </div>
    <div className="space-y-1.5 p-5">
      <h3 className="text-base font-semibold text-white">{title}</h3>
      <p className="text-sm leading-relaxed text-zinc-400">{desc}</p>
    </div>
  </Spot>
);

const TextTile: React.FC<{
  icon: React.ElementType;
  title: string;
  desc: string;
  className?: string;
}> = ({ icon: Icon, title, desc, className = "" }) => (
  <Spot
    className={`flex flex-col justify-between gap-10 rounded-2xl border border-white/10 bg-gradient-to-br from-indigo-500/15 via-zinc-900/70 to-zinc-900/70 p-6 ${className}`}
  >
    <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-indigo-300">
      <Icon className="h-5 w-5" strokeWidth={1.75} />
    </div>
    <div className="space-y-2">
      <h3 className="text-lg font-semibold text-white">{title}</h3>
      <p className="text-sm leading-relaxed text-zinc-400">{desc}</p>
    </div>
  </Spot>
);

const PrimaryButton: React.FC<{ onClick: () => void; children: React.ReactNode; large?: boolean }> = ({
  onClick,
  children,
  large = false,
}) => (
  <button
    type="button"
    onClick={onClick}
    className={`inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full bg-white font-semibold text-zinc-950 transition duration-200 hover:bg-zinc-200 active:scale-[0.98] ${
      large ? "h-12 px-7 text-sm" : "h-10 px-5 text-sm"
    }`}
  >
    {children}
  </button>
);

const GhostButton: React.FC<{ onClick: () => void; children: React.ReactNode; large?: boolean }> = ({
  onClick,
  children,
  large = false,
}) => (
  <button
    type="button"
    onClick={onClick}
    className={`inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full border border-white/15 bg-white/5 font-medium text-white transition duration-200 hover:bg-white/10 active:scale-[0.98] ${
      large ? "h-12 px-7 text-sm" : "h-10 px-5 text-sm"
    }`}
  >
    {children}
  </button>
);

const H2: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <h2 className="max-w-3xl text-3xl font-semibold leading-[1.08] tracking-tight text-white md:text-5xl">
    {children}
  </h2>
);

const Lead: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <p className="max-w-[60ch] text-base leading-relaxed text-zinc-400 md:text-lg">{children}</p>
);

/* ------------------------------------------------------------------ */
/* Data                                                                */
/* ------------------------------------------------------------------ */

const VIEW_TABS = [
  {
    id: "kanban",
    label: "Kanban",
    icon: LayoutGrid,
    src: "/landing/kanban-view.png",
    caption: "Kéo thả thẻ và cột, mọi thay đổi đồng bộ tức thì cho cả nhóm.",
  },
  {
    id: "timeline",
    label: "Timeline",
    icon: CalendarRange,
    src: "/landing/timeline-view.jpg",
    caption: "Nhìn toàn cảnh hạn chót và tiến độ theo trục thời gian.",
  },
  {
    id: "table",
    label: "Bảng",
    icon: Table2,
    src: "/landing/table-view.jpg",
    caption: "Rà soát nhanh trạng thái, nhãn và hạn chót dạng bảng dữ liệu.",
  },
] as const;

const TECH_LOGOS = [
  { slug: "react", name: "React" },
  { slug: "typescript", name: "TypeScript" },
  { slug: "vite", name: "Vite" },
  { slug: "tailwindcss", name: "Tailwind CSS" },
  { slug: "nodedotjs", name: "Node.js" },
  { slug: "express", name: "Express" },
  { slug: "prisma", name: "Prisma" },
  { slug: "postgresql", name: "PostgreSQL" },
  { slug: "redis", name: "Redis" },
  { slug: "socketdotio", name: "Socket.IO" },
  { slug: "docker", name: "Docker" },
  { slug: "supabase", name: "Supabase" },
];

const PRESETS = [
  {
    icon: ShieldCheck,
    title: "Tiêu chuẩn",
    desc: "Admin quản trị, Member làm việc trên thẻ và danh sách.",
  },
  {
    icon: SlidersHorizontal,
    title: "Linh hoạt",
    desc: "Member được tạo Board, giao việc, quản lý nhãn và Sprint.",
  },
  {
    icon: Lock,
    title: "Chặt chẽ",
    desc: "Member chỉ thao tác trên thẻ, thay đổi cấu trúc do Admin quyết định.",
  },
];

const AI_PROVIDERS = ["FIT-AI", "DeepSeek", "Gemini", "Groq", "Together", "OpenAI", "OpenRouter"];

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export const LandingPage: React.FC = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [activeView, setActiveView] = useState<(typeof VIEW_TABS)[number]["id"]>("kanban");

  const currentTab = VIEW_TABS.find((t) => t.id === activeView) ?? VIEW_TABS[0];
  const goStart = () => navigate(user ? "/workspaces" : "/register");
  const startLabel = user ? "Vào Workspace" : "Bắt đầu miễn phí";

  return (
    <div className="lp-root min-h-[100dvh]" style={{ fontFamily: SANS }}>
      {/* Navbar */}
      <header className="sticky top-0 z-50 border-b border-white/10 bg-zinc-950/70 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-5 sm:px-8">
          <button type="button" onClick={() => navigate("/")} className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white text-zinc-950">
              <Zap className="h-4 w-4" strokeWidth={2.25} />
            </span>
            <span className="text-lg font-semibold tracking-tight text-white">TeamHub</span>
          </button>

          <nav className="hidden items-center gap-8 text-sm text-zinc-400 md:flex">
            <a href="#views" className="transition-colors hover:text-white">
              Góc nhìn
            </a>
            <a href="#sprints" className="transition-colors hover:text-white">
              Sprint
            </a>
            <a href="#insights" className="transition-colors hover:text-white">
              Thống kê
            </a>
            <a href="#rbac" className="transition-colors hover:text-white">
              Phân quyền
            </a>
            <a href="#ai" className="transition-colors hover:text-white">
              AI
            </a>
          </nav>

          <div className="flex items-center gap-2">
            {!user ? (
              <button
                type="button"
                onClick={() => navigate("/login")}
                className="hidden h-10 rounded-full px-4 text-sm text-zinc-300 transition hover:text-white sm:inline-flex sm:items-center"
              >
                Đăng nhập
              </button>
            ) : null}
            <PrimaryButton onClick={goStart}>{startLabel}</PrimaryButton>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="relative overflow-hidden">
        <div className="lp-grid-bg pointer-events-none absolute inset-0" />
        <div className="pointer-events-none absolute -top-40 left-1/2 h-[520px] w-[920px] -translate-x-1/2 rounded-full bg-indigo-600/25 blur-[140px]" />

        <div className="relative mx-auto grid max-w-7xl items-center gap-12 px-5 pb-20 pt-16 sm:px-8 md:pt-20 lg:grid-cols-12 lg:gap-6">
          <div className="lg:col-span-6">
            <div
              className="lp-rise inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3.5 py-1.5 text-xs text-zinc-300"
              style={{ "--lp-delay": "0ms" } as React.CSSProperties}
            >
              <span className="h-1.5 w-1.5 rounded-full bg-indigo-400" />
              Kanban realtime cho nhóm làm việc thật
            </div>

            <h1
              className="lp-rise mt-6 text-5xl font-semibold leading-[1.04] tracking-tighter text-white md:text-6xl xl:text-[4.25rem]"
              style={{ "--lp-delay": "90ms" } as React.CSSProperties}
            >
              Kanban theo Sprint,
              <br />
              đo bằng{" "}
              <span className="inline-block bg-gradient-to-r from-indigo-300 via-indigo-400 to-indigo-500 bg-clip-text pb-1 text-transparent">
                giờ thực.
              </span>
            </h1>

            <p
              className="lp-rise mt-6 max-w-[46ch] text-base leading-relaxed text-zinc-400 md:text-lg"
              style={{ "--lp-delay": "180ms" } as React.CSSProperties}
            >
              Kéo thả realtime, phân quyền linh hoạt và biết thời gian thật sự đi về đâu.
            </p>

            <div
              className="lp-rise mt-9 flex flex-wrap items-center gap-3"
              style={{ "--lp-delay": "270ms" } as React.CSSProperties}
            >
              <PrimaryButton onClick={goStart} large>
                {startLabel}
                <ArrowRight className="h-4 w-4" />
              </PrimaryButton>
              <GhostButton
                onClick={() => document.getElementById("views")?.scrollIntoView({ behavior: "smooth" })}
                large
              >
                Xem tính năng
              </GhostButton>
            </div>
          </div>

          <div
            className="lp-rise lg:col-span-6"
            style={{ "--lp-delay": "360ms" } as React.CSSProperties}
          >
            <div className="lp-tilt lg:w-[124%]">
              <Frame
                src="/landing/hero-board.jpg"
                fallbackSrc="/landing/kanban-view.png"
                alt="Bảng Kanban TeamHub với Sprint và thẻ màu theo chủ đề"
                eager
              />
            </div>
          </div>
        </div>
      </section>

      {/* Tech logo strip (the single marquee) */}
      <section className="border-y border-white/5 bg-zinc-950/60 py-8">
        <div className="lp-marquee overflow-hidden">
          <div className="lp-marquee-track flex">
            {[0, 1].map((copy) => (
              <ul key={copy} className="flex shrink-0 items-center gap-16 pr-16" aria-hidden={copy === 1}>
                {TECH_LOGOS.map((logo) => (
                  <li key={`${copy}-${logo.slug}`} className="shrink-0">
                    <img
                      src={`https://cdn.simpleicons.org/${logo.slug}/a1a1aa`}
                      alt={copy === 0 ? logo.name : ""}
                      loading="lazy"
                      className="h-7 w-auto opacity-70 transition-opacity hover:opacity-100"
                    />
                  </li>
                ))}
              </ul>
            ))}
          </div>
        </div>
      </section>

      {/* Views (tabs) */}
      <section id="views" className="mx-auto max-w-7xl px-5 py-24 sm:px-8 md:py-32">
        <Reveal>
          <H2>Ba góc nhìn, một nguồn dữ liệu.</H2>
          <div className="mt-5">
            <Lead>Kéo thả Kanban, theo dõi hạn chót trên Timeline hoặc rà soát bằng Bảng. Mọi thay đổi đồng bộ realtime.</Lead>
          </div>
        </Reveal>

        <Reveal delay={120} className="mt-12">
          <div className="inline-flex rounded-full border border-white/10 bg-white/5 p-1">
            {VIEW_TABS.map((tab) => {
              const Icon = tab.icon;
              const active = tab.id === activeView;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveView(tab.id)}
                  className={`flex items-center gap-2 rounded-full px-5 py-2 text-sm font-medium transition duration-200 active:scale-[0.97] ${
                    active ? "bg-white text-zinc-950" : "text-zinc-400 hover:text-white"
                  }`}
                >
                  <Icon className="h-4 w-4" strokeWidth={1.75} />
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div key={currentTab.id} className="lp-pane mt-6">
            <Frame src={currentTab.src} alt={`Chế độ xem ${currentTab.label}`} />
            <p className="mt-4 text-sm text-zinc-500">{currentTab.caption}</p>
          </div>
        </Reveal>
      </section>

      {/* Sprint */}
      <section id="sprints" className="border-t border-white/5 bg-zinc-950/50">
        <div className="mx-auto grid max-w-7xl items-center gap-14 px-5 py-24 sm:px-8 md:py-32 lg:grid-cols-12">
          <Reveal className="lg:col-span-5">
            <H2>Board luôn gọn, dù dùng bao lâu.</H2>
            <div className="mt-5">
              <Lead>
                Gom việc theo Sprint từ 1 đến 4 tuần. Hết hạn Sprint tự đóng, task chưa xong chuyển sang Sprint mới, task Done và Cancel ở lại làm lịch sử.
              </Lead>
            </div>
            <ul className="mt-8 space-y-4 text-sm text-zinc-300">
              {[
                "Không bắt buộc, bật Sprint khi nhóm cần.",
                "Xem lại mọi Sprint cũ ngay trên thanh Filter.",
                "Cancel giữ lại lịch sử nhưng không bị đẩy sang Sprint mới.",
              ].map((item) => (
                <li key={item} className="flex items-start gap-3">
                  <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-indigo-400" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </Reveal>

          <Reveal delay={140} className="lg:col-span-7">
            <Frame src="/landing/sprint-rollover.jpg" alt="Hộp thoại kết thúc Sprint và đẩy task chưa xong sang Sprint mới" />
          </Reveal>
        </div>
      </section>

      {/* Insights bento */}
      <section id="insights" className="mx-auto max-w-7xl px-5 py-24 sm:px-8 md:py-32">
        <Reveal>
          <H2>Biết thời gian thật sự đi về đâu.</H2>
          <div className="mt-5">
            <Lead>
              Thống kê theo tuần dựa trên giờ thực và thời điểm bấm Done. Mỗi biểu đồ có bộ lọc tuần, thành viên và Giờ hoặc Task riêng.
            </Lead>
          </div>
        </Reveal>

        <div className="mt-14 grid grid-cols-1 gap-4 md:grid-cols-12">
          <Reveal className="md:col-span-7">
            <ImageTile
              src="/landing/analytics-pie.jpg"
              alt="Biểu đồ tròn đóng góp theo thành viên và chủ đề"
              title="Tỷ trọng theo thành viên và chủ đề"
              desc="Tuần vừa rồi ai đóng góp bao nhiêu, chủ đề nào chiếm nhiều thời gian nhất."
              heightClass="h-72 md:h-80"
            />
          </Reveal>
          <Reveal delay={100} className="md:col-span-5">
            <ImageTile
              src="/landing/topics.jpg"
              alt="Quản lý chủ đề với bảng màu"
              title="Chủ đề đổi màu cả thẻ"
              desc="Mỗi thẻ thuộc một chủ đề, chữ tự đảo trắng hoặc đen để luôn dễ đọc."
              heightClass="h-72 md:h-80"
            />
          </Reveal>
          <Reveal delay={60} className="md:col-span-5">
            <TextTile
              icon={Database}
              title="Giờ thực, không phải ước tính"
              desc="Bấm giờ, cộng nhanh hoặc sửa trực tiếp tổng thời gian ngay trong thẻ. Thẻ nhiều người làm được chia đều."
              className="h-full min-h-[18rem]"
            />
          </Reveal>
          <Reveal delay={160} className="md:col-span-7">
            <ImageTile
              src="/landing/card.png"
              alt="Chi tiết thẻ với giờ thực, Done và Cancel"
              title="Chi tiết thẻ"
              desc="Giờ thực, chủ đề, Sprint cùng hai trạng thái đối lập Done và Cancel."
              heightClass="h-72 md:h-80"
            />
          </Reveal>
        </div>
      </section>

      {/* RBAC (stacked, full-width visual) */}
      <section id="rbac" className="border-t border-white/5 bg-zinc-950/50">
        <div className="mx-auto max-w-7xl px-5 py-24 sm:px-8 md:py-32">
          <Reveal>
            <H2>Phân quyền theo cách nhóm bạn làm việc.</H2>
            <div className="mt-5">
              <Lead>
                Owner và Admin tự bật tắt từng quyền ở tầng Workspace và Board, riêng cho từng Workspace.
              </Lead>
            </div>
          </Reveal>

          <Reveal delay={120} className="relative mx-auto mt-14 max-w-5xl">
            <div className="max-h-[34rem] overflow-hidden rounded-2xl">
              <Frame src="/landing/workspace-permissions.jpg" alt="Tab Phân quyền với bảng ma trận Owner, Admin, Member" />
            </div>
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-40 rounded-b-2xl bg-gradient-to-t from-[#07070a] to-transparent" />
          </Reveal>

          <div className="mx-auto mt-4 grid max-w-5xl grid-cols-1 gap-4 md:grid-cols-3">
            {PRESETS.map((preset, idx) => {
              const Icon = preset.icon;
              return (
                <Reveal key={preset.title} delay={idx * 90}>
                  <Spot className="h-full rounded-2xl border border-white/10 bg-zinc-900/60 p-6">
                    <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-indigo-300">
                      <Icon className="h-4.5 w-4.5" strokeWidth={1.75} />
                    </div>
                    <h3 className="mt-5 text-base font-semibold text-white">{preset.title}</h3>
                    <p className="mt-1.5 text-sm leading-relaxed text-zinc-400">{preset.desc}</p>
                  </Spot>
                </Reveal>
              );
            })}
          </div>

          <p className="mx-auto mt-6 max-w-5xl text-sm text-zinc-500">
            Owner luôn có toàn quyền. Admin không thể tự nâng quyền của chính mình.
          </p>
        </div>
      </section>

      {/* AI (overlap composition) */}
      <section id="ai" className="mx-auto max-w-7xl px-5 py-24 sm:px-8 md:py-32">
        <Reveal>
          <H2>AI Board Agent & phân rã đầu việc.</H2>
          <div className="mt-5">
            <Lead>
              Dán tài liệu lộ trình hoặc mô tả tự do — Agent tự đọc ngữ cảnh bảng qua 8 công cụ, lập bản nháp thẻ kèm checklist và chờ bạn duyệt chốt trước khi tạo đồng loạt. Trên từng thẻ, một cú bấm tách ngay checklist hành động.
            </Lead>
          </div>
        </Reveal>

        <Reveal delay={80} className="mt-10 grid grid-cols-1 gap-3 sm:grid-cols-3">
          {[
            {
              title: "ReAct Harness & 8 Tools",
              desc: "Tự đọc cột, chủ đề, nhãn và tìm thẻ trùng trên bảng trước khi đề xuất bản nháp.",
            },
            {
              title: "Human-in-the-Loop & Trace",
              desc: "Xem rõ từng bước suy luận, chat chỉnh sửa nhiều vòng và chỉ ghi DB khi bạn bấm Chốt.",
            },
            {
              title: "Atomic Batch Commit",
              desc: "Tạo đồng loạt hàng chục thẻ, checklist, chủ đề và bình luận mẫu trong một transaction.",
            },
          ].map((item) => (
            <div
              key={item.title}
              className="rounded-xl border border-white/10 bg-zinc-900/50 p-4 backdrop-blur-sm"
            >
              <p className="text-sm font-semibold text-white">{item.title}</p>
              <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">{item.desc}</p>
            </div>
          ))}
        </Reveal>

        <Reveal delay={120} className="relative mt-10">
          <div className="max-w-4xl">
            <Frame src="/landing/ai-breakdown.png" alt="Checklist được AI phân rã từ một thẻ công việc" />
          </div>

          <div className="mt-4 w-full max-w-sm rounded-2xl border border-white/10 bg-zinc-900/80 p-5 backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] lg:absolute lg:-bottom-8 lg:right-0 lg:mt-0">
            <p className="text-sm font-semibold text-white">Chuỗi dự phòng nhà cung cấp</p>
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              {AI_PROVIDERS.map((name, idx) => (
                <React.Fragment key={name}>
                  <span
                    className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-xs text-zinc-300"
                    style={{ fontFamily: MONO }}
                  >
                    {name}
                  </span>
                  {idx < AI_PROVIDERS.length - 1 ? <ArrowRight className="h-3 w-3 text-zinc-600" /> : null}
                </React.Fragment>
              ))}
            </div>
            <p className="mt-3 text-xs leading-relaxed text-zinc-500">
              Nhà cung cấp lỗi hoặc hết hạn mức, hệ thống tự chuyển sang bên kế tiếp.
            </p>
          </div>
        </Reveal>
      </section>

      {/* Supporting features (bento with visual variation) */}
      <section className="border-t border-white/5 bg-zinc-950/50">
        <div className="mx-auto max-w-7xl px-5 py-24 sm:px-8 md:py-32">
          <Reveal>
            <H2>Đủ đầy cho vận hành thực tế.</H2>
          </Reveal>

          <div className="mt-14 grid grid-cols-1 gap-4 md:grid-cols-12">
            <Reveal className="md:col-span-5">
              <ImageTile
                src="/landing/chat.png"
                alt="Phòng chat của Board"
                title="Board Chat và Chat-to-Card"
                desc="Phòng chat riêng cho từng Board, biến tin nhắn quan trọng thành thẻ chỉ với một thao tác."
                heightClass="h-60"
              />
            </Reveal>
            <Reveal delay={80} className="md:col-span-4">
              <ImageTile
                src="/landing/command-palette.jpg"
                alt="Command Palette tìm kiếm nhanh"
                title="Tìm kiếm nhanh Ctrl + K"
                desc="Nhảy tới Workspace, trang cá nhân hoặc đổi giao diện từ bất kỳ đâu."
                heightClass="h-60"
              />
            </Reveal>
            <Reveal delay={160} className="md:col-span-3">
              <TextTile
                icon={Download}
                title="Sao lưu và khôi phục JSON"
                desc="Xuất toàn bộ Board và khôi phục nguyên trạng sang Workspace khác."
                className="h-full min-h-[18rem]"
              />
            </Reveal>

            <Reveal className="md:col-span-4">
              <ImageTile
                src="/landing/audit-log.png"
                alt="Nhật ký hoạt động của Board"
                title="Nhật ký hoạt động"
                desc="Mọi thao tác tạo, di chuyển, Done, Cancel đều có dấu vết rõ ràng."
                heightClass="h-60"
              />
            </Reveal>
            <Reveal delay={80} className="md:col-span-3">
              <TextTile
                icon={Database}
                title="S3 trực tiếp và Worker nền"
                desc="Tải tệp thẳng lên S3, Worker độc lập lo nhắc hẹn qua email và dọn tệp rác."
                className="h-full min-h-[18rem]"
              />
            </Reveal>
            <Reveal delay={160} className="md:col-span-5">
              <ImageTile
                src="/landing/background.png"
                alt="Tùy chỉnh hình nền gradient cho Board"
                title="Hình nền Gradient cho từng Board"
                desc="Chọn hai tông màu và kéo tỷ lệ chia, giao diện Sáng hoặc Tối đồng bộ toàn hệ thống."
                heightClass="h-60"
              />
            </Reveal>
          </div>
        </div>
      </section>

      {/* Final CTA */}
      <section className="relative overflow-hidden">
        <div className="pointer-events-none absolute left-1/2 top-1/2 h-[420px] w-[820px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-indigo-600/20 blur-[130px]" />
        <Reveal className="relative mx-auto max-w-4xl px-5 py-28 text-center sm:px-8 md:py-36">
          <h2 className="text-4xl font-semibold leading-[1.06] tracking-tight text-white md:text-6xl">
            Sẵn sàng làm việc gọn gàng hơn?
          </h2>
          <p className="mx-auto mt-6 max-w-[48ch] text-base leading-relaxed text-zinc-400 md:text-lg">
            Tạo Workspace đầu tiên, phân quyền cho nhóm và chạy Sprint theo tuần ngay hôm nay.
          </p>
          <div className="mt-10 flex flex-wrap items-center justify-center gap-3">
            <PrimaryButton onClick={goStart} large>
              {startLabel}
              <ArrowRight className="h-4 w-4" />
            </PrimaryButton>
            {!user ? (
              <GhostButton onClick={() => navigate("/login")} large>
                Đăng nhập
              </GhostButton>
            ) : null}
          </div>
        </Reveal>
      </section>

      {/* Footer */}
      <footer className="border-t border-white/10 py-10">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-5 px-5 text-sm text-zinc-500 sm:px-8">
          <div className="flex items-center gap-2.5 text-zinc-300">
            <span className="flex h-7 w-7 items-center justify-center rounded-md bg-white text-zinc-950">
              <Zap className="h-3.5 w-3.5" strokeWidth={2.25} />
            </span>
            <span className="font-semibold">TeamHub</span>
          </div>
          <p>Đồ án của Trần Vũ Quang</p>
          <div className="flex items-center gap-6">
            <a href="#views" className="transition-colors hover:text-white">
              Góc nhìn
            </a>
            <a href="#sprints" className="transition-colors hover:text-white">
              Sprint
            </a>
            <a href="#rbac" className="transition-colors hover:text-white">
              Phân quyền
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
};
