import React, { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  BarChart3,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  FolderKanban,
  Info,
  SlidersHorizontal,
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

type MetricMode = "hours" | "tasks";
type MemberEntry = { id: string; name: string; color: string };
type PieItem = { id: string; name: string; color: string; value: number; pct: number };

type ComputedWeeklyStats = {
  activeMembers: MemberEntry[];
  activeTopics: MemberEntry[];
  dailyHoursRows: Array<Record<string, any>>;
  dailyTasksRows: Array<Record<string, any>>;
  dailyTopicHoursRows: Array<Record<string, string | number>>;
  dailyTopicTasksRows: Array<Record<string, string | number>>;
  hoursPie: PieItem[];
  tasksPie: PieItem[];
  topicHoursPie: PieItem[];
  topicTasksPie: PieItem[];
  totalHours: number;
  totalDoneCards: number;
};

function computeWeeklyStats(
  data: BoardWeeklyAnalyticsResponse | undefined,
  weekMonday: Date,
  activeMembers: MemberEntry[],
  activeMemberIds: Set<string>,
  activeTopicIds?: Set<string> | null,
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

  const dailyTopicHoursRows = dayDateStrings.map((ymd, i) => ({
    day: `${DAY_LABELS[i]} ${format(addDays(weekMonday, i), "dd/MM")}`,
    ymd,
  } as Record<string, string | number>));

  const dailyTopicTasksRows = dayDateStrings.map((ymd, i) => ({
    day: `${DAY_LABELS[i]} ${format(addDays(weekMonday, i), "dd/MM")}`,
    ymd,
  } as Record<string, string | number>));

  const memberHoursMap = new Map<string, number>();
  const memberTasksMap = new Map<string, number>();
  for (const m of activeMembers) {
    memberHoursMap.set(m.id, 0);
    memberTasksMap.set(m.id, 0);
  }

  const topicBuckets = new Map<
    string,
    { id: string; name: string; color: string; hours: number; tasks: number }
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

    const topicKey = card.topicId ?? "__no_topic__";
    if (activeTopicIds && !activeTopicIds.has(topicKey)) continue;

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

    let tBucket = topicBuckets.get(topicKey);
    if (!tBucket) {
      tBucket = {
        id: "__no_topic__",
        name: "Chưa gắn chủ đề",
        color: "#94A3B8",
        hours: 0,
        tasks: 0,
      };
      topicBuckets.set(topicKey, tBucket);
    }
    tBucket.hours += includedCardHours;
    tBucket.tasks += 1;

    if (dayIdx !== undefined) {
      const prevH = Number(dailyTopicHoursRows[dayIdx][topicKey] ?? 0);
      dailyTopicHoursRows[dayIdx][topicKey] = round2(prevH + includedCardHours);
      const prevT = Number(dailyTopicTasksRows[dayIdx][topicKey] ?? 0);
      dailyTopicTasksRows[dayIdx][topicKey] = prevT + 1;
    }
  }

  const totalMemberHours = Array.from(memberHoursMap.values()).reduce((s, v) => s + v, 0);
  const totalMemberTasks = Array.from(memberTasksMap.values()).reduce((s, v) => s + v, 0);

  const hoursPie: PieItem[] = activeMembers
    .map((m) => {
      const value = round2(memberHoursMap.get(m.id) ?? 0);
      const pct = totalMemberHours > 0 ? round2((value / totalMemberHours) * 100) : 0;
      return { id: m.id, name: m.name, color: m.color, value, pct };
    })
    .filter((x) => x.value > 0)
    .sort((a, b) => b.value - a.value);

  const tasksPie: PieItem[] = activeMembers
    .map((m) => {
      const value = memberTasksMap.get(m.id) ?? 0;
      const pct = totalMemberTasks > 0 ? round2((value / totalMemberTasks) * 100) : 0;
      return { id: m.id, name: m.name, color: m.color, value, pct };
    })
    .filter((x) => x.value > 0)
    .sort((a, b) => b.value - a.value);

  const topicValues = Array.from(topicBuckets.values());
  const totalTopicHours = topicValues.reduce((s, t) => s + t.hours, 0);
  const totalTopicTasks = topicValues.reduce((s, t) => s + t.tasks, 0);

  const topicHoursPie: PieItem[] = topicValues
    .map((t) => ({
      id: t.id,
      name: t.name,
      color: t.color,
      value: round2(t.hours),
      pct: totalTopicHours > 0 ? round2((t.hours / totalTopicHours) * 100) : 0,
    }))
    .filter((x) => x.value > 0)
    .sort((a, b) => b.value - a.value);

  const topicTasksPie: PieItem[] = topicValues
    .map((t) => ({
      id: t.id,
      name: t.name,
      color: t.color,
      value: t.tasks,
      pct: totalTopicTasks > 0 ? round2((t.tasks / totalTopicTasks) * 100) : 0,
    }))
    .filter((x) => x.value > 0)
    .sort((a, b) => b.value - a.value);

  const activeTopics: MemberEntry[] = topicValues
    .filter((t) => t.hours > 0 || t.tasks > 0)
    .sort((a, b) => b.hours - a.hours || b.tasks - a.tasks)
    .map((t) => ({ id: t.id, name: t.name, color: t.color }));

  for (const t of activeTopics) {
    for (let i = 0; i < 7; i++) {
      if (dailyTopicHoursRows[i][t.id] === undefined) dailyTopicHoursRows[i][t.id] = 0;
      if (dailyTopicTasksRows[i][t.id] === undefined) dailyTopicTasksRows[i][t.id] = 0;
    }
  }

  return {
    activeMembers,
    activeTopics,
    dailyHoursRows,
    dailyTasksRows,
    dailyTopicHoursRows,
    dailyTopicTasksRows,
    hoursPie,
    tasksPie,
    topicHoursPie,
    topicTasksPie,
    totalHours: round2(totalHours),
    totalDoneCards,
  };
}

interface SolidPieViewProps {
  items: PieItem[];
  metric: MetricMode;
  emptyText: string;
}

const SolidPieView: React.FC<SolidPieViewProps> = ({ items, metric, emptyText }) => {
  if (items.length === 0) {
    return (
      <div className="flex h-80 items-center justify-center text-sm text-muted-foreground">
        {emptyText}
      </div>
    );
  }

  const unitLabel = metric === "hours" ? "h" : " task";

  return (
    <div className="grid items-center gap-4 sm:grid-cols-12">
      <div className="sm:col-span-7 h-[340px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={items}
              dataKey="value"
              nameKey="name"
              cx="50%"
              cy="50%"
              innerRadius={0}
              outerRadius={132}
              stroke="#FFFFFF"
              strokeWidth={2}
            >
              {items.map((entry) => (
                <Cell key={entry.id} fill={entry.color} />
              ))}
            </Pie>
            <Tooltip
              formatter={(val: any, name: any, item: any) => [
                `${val}${unitLabel} (${item?.payload?.pct ?? 0}%)`,
                item?.payload?.name ?? name,
              ]}
            />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <div className="sm:col-span-5 space-y-2 max-w-[230px] w-full sm:-ml-2">
        {items.map((item) => (
          <div
            key={item.id}
            className="flex items-center justify-between gap-2 rounded-lg border bg-slate-50/70 px-2.5 py-1.5 text-xs"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span
                className="h-3 w-3 rounded-full shrink-0"
                style={{ backgroundColor: item.color }}
              />
              <span className="truncate font-medium">{item.name}</span>
            </div>
            <div className="shrink-0 font-mono text-xs text-slate-800">
              <span className="font-semibold">
                {item.value}
                {unitLabel}
              </span>{" "}
              <span className="text-muted-foreground">({item.pct}%)</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

interface WeeklyChartRowProps {
  boardId: string;
  currentUserId?: string;
  showTopicFilter?: boolean;
  title: (metric: MetricMode) => string;
  subtitle: (metric: MetricMode) => string;
  renderChart: (stats: ComputedWeeklyStats, metric: MetricMode) => React.ReactNode;
}

const WeeklyChartRow: React.FC<WeeklyChartRowProps> = ({
  boardId,
  currentUserId,
  showTopicFilter = false,
  title,
  subtitle,
  renderChart,
}) => {
  const currentMonday = useMemo(() => getMonday(new Date()), []);
  const [weekMonday, setWeekMonday] = useState<Date>(() => currentMonday);
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[] | null>(null);
  const [selectedTopicIds, setSelectedTopicIds] = useState<string[] | null>(null);
  const [metric, setMetric] = useState<MetricMode>("hours");

  const weekStartStr = toYmdLocal(weekMonday);
  const weekSunday = useMemo(() => addDays(weekMonday, 6), [weekMonday]);
  const isCurrentWeek = weekStartStr === toYmdLocal(currentMonday);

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

  const allTopicEntries = useMemo(() => {
    const topics = weeklyQuery.data?.topics ?? [];
    const entries: MemberEntry[] = topics.map((t) => ({
      id: t.id,
      name: t.name,
      color: t.color || "#64748B",
    }));
    const hasNoTopic = (weeklyQuery.data?.doneCards ?? []).some((c) => !c.topicId);
    if (hasNoTopic) {
      entries.push({ id: "__no_topic__", name: "Chưa gắn chủ đề", color: "#94A3B8" });
    }
    return entries;
  }, [weeklyQuery.data]);

  const activeTopicIds = useMemo(() => {
    if (!showTopicFilter || selectedTopicIds === null) return null;
    return new Set(selectedTopicIds);
  }, [showTopicFilter, selectedTopicIds]);

  const isAllTopicsSelected =
    selectedTopicIds === null ||
    (activeTopicIds !== null && activeTopicIds.size === allTopicEntries.length);

  const toggleTopic = (id: string) => {
    const currentSet =
      selectedTopicIds === null
        ? new Set(allTopicEntries.map((t) => t.id))
        : new Set(selectedTopicIds);
    if (currentSet.has(id)) currentSet.delete(id);
    else currentSet.add(id);

    if (currentSet.size === allTopicEntries.length) {
      setSelectedTopicIds(null);
    } else {
      setSelectedTopicIds(Array.from(currentSet));
    }
  };

  const stats = useMemo(
    () =>
      computeWeeklyStats(
        weeklyQuery.data,
        weekMonday,
        activeMembers,
        activeMemberIds,
        activeTopicIds,
      ),
    [weeklyQuery.data, weekMonday, activeMembers, activeMemberIds, activeTopicIds],
  );

  return (
    <Card className="overflow-hidden">
      <div className="grid lg:grid-cols-12">
        {/* Left: Chart area */}
        <div className="lg:col-span-8 p-6">
          <CardHeader className="p-0 pb-4">
            <CardTitle className="text-base">{title(metric)}</CardTitle>
            <div className="text-xs text-muted-foreground">{subtitle(metric)}</div>
          </CardHeader>
          <CardContent className="p-0">
            {weeklyQuery.isLoading ? (
              <div className="flex h-80 items-center justify-center text-sm text-muted-foreground">
                Đang tải dữ liệu...
              </div>
            ) : weeklyQuery.isError ? (
              <div className="flex h-80 items-center justify-center text-sm text-red-600">
                Không thể tải dữ liệu biểu đồ.
              </div>
            ) : (
              renderChart(stats, metric)
            )}
          </CardContent>
        </div>

        {/* Right: Per-chart Settings Panel */}
        <div className="lg:col-span-4 border-t lg:border-t-0 lg:border-l bg-slate-50/70 p-5 space-y-5">
          {/* Metric toggle (Hours / Tasks) */}
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-600">
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>Hiển thị theo</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <Button
                type="button"
                size="sm"
                variant={metric === "hours" ? "default" : "outline"}
                className="h-8 text-xs"
                onClick={() => setMetric("hours")}
              >
                Theo Giờ
              </Button>
              <Button
                type="button"
                size="sm"
                variant={metric === "tasks" ? "default" : "outline"}
                className="h-8 text-xs"
                onClick={() => setMetric("tasks")}
              >
                Theo Task
              </Button>
            </div>
          </div>

          {/* Week selector */}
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

          {/* Member selector */}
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
                className="h-7 text-xs"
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
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition ${checked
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

          {/* Topic selector (for topic charts) */}
          {showTopicFilter && allTopicEntries.length > 0 ? (
            <div className="space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-600">
                <FolderKanban className="h-3.5 w-3.5" />
                <span>Chủ đề</span>
              </div>

              <div className="flex flex-wrap gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant={isAllTopicsSelected ? "default" : "outline"}
                  className="h-7 text-xs"
                  onClick={() => setSelectedTopicIds(null)}
                >
                  Tất cả
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={!isAllTopicsSelected && selectedTopicIds?.length === 0 ? "default" : "outline"}
                  className="h-7 text-xs"
                  onClick={() => setSelectedTopicIds([])}
                >
                  Bỏ chọn
                </Button>
              </div>

              <div className="flex flex-wrap gap-1.5 pt-1 max-h-36 overflow-y-auto">
                {allTopicEntries.map((t) => {
                  const checked = activeTopicIds === null || activeTopicIds.has(t.id);
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => toggleTopic(t.id)}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                        checked
                          ? "border-slate-300 bg-white text-slate-900 shadow-2xs"
                          : "border-transparent bg-slate-200/70 text-slate-400 line-through"
                      }`}
                    >
                      <span
                        className="h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: t.color, opacity: checked ? 1 : 0.35 }}
                      />
                      <span className="max-w-[130px] truncate">{t.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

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
                Mỗi biểu đồ có bộ lọc đơn vị (Giờ/Task), tuần và thành viên riêng ở cột bên phải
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

        {/* Row 1: Combined Weekly Bar Chart (Hours or Tasks) */}
        <WeeklyChartRow
          boardId={boardId}
          currentUserId={currentUser?.id}
          title={(metric) =>
            metric === "hours"
              ? "1. Tổng thời gian thực theo ngày trong tuần (giờ)"
              : "1. Tổng số task đã Done theo ngày trong tuần"
          }
          subtitle={(metric) =>
            metric === "hours"
              ? "7 ngày trong tuần (T2 → CN) — mỗi màu là một thành viên"
              : "Ghi nhận theo thời điểm bấm Done (T2 → CN) — mỗi màu là một thành viên"
          }
          renderChart={(stats, metric) => {
            const isHours = metric === "hours";
            const data = isHours ? stats.dailyHoursRows : stats.dailyTasksRows;
            return (
              <div className="h-96 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data} margin={{ top: 12, right: 12, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="day" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                    <YAxis
                      unit={isHours ? "h" : undefined}
                      allowDecimals={isHours}
                      tick={{ fontSize: 11 }}
                      tickLine={false}
                      axisLine={false}
                    />
                    <Tooltip
                      formatter={(value: any, name: any) => {
                        const member = stats.activeMembers.find((m) => m.id === name);
                        return [isHours ? `${value}h` : `${value} task`, member?.name ?? name];
                      }}
                    />
                    {stats.activeMembers.map((m) => (
                      <Bar
                        key={m.id}
                        dataKey={m.id}
                        name={m.id}
                        stackId="weekly"
                        barSize={32}
                        fill={m.color}
                        radius={[2, 2, 0, 0]}
                      />
                    ))}
                  </BarChart>
                </ResponsiveContainer>
              </div>
            );
          }}
        />

        {/* Row 2: Combined Member Contribution Solid Pie Chart (Hours or Tasks) */}
        <WeeklyChartRow
          boardId={boardId}
          currentUserId={currentUser?.id}
          title={(metric) =>
            metric === "hours"
              ? "2. Phần trăm đóng góp theo thành viên (Giờ thực)"
              : "2. Phần trăm đóng góp theo thành viên (Số Task)"
          }
          subtitle={(metric) =>
            metric === "hours"
              ? "Tỷ trọng thời gian thực các thẻ đã bấm Done trong tuần"
              : "Tỷ trọng số thẻ đã bấm Done trong tuần theo từng thành viên"
          }
          renderChart={(stats, metric) => (
            <SolidPieView
              items={metric === "hours" ? stats.hoursPie : stats.tasksPie}
              metric={metric}
              emptyText={
                metric === "hours"
                  ? "Chưa có giờ thực nào được log cho thẻ Done trong tuần này."
                  : "Chưa có task nào được bấm Done trong tuần này."
              }
            />
          )}
        />

        {/* Row 3: Combined Weekly Topic Bar Chart (Hours or Tasks) */}
        <WeeklyChartRow
          boardId={boardId}
          currentUserId={currentUser?.id}
          showTopicFilter
          title={(metric) =>
            metric === "hours"
              ? "3. Thời gian thực theo Chủ đề mỗi ngày (giờ)"
              : "3. Số task đã Done theo Chủ đề mỗi ngày"
          }
          subtitle={(metric) =>
            metric === "hours"
              ? "7 ngày trong tuần (T2 → CN) — mỗi màu là một chủ đề"
              : "Ghi nhận theo thời điểm bấm Done (T2 → CN) — mỗi màu là một chủ đề"
          }
          renderChart={(stats, metric) => {
            const isHours = metric === "hours";
            const data = isHours ? stats.dailyTopicHoursRows : stats.dailyTopicTasksRows;
            return (
              <div className="space-y-3">
                <div className="h-96 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data} margin={{ top: 12, right: 12, left: -12, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="day" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                      <YAxis
                        unit={isHours ? "h" : undefined}
                        allowDecimals={isHours}
                        tick={{ fontSize: 11 }}
                        tickLine={false}
                        axisLine={false}
                      />
                      <Tooltip
                        formatter={(value, name) => {
                          const topic = stats.activeTopics.find((t) => t.id === name);
                          return [isHours ? `${value}h` : `${value} task`, topic?.name ?? String(name)];
                        }}
                      />
                      {stats.activeTopics.map((t) => (
                        <Bar
                          key={t.id}
                          dataKey={t.id}
                          name={t.id}
                          stackId="weekly-topic"
                          barSize={32}
                          fill={t.color}
                          radius={[2, 2, 0, 0]}
                        />
                      ))}
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                {stats.activeTopics.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {stats.activeTopics.map((t) => (
                      <div
                        key={t.id}
                        className="inline-flex items-center gap-1.5 rounded-full border bg-slate-50 px-2.5 py-0.5 text-xs text-slate-700"
                      >
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: t.color }}
                        />
                        <span className="font-medium">{t.name}</span>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            );
          }}
        />

        {/* Row 4: Topic Contribution Solid Pie Chart (Hours or Tasks) */}
        <WeeklyChartRow
          boardId={boardId}
          currentUserId={currentUser?.id}
          showTopicFilter
          title={(metric) =>
            metric === "hours"
              ? "4. Tỷ trọng theo Chủ đề trong tuần (Giờ thực)"
              : "4. Tỷ trọng theo Chủ đề trong tuần (Số Task)"
          }
          subtitle={(metric) =>
            metric === "hours"
              ? "Xem chủ đề nào chiếm bao nhiêu phần trăm thời gian thực trong tuần"
              : "Xem chủ đề nào chiếm bao nhiêu phần trăm số task đã Done trong tuần"
          }
          renderChart={(stats, metric) => (
            <SolidPieView
              items={metric === "hours" ? stats.topicHoursPie : stats.topicTasksPie}
              metric={metric}
              emptyText="Chưa có dữ liệu chủ đề cho thẻ Done trong tuần này."
            />
          )}
        />
      </div>
    </div>
  );
};
