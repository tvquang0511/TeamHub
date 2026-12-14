import React, { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  BarChart3,
  ChevronLeft,
  ChevronRight,
  Clock,
  CheckCircle2,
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
import { analyticsApi } from "../../../api/analytics.api";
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

export const BoardAnalyticsPage: React.FC = () => {
  const { boardId } = useParams<{ boardId: string }>();
  const navigate = useNavigate();
  const { user: currentUser } = useAuth();

  const currentMonday = useMemo(() => getMonday(new Date()), []);
  const [weekMonday, setWeekMonday] = useState<Date>(() => currentMonday);
  // null means "All members selected"
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[] | null>(null);

  const weekStartStr = toYmdLocal(weekMonday);
  const weekSunday = useMemo(() => addDays(weekMonday, 6), [weekMonday]);
  const isCurrentWeek = weekStartStr === toYmdLocal(currentMonday);

  const { data: board } = useQuery({
    queryKey: ["board", boardId],
    queryFn: () => boardsApi.getById(boardId!),
    enabled: !!boardId,
  });

  const weeklyQuery = useQuery({
    queryKey: ["board", boardId, "analytics", "weekly", weekStartStr],
    queryFn: () => analyticsApi.getBoardWeeklyAnalytics(boardId!, { weekStart: weekStartStr }),
    enabled: !!boardId,
  });

  // Build list of displayable members (with stable colors) + optional Unassigned bucket
  const allMemberEntries = useMemo(() => {
    const members = weeklyQuery.data?.members ?? [];
    const entries = members.map((m, idx) => ({
      id: m.id,
      name: m.displayName || m.email,
      color: MEMBER_PALETTE[idx % MEMBER_PALETTE.length],
    }));

    const hasUnassigned = (weeklyQuery.data?.doneCards ?? []).some((c) => c.assigneeIds.length === 0);
    if (hasUnassigned) {
      entries.push({
        id: UNASSIGNED_ID,
        name: "Chưa giao",
        color: UNASSIGNED_COLOR,
      });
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
    !!currentUser?.id &&
    selectedMemberIds !== null &&
    selectedMemberIds.length === 1 &&
    selectedMemberIds[0] === currentUser.id;

  const toggleMember = (id: string) => {
    const next = new Set(activeMemberIds);
    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    if (next.size === allMemberEntries.length) {
      setSelectedMemberIds(null);
    } else {
      setSelectedMemberIds(Array.from(next));
    }
  };

  // Core client-side aggregation (instant on member filter changes)
  const stats = useMemo(() => {
    const doneCards = weeklyQuery.data?.doneCards ?? [];
    const boardTopics = weeklyQuery.data?.topics ?? [];

    // 7 day buckets (index 0 = Mon ... 6 = Sun)
    const dayDateStrings = Array.from({ length: 7 }, (_, i) => toYmdLocal(addDays(weekMonday, i)));
    const dayIndexByYmd = new Map<string, number>(dayDateStrings.map((d, i) => [d, i]));

    const dailyHoursRows = dayDateStrings.map((ymd, i) => {
      const row: Record<string, any> = {
        day: `${DAY_LABELS[i]} ${format(addDays(weekMonday, i), "dd/MM")}`,
        shortDay: DAY_LABELS[i],
        ymd,
      };
      for (const m of activeMembers) row[m.id] = 0;
      return row;
    });

    const dailyTasksRows = dayDateStrings.map((ymd, i) => {
      const row: Record<string, any> = {
        day: `${DAY_LABELS[i]} ${format(addDays(weekMonday, i), "dd/MM")}`,
        shortDay: DAY_LABELS[i],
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

      // Split actual logged hours evenly across all assignees of the card so totals stay consistent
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

    const topTopic = topicRows.find((t) => t.id !== null && t.hours > 0) ?? null;

    return {
      dailyHoursRows,
      dailyTasksRows,
      hoursPie,
      tasksPie,
      topicRows,
      topTopic,
      totalHours: round2(totalHours),
      totalDoneCards,
    };
  }, [weeklyQuery.data, weekMonday, activeMembers, activeMemberIds]);

  if (weeklyQuery.isError) {
    return (
      <div className="container mx-auto max-w-6xl py-8 px-4">
        <Button variant="ghost" onClick={() => navigate(`/boards/${boardId}`)}>
          <ArrowLeft className="mr-2 h-4 w-4" />
          Quay lại bảng
        </Button>
        <div className="mt-6 rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-700">
          Bạn không có quyền xem thống kê hoặc dữ liệu chưa sẵn sàng.
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-linear-to-br from-slate-50 via-white to-emerald-50/60">
      <div className="container mx-auto max-w-6xl py-8 px-4 space-y-6">
        {/* Top Header + Week Picker */}
        <div className="flex flex-wrap items-center justify-between gap-4">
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
                  Theo dõi thời gian thực và sản lượng task hoàn thành trong tuần
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className="bg-white"
              onClick={() => setWeekMonday((prev) => addDays(prev, -7))}
            >
              <ChevronLeft className="h-4 w-4 mr-1" />
              Tuần trước
            </Button>
            <div className="rounded-lg border bg-white px-3 py-1.5 text-sm font-medium text-slate-800 shadow-2xs">
              {format(weekMonday, "dd/MM")} – {format(weekSunday, "dd/MM/yyyy")}
            </div>
            <Button
              variant="outline"
              size="sm"
              className="bg-white"
              disabled={isCurrentWeek}
              onClick={() => setWeekMonday((prev) => addDays(prev, 7))}
            >
              Tuần sau
              <ChevronRight className="h-4 w-4 ml-1" />
            </Button>
            {!isCurrentWeek ? (
              <Button variant="secondary" size="sm" onClick={() => setWeekMonday(currentMonday)}>
                Tuần này
              </Button>
            ) : null}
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

        {/* Member Filter Bar */}
        <Card>
          <CardContent className="pt-4 pb-4">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground mr-2">
                <Users className="h-4 w-4" />
                <span>Thành viên:</span>
              </div>
              <Button
                size="sm"
                variant={isAllSelected ? "default" : "outline"}
                className="h-7 text-xs"
                onClick={() => setSelectedMemberIds(null)}
              >
                Tất cả (All)
              </Button>
              {currentUser?.id && allMemberEntries.some((m) => m.id === currentUser.id) ? (
                <Button
                  size="sm"
                  variant={isOnlyMeSelected ? "default" : "outline"}
                  className="h-7 text-xs"
                  onClick={() => setSelectedMemberIds([currentUser.id])}
                >
                  Chỉ mình tôi
                </Button>
              ) : null}

              <div className="h-4 w-px bg-border mx-1" />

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
                        : "border-transparent bg-slate-100 text-slate-400 line-through"
                    }`}
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: m.color, opacity: checked ? 1 : 0.35 }}
                    />
                    <span>{m.name}</span>
                  </button>
                );
              })}
            </div>
          </CardContent>
        </Card>

        {weeklyQuery.isLoading ? (
          <div className="rounded-xl border bg-white p-10 text-center text-sm text-muted-foreground">
            Đang tải dữ liệu thống kê tuần...
          </div>
        ) : (
          <>
            {/* KPI Summary Row */}
            <div className="grid gap-4 md:grid-cols-3">
              <Card>
                <CardContent className="pt-5">
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>Tổng thời gian thực (Done)</span>
                    <Clock className="h-4 w-4 text-blue-600" />
                  </div>
                  <div className="mt-2 text-3xl font-bold text-slate-900">{stats.totalHours}h</div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    Trong tuần {format(weekMonday, "dd/MM")} – {format(weekSunday, "dd/MM")}
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardContent className="pt-5">
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>Tổng task đã hoàn thành</span>
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  </div>
                  <div className="mt-2 text-3xl font-bold text-slate-900">{stats.totalDoneCards}</div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    Tính theo thời điểm bấm Done
                  </div>
                </CardContent>
              </Card>

              <Card className="border-emerald-200/80 bg-emerald-50/40">
                <CardContent className="pt-5">
                  <div className="text-xs font-medium text-emerald-800">
                    Chủ đề tốn nhiều thời gian nhất
                  </div>
                  <div className="mt-2 flex items-center gap-2 text-xl font-bold text-emerald-950">
                    {stats.topTopic ? (
                      <>
                        <span
                          className="h-3 w-3 rounded-full shrink-0"
                          style={{ backgroundColor: stats.topTopic.color }}
                        />
                        <span className="truncate">{stats.topTopic.name}</span>
                      </>
                    ) : (
                      <span className="text-sm font-normal text-muted-foreground">
                        Chưa có dữ liệu trong tuần
                      </span>
                    )}
                  </div>
                  {stats.topTopic ? (
                    <div className="mt-1 text-xs text-emerald-800">
                      {stats.topTopic.hours}h ({stats.topTopic.pct}% tổng thời gian)
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            </div>

            {/* 2 Bar Charts: Weekly Hours & Weekly Done Tasks (7 days, stacked by member) */}
            <div className="grid gap-6 lg:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Tổng thời gian thực theo ngày (giờ)</CardTitle>
                  <div className="text-xs text-muted-foreground">
                    7 ngày trong tuần — mỗi màu là một thành viên
                  </div>
                </CardHeader>
                <CardContent>
                  <div className="h-72 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={stats.dailyHoursRows} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} />
                        <XAxis dataKey="day" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                        <YAxis unit="h" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                        <Tooltip
                          formatter={(value: any, name: any) => {
                            const member = activeMembers.find((m) => m.id === name);
                            return [`${value}h`, member?.name ?? name];
                          }}
                        />
                        {activeMembers.map((m) => (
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
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Tổng số task đã Done theo ngày</CardTitle>
                  <div className="text-xs text-muted-foreground">
                    7 ngày trong tuần — ghi nhận theo thời điểm bấm Done
                  </div>
                </CardHeader>
                <CardContent>
                  <div className="h-72 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={stats.dailyTasksRows} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} />
                        <XAxis dataKey="day" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                        <Tooltip
                          formatter={(value: any, name: any) => {
                            const member = activeMembers.find((m) => m.id === name);
                            return [`${value} task`, member?.name ?? name];
                          }}
                        />
                        {activeMembers.map((m) => (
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
                </CardContent>
              </Card>
            </div>

            {/* 2 Pie Charts: Contribution % by Hours & by Tasks */}
            <div className="grid gap-6 lg:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">% Đóng góp theo Giờ thực trong tuần</CardTitle>
                  <div className="text-xs text-muted-foreground">
                    Tỷ trọng thời gian thực các thẻ đã bấm Done
                  </div>
                </CardHeader>
                <CardContent>
                  {stats.hoursPie.length === 0 ? (
                    <div className="py-12 text-center text-sm text-muted-foreground">
                      Chưa có giờ thực nào được log cho thẻ Done trong tuần này.
                    </div>
                  ) : (
                    <div className="grid items-center gap-4 sm:grid-cols-2">
                      <div className="h-56 w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <PieChart>
                            <Pie
                              data={stats.hoursPie}
                              dataKey="value"
                              nameKey="name"
                              innerRadius={48}
                              outerRadius={82}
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
                      <div className="space-y-2">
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
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">% Đóng góp theo Số Task trong tuần</CardTitle>
                  <div className="text-xs text-muted-foreground">
                    Tỷ trọng số thẻ đã bấm Done theo từng thành viên
                  </div>
                </CardHeader>
                <CardContent>
                  {stats.tasksPie.length === 0 ? (
                    <div className="py-12 text-center text-sm text-muted-foreground">
                      Chưa có task nào được bấm Done trong tuần này.
                    </div>
                  ) : (
                    <div className="grid items-center gap-4 sm:grid-cols-2">
                      <div className="h-56 w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <PieChart>
                            <Pie
                              data={stats.tasksPie}
                              dataKey="value"
                              nameKey="name"
                              innerRadius={48}
                              outerRadius={82}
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
                      <div className="space-y-2">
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
                  )}
                </CardContent>
              </Card>
            </div>

            {/* Topic Breakdown synced with selected week & members */}
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Thời gian thực theo Chủ đề (Topic) trong tuần</CardTitle>
                <div className="text-xs text-muted-foreground">
                  Đồng bộ theo tuần và danh sách thành viên đang chọn
                </div>
              </CardHeader>
              <CardContent>
                {stats.topicRows.length === 0 ? (
                  <div className="text-sm text-muted-foreground">
                    Chưa có chủ đề hoặc dữ liệu thẻ Done trong tuần này.
                  </div>
                ) : (
                  <div className="grid gap-6 lg:grid-cols-2">
                    <div className="h-64 w-full">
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
                )}
              </CardContent>
            </Card>
          </>
        )}
      </div>
    </div>
  );
};
