import React, { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  BarChart3,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  Info,
  Users,
} from "lucide-react";
import { addDays, format, startOfWeek } from "date-fns";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { boardsApi } from "../../../api/boards.api";
import { analyticsApi, type BoardWeeklyAnalyticsResponse } from "../../../api/analytics.api";
import { useAuth } from "../../../providers/AuthProvider";
import { Button } from "../../../components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../../../components/ui/card";

const MEMBER_PALETTE = [
  "#2563EB", // blue
  "#10B981", // emerald
  "#F59E0B", // amber
  "#EC4899", // pink
  "#8B5CF6", // violet
  "#06B6D4", // cyan
  "#EF4444", // red
  "#84CC16", // lime
  "#F97316", // orange
  "#14B8A6", // teal
];

const UNASSIGNED_ID = "__unassigned__";
const UNASSIGNED_COLOR = "#94A3B8";
const DAY_LABELS = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];

const getMonday = (date: Date) => startOfWeek(date, { weekStartsOn: 1 });
const toYmdLocal = (date: Date) => format(date, "yyyy-MM-dd");
const round2 = (n: number) => Math.round(n * 100) / 100;

type MemberEntry = { id: string; name: string; color: string };

type ComputedWeeklyStats = {
  activeMembers: MemberEntry[];
  dailyHoursRows: Array<Record<string, any>>;
  dailyTasksRows: Array<Record<string, any>>;
  hoursPie: Array<{ id: string; name: string; color: string; value: number; pct: number }>;
  tasksPie: Array<{ id: string; name: string; color: string; value: number; pct: number }>;
  topicRows: Array<{ id: string | null; name: string; color: string; hours: number; tasks: number; pct: number }>;
  totalHours: number;
  totalDoneCards: number;
};

function computeWeeklyStats(
  data: BoardWeeklyAnalyticsResponse | undefined,
  weekMonday: Date,
  activeMembers: MemberEntry[],
  activeMemberIds: Set<string>,
): ComputedWeeklyStats {
  const doneCards = data?.doneCards ?? [];
  const boardTopics = data?.topics ?? [];

  const dayDateStrings = Array.from({ length: 7 }, (_, i) => toYmdLocal(addDays(weekMonday, i)));
  const dayIndexByYmd = new Map<string, number>(dayDateStrings.map((d, i) => [d, i]));

  const dailyHoursRows = dayDateStrings.map((ymd, i) => {
    const row: Record<string, any> = {
      day: `${DAY_LABELS[i]} ${format(addDays(weekMonday, i), "dd/MM")}`,
      ymd,
    };
    for (const m of activeMembers) row[m.id] = 0;
    return row;
  });

  const dailyTasksRows = dayDateStrings.map((ymd, i) => {
    const row: Record<string, any> = {
      day: `${DAY_LABELS[i]} ${format(addDays(weekMonday, i), "dd/MM")}`,
      ymd,
    };
    for (const m of activeMembers) row[m.id] = 0;
    return row;
  });

  const memberHoursMap = new Map<string, number>();
  const memberTasksMap = new Map<string, number>();
  for (const m of activeMembers) {
    memberHoursMap.set(m.id, 0);
    memberTasksMap.set(m.id, 0);
  }

  const topicBuckets = new Map<
    string,
    { id: string | null; name: string; color: string; hours: number; tasks: number }
  >();
  for (const t of boardTopics) {
    topicBuckets.set(t.id, {
      id: t.id,
      name: t.name,
      color: t.color || "#64748B",
      hours: 0,
      tasks: 0,
    });
  }

  let totalHours = 0;
  let totalDoneCards = 0;

  for (const card of doneCards) {
    const assignees = card.assigneeIds.length > 0 ? card.assigneeIds : [UNASSIGNED_ID];
    const matchingAssignees = assignees.filter((id) => activeMemberIds.has(id));
    if (matchingAssignees.length === 0) continue;

    const doneDate = new Date(card.doneAt);
    const ymd = toYmdLocal(doneDate);
    const dayIdx = dayIndexByYmd.get(ymd);

    const cardHours = (card.loggedSeconds || 0) / 3600;
    const hoursPerAssignee = cardHours / assignees.length;
    const includedCardHours = hoursPerAssignee * matchingAssignees.length;

    totalHours += includedCardHours;
    totalDoneCards += 1;

    for (const memberId of matchingAssignees) {
      memberHoursMap.set(memberId, (memberHoursMap.get(memberId) ?? 0) + hoursPerAssignee);
      memberTasksMap.set(memberId, (memberTasksMap.get(memberId) ?? 0) + 1);
      if (dayIdx !== undefined) {
        dailyHoursRows[dayIdx][memberId] = round2((dailyHoursRows[dayIdx][memberId] ?? 0) + hoursPerAssignee);
        dailyTasksRows[dayIdx][memberId] = (dailyTasksRows[dayIdx][memberId] ?? 0) + 1;
      }
    }

    const topicKey = card.topicId ?? "__no_topic__";
    let tBucket = topicBuckets.get(topicKey);
    if (!tBucket) {
      tBucket = {
        id: null,
        name: "Chưa gắn chủ đề",
        color: "#94A3B8",
        hours: 0,
        tasks: 0,
      };
      topicBuckets.set(topicKey, tBucket);
    }
    tBucket.hours += includedCardHours;
    tBucket.tasks += 1;
  }

  const totalMemberHours = Array.from(memberHoursMap.values()).reduce((s, v) => s + v, 0);
  const totalMemberTasks = Array.from(memberTasksMap.values()).reduce((s, v) => s + v, 0);

  const hoursPie = activeMembers
    .map((m) => {
      const value = round2(memberHoursMap.get(m.id) ?? 0);
      const pct = totalMemberHours > 0 ? round2((value / totalMemberHours) * 100) : 0;
      return { id: m.id, name: m.name, color: m.color, value, pct };
    })
    .filter((x) => x.value > 0)
    .sort((a, b) => b.value - a.value);

  const tasksPie = activeMembers
    .map((m) => {
      const value = memberTasksMap.get(m.id) ?? 0;
      const pct = totalMemberTasks > 0 ? round2((value / totalMemberTasks) * 100) : 0;
      return { id: m.id, name: m.name, color: m.color, value, pct };
    })
    .filter((x) => x.value > 0)
    .sort((a, b) => b.value - a.value);

  const topicRows = Array.from(topicBuckets.values())
    .map((t) => ({
      ...t,
      hours: round2(t.hours),
      pct: totalHours > 0 ? round2((t.hours / totalHours) * 100) : 0,
    }))
    .filter((t) => t.hours > 0 || t.tasks > 0 || t.id !== null)
    .sort((a, b) => b.hours - a.hours || b.tasks - a.tasks);

  return {
    activeMembers,
    dailyHoursRows,
    dailyTasksRows,
    hoursPie,
    tasksPie,
    topicRows,
    totalHours: round2(totalHours),
    totalDoneCards,
  };
}

interface WeeklyChartRowProps {
  boardId: string;
  currentUserId?: string;
  title: string;
  subtitle: string;
  renderChart: (stats: ComputedWeeklyStats) => React.ReactNode;
}

const WeeklyChartRow: React.FC<WeeklyChartRowProps> = ({
  boardId,
  currentUserId,
  title,
  subtitle,
  renderChart,
}) => {
  const currentMonday = useMemo(() => getMonday(new Date()), []);
  const [weekMonday, setWeekMonday] = useState<Date>(() => currentMonday);
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[] | null>(null);

  const weekStartStr = toYmdLocal(weekMonday);
  const weekSunday = useMemo(() => addDays(weekMonday, 6), [weekMonday]);
  const isCurrentWeek = weekStartStr === toYmdLocal(currentMonday);

  // React Query deduplicates calls across rows when they share the same weekStartStr
  const weeklyQuery = useQuery({
    queryKey: ["board", boardId, "analytics", "weekly", weekStartStr],
    queryFn: () => analyticsApi.getBoardWeeklyAnalytics(boardId, { weekStart: weekStartStr }),
    enabled: !!boardId,
  });

  const allMemberEntries = useMemo(() => {
    const members = weeklyQuery.data?.members ?? [];
    const entries: MemberEntry[] = members.map((m, idx) => ({
      id: m.id,
      name: m.displayName || m.email,
      color: MEMBER_PALETTE[idx % MEMBER_PALETTE.length],
    }));

    const hasUnassigned = (weeklyQuery.data?.doneCards ?? []).some((c) => c.assigneeIds.length === 0);
    if (hasUnassigned) {
      entries.push({ id: UNASSIGNED_ID, name: "Chưa giao", color: UNASSIGNED_COLOR });
    }
    return entries;
  }, [weeklyQuery.data]);

  const activeMemberIds = useMemo(() => {
    if (selectedMemberIds === null) {
      return new Set(allMemberEntries.map((m) => m.id));
    }
    return new Set(selectedMemberIds);
  }, [selectedMemberIds, allMemberEntries]);

  const activeMembers = useMemo(
    () => allMemberEntries.filter((m) => activeMemberIds.has(m.id)),
    [allMemberEntries, activeMemberIds],
  );

  const isAllSelected = selectedMemberIds === null || activeMemberIds.size === allMemberEntries.length;
  const isOnlyMeSelected =
    !!currentUserId &&
    selectedMemberIds !== null &&
    selectedMemberIds.length === 1 &&
    selectedMemberIds[0] === currentUserId;

  const toggleMember = (id: string) => {
    const next = new Set(activeMemberIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);

    if (next.size === allMemberEntries.length) {
      setSelectedMemberIds(null);
    } else {
      setSelectedMemberIds(Array.from(next));
    }
  };

  const stats = useMemo(
    () => computeWeeklyStats(weeklyQuery.data, weekMonday, activeMembers, activeMemberIds),
    [weeklyQuery.data, weekMonday, activeMembers, activeMemberIds],
  );

  return (
    <Card className="overflow-hidden">
      <div className="grid lg:grid-cols-12">
        {/* Left: Chart area */}
        <div className="lg:col-span-8 p-6">
          <CardHeader className="p-0 pb-4">
            <CardTitle className="text-base">{title}</CardTitle>
            <div className="text-xs text-muted-foreground">{subtitle}</div>
          </CardHeader>
          <CardContent className="p-0">
            {weeklyQuery.isLoading ? (
              <div className="flex h-72 items-center justify-center text-sm text-muted-foreground">
                Đang tải dữ liệu...
              </div>
            ) : weeklyQuery.isError ? (
              <div className="flex h-72 items-center justify-center text-sm text-red-600">
                Không thể tải dữ liệu biểu đồ.
              </div>
            ) : (
              renderChart(stats)
            )}
          </CardContent>
        </div>

        {/* Right: Per-chart Settings Panel */}
        <div className="lg:col-span-4 border-t lg:border-t-0 lg:border-l bg-slate-50/70 p-5 space-y-5">
          <div className="space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-600">
              <CalendarRange className="h-3.5 w-3.5" />
              <span>Thời gian (Tuần)</span>
            </div>
            <div className="rounded-lg border bg-white px-3 py-2 text-center text-sm font-semibold text-slate-800">
              {format(weekMonday, "dd/MM")} – {format(weekSunday, "dd/MM/yyyy")}
            </div>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="flex-1 h-8 text-xs bg-white"
                onClick={() => setWeekMonday((prev) => addDays(prev, -7))}
              >
                <ChevronLeft className="h-3.5 w-3.5 mr-0.5" />
                Tuần trước
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="flex-1 h-8 text-xs bg-white"
                disabled={isCurrentWeek}
                onClick={() => setWeekMonday((prev) => addDays(prev, 7))}
              >
                Tuần sau
                <ChevronRight className="h-3.5 w-3.5 ml-0.5" />
              </Button>
            </div>
            {!isCurrentWeek ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="w-full h-7 text-xs"
                onClick={() => setWeekMonday(currentMonday)}
              >
                Về tuần hiện tại
              </Button>
            ) : null}
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-600">
              <Users className="h-3.5 w-3.5" />
              <span>Thành viên</span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              <Button
                type="button"
                size="sm"
                variant={isAllSelected ? "default" : "outline"}
                className="h-7 text-xs bg-white data-[variant=default]:bg-primary"
                onClick={() => setSelectedMemberIds(null)}
              >
                Tất cả
              </Button>
              {currentUserId && allMemberEntries.some((m) => m.id === currentUserId) ? (
                <Button
                  type="button"
                  size="sm"
                  variant={isOnlyMeSelected ? "default" : "outline"}
                  className="h-7 text-xs"
                  onClick={() => setSelectedMemberIds([currentUserId])}
                >
                  Chỉ mình tôi
                </Button>
              ) : null}
            </div>

            <div className="flex flex-wrap gap-1.5 pt-1">
              {allMemberEntries.map((m) => {
                const checked = activeMemberIds.has(m.id);
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => toggleMember(m.id)}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                      checked
                        ? "border-slate-300 bg-white text-slate-900 shadow-2xs"
                        : "border-transparent bg-slate-200/70 text-slate-400 line-through"
                    }`}
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: m.color, opacity: checked ? 1 : 0.35 }}
                    />
                    <span className="max-w-[130px] truncate">{m.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="rounded-lg border bg-white/80 px-3 py-2 text-xs text-muted-foreground flex items-center justify-between">
            <span>Tổng đã chọn:</span>
            <span className="font-mono font-semibold text-slate-800">
              {stats.totalHours}h · {stats.totalDoneCards} task
            </span>
          </div>
        </div>
      </div>
    </Card>
  );
};

export const BoardAnalyticsPage: React.FC = () => {
  const { boardId } = useParams<{ boardId: string }>();
  const navigate = useNavigate();
  const { user: currentUser } = useAuth();

  const { data: board } = useQuery({
    queryKey: ["board", boardId],
    queryFn: () => boardsApi.getById(boardId!),
    enabled: !!boardId,
  });

  if (!boardId) return null;

  return (
    <div className="min-h-screen bg-linear-to-br from-slate-50 via-white to-emerald-50/60">
      <div className="container mx-auto max-w-6xl py-8 px-4 space-y-6">
        {/* Header */}
        <div>
          <Button variant="ghost" onClick={() => navigate(`/boards/${boardId}`)} className="-ml-3">
            <ArrowLeft className="mr-2 h-4 w-4" />
            Quay lại bảng
          </Button>
          <div className="mt-2 flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-100">
              <BarChart3 className="h-5 w-5 text-emerald-700" />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-slate-900">
                Thống kê tuần — {board?.name ?? "Board"}
              </h1>
              <p className="text-xs text-muted-foreground">
                Mỗi biểu đồ có bộ lọc tuần và thành viên riêng ở cột bên phải
              </p>
            </div>
          </div>
        </div>

        {/* Clear Rule Notice */}
        <div className="flex items-start gap-2.5 rounded-xl border border-blue-200/80 bg-blue-50/70 px-4 py-3 text-xs text-blue-900">
          <Info className="h-4 w-4 shrink-0 mt-0.5 text-blue-600" />
          <div>
            Số liệu chỉ tính các thẻ <strong>đã bấm Hoàn thành (Done)</strong>, ghi nhận theo{" "}
            <strong>thời điểm bấm Done thẻ</strong> và <strong>thời gian thực (Actual)</strong> đã log (không dùng Estimate). Nếu thẻ có nhiều người thực hiện, thời gian thực được chia đều giữa các thành viên.
          </div>
        </div>

        {/* Row 1: Bar Chart — Actual Hours per Day */}
        <WeeklyChartRow
          boardId={boardId}
          currentUserId={currentUser?.id}
          title="1. Tổng thời gian thực theo ngày trong tuần (giờ)"
          subtitle="Các task đã bấm Done (T2 → CN) — mỗi màu là một thành viên"
          renderChart={(stats) => (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={stats.dailyHoursRows} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="day" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                  <YAxis unit="h" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                  <Tooltip
                    formatter={(value: any, name: any) => {
                      const member = stats.activeMembers.find((m) => m.id === name);
                      return [`${value}h`, member?.name ?? name];
                    }}
                  />
                  {stats.activeMembers.map((m) => (
                    <Bar
                      key={m.id}
                      dataKey={m.id}
                      name={m.id}
                      stackId="hours"
                      fill={m.color}
                      radius={[2, 2, 0, 0]}
                    />
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        />

        {/* Row 2: Bar Chart — Done Tasks per Day */}
        <WeeklyChartRow
          boardId={boardId}
          currentUserId={currentUser?.id}
          title="2. Tổng số task đã Done theo ngày trong tuần"
          subtitle="Ghi nhận theo thời điểm bấm Done (T2 → CN) — mỗi màu là một thành viên"
          renderChart={(stats) => (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={stats.dailyTasksRows} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="day" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                  <Tooltip
                    formatter={(value: any, name: any) => {
                      const member = stats.activeMembers.find((m) => m.id === name);
                      return [`${value} task`, member?.name ?? name];
                    }}
                  />
                  {stats.activeMembers.map((m) => (
                    <Bar
                      key={m.id}
                      dataKey={m.id}
                      name={m.id}
                      stackId="tasks"
                      fill={m.color}
                      radius={[2, 2, 0, 0]}
                    />
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        />

        {/* Row 3: Pie Chart — % Contribution by Actual Hours */}
        <WeeklyChartRow
          boardId={boardId}
          currentUserId={currentUser?.id}
          title="3. Phần trăm đóng góp theo Giờ thực trong tuần"
          subtitle="Tỷ trọng thời gian thực các thẻ đã bấm Done theo từng thành viên"
          renderChart={(stats) =>
            stats.hoursPie.length === 0 ? (
              <div className="flex h-64 items-center justify-center text-sm text-muted-foreground">
                Chưa có giờ thực nào được log cho thẻ Done trong tuần này.
              </div>
            ) : (
              <div className="grid items-center gap-6 sm:grid-cols-2">
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={stats.hoursPie}
                        dataKey="value"
                        nameKey="name"
                        innerRadius={52}
                        outerRadius={90}
                        paddingAngle={2}
                      >
                        {stats.hoursPie.map((entry) => (
                          <Cell key={entry.id} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip formatter={(val: any) => [`${val}h`, "Thời gian thực"]} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="space-y-2.5">
                  {stats.hoursPie.map((item) => (
                    <div key={item.id} className="flex items-center justify-between gap-2 text-sm">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="h-3 w-3 rounded-full shrink-0"
                          style={{ backgroundColor: item.color }}
                        />
                        <span className="truncate font-medium">{item.name}</span>
                      </div>
                      <div className="shrink-0 font-mono text-xs text-slate-700">
                        {item.value}h <span className="text-muted-foreground">({item.pct}%)</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )
          }
        />

        {/* Row 4: Pie Chart — % Contribution by Done Tasks */}
        <WeeklyChartRow
          boardId={boardId}
          currentUserId={currentUser?.id}
          title="4. Phần trăm đóng góp theo Số Task trong tuần"
          subtitle="Tỷ trọng số thẻ đã bấm Done theo từng thành viên"
          renderChart={(stats) =>
            stats.tasksPie.length === 0 ? (
              <div className="flex h-64 items-center justify-center text-sm text-muted-foreground">
                Chưa có task nào được bấm Done trong tuần này.
              </div>
            ) : (
              <div className="grid items-center gap-6 sm:grid-cols-2">
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={stats.tasksPie}
                        dataKey="value"
                        nameKey="name"
                        innerRadius={52}
                        outerRadius={90}
                        paddingAngle={2}
                      >
                        {stats.tasksPie.map((entry) => (
                          <Cell key={entry.id} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip formatter={(val: any) => [`${val} task`, "Đã Done"]} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="space-y-2.5">
                  {stats.tasksPie.map((item) => (
                    <div key={item.id} className="flex items-center justify-between gap-2 text-sm">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="h-3 w-3 rounded-full shrink-0"
                          style={{ backgroundColor: item.color }}
                        />
                        <span className="truncate font-medium">{item.name}</span>
                      </div>
                      <div className="shrink-0 font-mono text-xs text-slate-700">
                        {item.value} task <span className="text-muted-foreground">({item.pct}%)</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )
          }
        />

        {/* Row 5: Topic Breakdown in Week */}
        <WeeklyChartRow
          boardId={boardId}
          currentUserId={currentUser?.id}
          title="5. Thời gian thực theo Chủ đề (Topic) trong tuần"
          subtitle="Xem chủ đề nào tốn nhiều thời gian thực nhất trong tuần"
          renderChart={(stats) =>
            stats.topicRows.length === 0 ? (
              <div className="flex h-64 items-center justify-center text-sm text-muted-foreground">
                Chưa có chủ đề hoặc dữ liệu thẻ Done trong tuần này.
              </div>
            ) : (
              <div className="space-y-4">
                <div className="h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={stats.topicRows}
                      layout="vertical"
                      margin={{ left: 8, right: 16, top: 4, bottom: 4 }}
                    >
                      <CartesianGrid horizontal={false} strokeDasharray="3 3" />
                      <XAxis type="number" unit="h" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                      <YAxis
                        type="category"
                        dataKey="name"
                        width={110}
                        tick={{ fontSize: 11 }}
                        tickLine={false}
                        axisLine={false}
                      />
                      <Tooltip formatter={(val: any) => [`${val}h`, "Thời gian thực"]} />
                      <Bar dataKey="hours" radius={[0, 4, 4, 0]}>
                        {stats.topicRows.map((t, idx) => (
                          <Cell key={t.id ?? `none-${idx}`} fill={t.color} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>

                <div className="overflow-x-auto rounded-lg border">
                  <table className="w-full text-sm">
                    <thead className="bg-slate-50 text-xs text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2 text-left font-medium">Chủ đề</th>
                        <th className="px-3 py-2 text-right font-medium">Task Done</th>
                        <th className="px-3 py-2 text-right font-medium">Giờ thực</th>
                        <th className="px-3 py-2 text-right font-medium">Tỷ trọng</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {stats.topicRows.map((t, idx) => (
                        <tr key={t.id ?? `none-${idx}`}>
                          <td className="px-3 py-2">
                            <div className="flex items-center gap-2">
                              <span
                                className="h-2.5 w-2.5 rounded-full shrink-0"
                                style={{ backgroundColor: t.color }}
                              />
                              <span className={t.id ? "font-medium" : "text-muted-foreground italic"}>
                                {t.name}
                              </span>
                            </div>
                          </td>
                          <td className="px-3 py-2 text-right font-mono">{t.tasks}</td>
                          <td className="px-3 py-2 text-right font-mono font-medium">{t.hours}h</td>
                          <td className="px-3 py-2 text-right font-mono text-muted-foreground">{t.pct}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )
          }
        />
      </div>
    </div>
  );
};
