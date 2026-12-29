import React, { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { addDays, format, isSameDay, startOfDay } from "date-fns";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Calendar as CalendarIcon,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Layers,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";

import { cardsApi } from "../../../api/cards.api";
import type { BoardDetail, Card } from "../../../types/api";
import { Button } from "../../../components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../../components/ui/select";
import { getToastErrorMessage } from "../../../lib/apiError";

interface BoardTimelineViewProps {
  board: BoardDetail;
  onCardClick: (cardId: string) => void;
  canWrite?: boolean;
}

type ZoomMode = "2weeks" | "month";
type GroupByMode = "list" | "topic" | "member";

interface CardWithMeta {
  card: Card;
  listId: string;
  listName: string;
}

const DAY_SHORT_VI = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];

export const BoardTimelineView: React.FC<BoardTimelineViewProps> = ({
  board,
  onCardClick,
  canWrite = true,
}) => {
  const queryClient = useQueryClient();
  const [anchorDate, setAnchorDate] = useState<Date>(() => startOfDay(new Date()));
  const [zoom, setZoom] = useState<ZoomMode>("2weeks");
  const [groupBy, setGroupBy] = useState<GroupByMode>("list");
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [showUnscheduled, setShowUnscheduled] = useState(false);

  const dayCount = zoom === "2weeks" ? 14 : 30;
  const colWidthPx = zoom === "2weeks" ? 64 : 42;
  const gridWidthPx = dayCount * colWidthPx;

  const timelineDays = useMemo(() => {
    const startOffset = zoom === "2weeks" ? -3 : -5;
    const first = addDays(anchorDate, startOffset);
    return Array.from({ length: dayCount }, (_, i) => addDays(first, i));
  }, [anchorDate, dayCount, zoom]);

  const windowStartMs = timelineDays[0].getTime();
  const windowEndMs = addDays(timelineDays[timelineDays.length - 1], 1).getTime();
  const totalMs = windowEndMs - windowStartMs;

  const todayIdx = useMemo(() => {
    const today = startOfDay(new Date());
    return timelineDays.findIndex((d) => isSameDay(d, today));
  }, [timelineDays]);

  const rescheduleMutation = useMutation({
    mutationFn: ({ cardId, dueAt }: { cardId: string; dueAt: string | null }) =>
      cardsApi.setDueDate(cardId, dueAt),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["board", board.id, "detail"] });
      toast.success("Đã cập nhật hạn chót");
    },
    onError: (err) => toast.error(getToastErrorMessage(err, "Không thể đổi hạn chót")),
  });

  const shiftDueDays = (card: Card, deltaDays: number) => {
    if (!card.dueAt || !canWrite) return;
    const next = addDays(new Date(card.dueAt), deltaDays);
    rescheduleMutation.mutate({ cardId: card.id, dueAt: next.toISOString() });
  };

  const sortedLists = useMemo(
    () => [...board.lists].sort((a, b) => a.position - b.position),
    [board.lists],
  );

  const { scheduled, unscheduled } = useMemo(() => {
    const sched: CardWithMeta[] = [];
    const unsched: CardWithMeta[] = [];
    for (const list of sortedLists) {
      for (const card of list.cards) {
        const item = { card, listId: list.id, listName: list.name };
        if (card.dueAt) sched.push(item);
        else unsched.push(item);
      }
    }
    return { scheduled: sched, unscheduled: unsched };
  }, [sortedLists]);

  const groups = useMemo(() => {
    const map = new Map<string, { key: string; label: string; color?: string; items: CardWithMeta[] }>();

    if (groupBy === "list") {
      for (const list of sortedLists) {
        map.set(list.id, { key: list.id, label: list.name, items: [] });
      }
      for (const item of scheduled) {
        map.get(item.listId)?.items.push(item);
      }
    } else if (groupBy === "topic") {
      for (const item of scheduled) {
        const key = item.card.topic?.id ?? "__no_topic__";
        const label = item.card.topic?.name ?? "Chưa gắn chủ đề";
        const color = item.card.topic?.color ?? "#94A3B8";
        if (!map.has(key)) map.set(key, { key, label, color, items: [] });
        map.get(key)!.items.push(item);
      }
    } else {
      for (const item of scheduled) {
        const assignees = item.card.assignees ?? [];
        if (assignees.length === 0) {
          if (!map.has("__unassigned__")) {
            map.set("__unassigned__", { key: "__unassigned__", label: "Chưa giao", color: "#94A3B8", items: [] });
          }
          map.get("__unassigned__")!.items.push(item);
        } else {
          for (const u of assignees) {
            if (!map.has(u.id)) {
              map.set(u.id, { key: u.id, label: u.displayName || u.email, color: "#2563EB", items: [] });
            }
            map.get(u.id)!.items.push(item);
          }
        }
      }
    }

    return Array.from(map.values()).filter((g) => g.items.length > 0 || groupBy === "list");
  }, [groupBy, scheduled, sortedLists]);

  const getBarMetrics = (card: Card) => {
    const dueMs = new Date(card.dueAt!).getTime();
    const dueDayStart = startOfDay(new Date(card.dueAt!)).getTime();
    const createdDayStart = startOfDay(new Date(card.createdAt)).getTime();
    // Honest bar: at most 3 days leading up to dueAt (or createdAt if newer)
    const threeDaysBefore = addDays(new Date(dueDayStart), -2).getTime();
    const startMs = Math.min(dueDayStart, Math.max(createdDayStart, threeDaysBefore));
    const endMs = addDays(new Date(dueDayStart), 1).getTime();

    if (endMs <= windowStartMs) {
      return { outOfRange: "before" as const, dueDate: new Date(dueMs) };
    }
    if (startMs >= windowEndMs) {
      return { outOfRange: "after" as const, dueDate: new Date(dueMs) };
    }

    const clampedStart = Math.max(startMs, windowStartMs);
    const clampedEnd = Math.min(endMs, windowEndMs);
    const leftPct = ((clampedStart - windowStartMs) / totalMs) * 100;
    const widthPct = Math.max(100 / dayCount, ((clampedEnd - clampedStart) / totalMs) * 100);

    return {
      outOfRange: null,
      left: `${leftPct.toFixed(2)}%`,
      width: `${Math.min(100 - leftPct, widthPct).toFixed(2)}%`,
      dueDate: new Date(dueMs),
    };
  };

  const stepDays = zoom === "2weeks" ? 7 : 14;

  return (
    <div className="flex flex-col h-full bg-white dark:bg-zinc-950 rounded-lg border border-zinc-200/90 dark:border-zinc-800 shadow-xs overflow-hidden m-1 sm:m-2">
      {/* Controls Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between border-b border-zinc-200 dark:border-zinc-800 px-3 sm:px-4 py-2.5 bg-white dark:bg-zinc-950 gap-2 shrink-0">
        <div className="flex items-center gap-2 flex-wrap">
          <CalendarIcon className="h-4 w-4 text-zinc-500 shrink-0" />
          <h2 className="text-sm font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">Timeline</h2>
          <span className="text-xs text-zinc-500 tabular-nums">
            {format(timelineDays[0], "dd/MM")} – {format(timelineDays[timelineDays.length - 1], "dd/MM/yyyy")}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Group by */}
          <div className="flex items-center gap-1.5 text-xs">
            <Layers className="h-3.5 w-3.5 text-zinc-400" />
            <Select value={groupBy} onValueChange={(v) => setGroupBy(v as GroupByMode)}>
              <SelectTrigger className="h-7 w-36 text-xs bg-white border-zinc-200 shadow-none">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="list">Theo Cột (List)</SelectItem>
                <SelectItem value="topic">Theo Chủ đề</SelectItem>
                <SelectItem value="member">Theo Thành viên</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Zoom */}
          <div className="flex items-center gap-0.5 bg-zinc-100 dark:bg-zinc-900 p-0.5 rounded-md text-xs">
            <button
              type="button"
              onClick={() => setZoom("2weeks")}
              className={`px-2.5 py-1 rounded-[5px] transition-colors ${
                zoom === "2weeks" ? "bg-white dark:bg-zinc-800 text-zinc-900 font-medium shadow-2xs" : "text-zinc-500 hover:text-zinc-900"
              }`}
            >
              2 Tuần
            </button>
            <button
              type="button"
              onClick={() => setZoom("month")}
              className={`px-2.5 py-1 rounded-[5px] transition-colors ${
                zoom === "month" ? "bg-white dark:bg-zinc-800 text-zinc-900 font-medium shadow-2xs" : "text-zinc-500 hover:text-zinc-900"
              }`}
            >
              1 Tháng
            </button>
          </div>

          {/* Navigation */}
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setAnchorDate(startOfDay(new Date()))}
              className="h-7 text-xs border-zinc-200 shadow-none"
            >
              Hôm nay
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={() => setAnchorDate((d) => addDays(d, -stepDays))}
              className="h-7 w-7 border-zinc-200 shadow-none"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={() => setAnchorDate((d) => addDays(d, stepDays))}
              className="h-7 w-7 border-zinc-200 shadow-none"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </div>

      {/* Main Gantt Grid */}
      <div className="flex-1 min-h-0 overflow-auto">
        <div style={{ minWidth: `${gridWidthPx + 256}px` }}>
          {/* Sticky Day Header */}
          <div className="flex border-b bg-muted/60 sticky top-0 z-20">
            <div className="w-44 sm:w-64 shrink-0 sticky left-0 z-30 px-3 sm:px-4 py-2.5 font-semibold text-xs text-muted-foreground border-r bg-muted/95 backdrop-blur-xs">
              Thẻ có hạn chót ({scheduled.length})
            </div>
            <div className="flex" style={{ width: `${gridWidthPx}px` }}>
              {timelineDays.map((d, idx) => {
                const isToday = idx === todayIdx;
                const isWeekend = d.getDay() === 0 || d.getDay() === 6;
                return (
                  <div
                    key={idx}
                    style={{ width: `${colWidthPx}px` }}
                    className={`shrink-0 flex flex-col items-center justify-center py-1.5 text-[10px] border-r border-border/30 ${
                      isToday
                        ? "bg-primary/15 font-bold text-primary"
                        : isWeekend
                          ? "bg-slate-200/50 text-muted-foreground"
                          : "text-muted-foreground"
                    }`}
                  >
                    <span>{DAY_SHORT_VI[d.getDay()]}</span>
                    <span
                      className={`mt-0.5 h-5 w-5 rounded-full flex items-center justify-center text-[11px] ${
                        isToday ? "bg-primary text-primary-foreground font-bold" : ""
                      }`}
                    >
                      {d.getDate()}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Groups & Rows */}
          {scheduled.length === 0 ? (
            <div className="py-12 text-center text-xs text-muted-foreground">
              Chưa có thẻ nào được đặt hạn chót (`dueAt`). Mở mục <strong>Chưa đặt hạn chót</strong> bên dưới để lên lịch nhanh!
            </div>
          ) : (
            groups.map((grp) => {
              const isCollapsed = Boolean(collapsedGroups[grp.key]);
              return (
                <div key={grp.key} className="border-b border-border/40">
                  {/* Group Header */}
                  <div className="flex items-center bg-muted/30 border-b border-border/30">
                    <button
                      type="button"
                      onClick={() =>
                        setCollapsedGroups((prev) => ({ ...prev, [grp.key]: !prev[grp.key] }))
                      }
                      className="sticky left-0 z-10 flex items-center gap-2 px-3 sm:px-4 py-2 text-xs font-semibold text-foreground"
                    >
                      {isCollapsed ? (
                        <ChevronRight className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                      {grp.color ? (
                        <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: grp.color }} />
                      ) : null}
                      <span>{grp.label}</span>
                      <span className="text-[11px] font-normal text-muted-foreground">
                        ({grp.items.length})
                      </span>
                    </button>
                  </div>

                  {!isCollapsed
                    ? grp.items.map(({ card }) => {
                        const metrics = getBarMetrics(card);
                        const isOverdue =
                          Boolean(card.dueAt) &&
                          new Date(card.dueAt!).getTime() < Date.now() &&
                          !card.isDone &&
                          !card.isCanceled;
                        const barClass = card.isDone
                          ? "bg-emerald-50 border-emerald-200 text-emerald-900 hover:bg-emerald-100/80"
                          : card.isCanceled
                            ? "bg-zinc-100 border-zinc-200 text-zinc-400"
                            : isOverdue
                              ? "bg-red-50 border-red-200 text-red-900 hover:bg-red-100/80"
                              : "bg-zinc-900 border-zinc-900 text-white hover:bg-zinc-800";

                        return (
                          <div
                            key={`${grp.key}-${card.id}`}
                            className="flex items-center border-b border-zinc-100 dark:border-zinc-800/80 hover:bg-zinc-50/70 transition-colors"
                          >
                            {/* Sticky Card Title */}
                            <button
                              type="button"
                              onClick={() => onCardClick(card.id)}
                              className="w-44 sm:w-64 shrink-0 sticky left-0 z-10 bg-white dark:bg-zinc-950 px-3 sm:px-4 py-2 text-left text-xs font-medium text-zinc-800 dark:text-zinc-200 truncate border-r border-zinc-200/80 flex items-center gap-1.5 hover:text-zinc-950"
                              title={card.title}
                            >
                              {card.isDone ? (
                                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                              ) : card.isCanceled ? (
                                <XCircle className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
                              ) : isOverdue ? (
                                <AlertCircle className="h-3.5 w-3.5 text-red-500 shrink-0" />
                              ) : (
                                <Clock className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
                              )}
                              <span className={`truncate ${card.isDone || card.isCanceled ? "line-through text-zinc-400" : ""}`}>
                                {card.title}
                              </span>
                            </button>

                            {/* Grid Track */}
                            <div
                              className="relative h-9 flex items-center"
                              style={{ width: `${gridWidthPx}px` }}
                            >
                              {/* Background day cells (weekend shading) */}
                              <div className="absolute inset-0 flex pointer-events-none">
                                {timelineDays.map((d, idx) => {
                                  const isWeekend = d.getDay() === 0 || d.getDay() === 6;
                                  return (
                                    <div
                                      key={idx}
                                      style={{ width: `${colWidthPx}px` }}
                                      className={`h-full border-r border-zinc-100 ${
                                        isWeekend ? "bg-zinc-50/90" : ""
                                      }`}
                                    />
                                  );
                                })}
                              </div>

                              {/* Vertical Today Line */}
                              {todayIdx >= 0 ? (
                                <div
                                  className="absolute top-0 bottom-0 w-px bg-rose-500/80 pointer-events-none z-10"
                                  style={{ left: `${todayIdx * colWidthPx + colWidthPx / 2}px` }}
                                />
                              ) : null}

                              {/* Bar or Out-of-range Jump Button */}
                              {metrics.outOfRange === "before" ? (
                                <button
                                  type="button"
                                  onClick={() => setAnchorDate(startOfDay(metrics.dueDate))}
                                  className="relative z-10 ml-2 inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-2 py-0.5 text-[10px] font-medium text-zinc-600 hover:text-zinc-900"
                                >
                                  <ArrowLeft className="h-3 w-3" />
                                  {format(metrics.dueDate, "dd/MM")}
                                </button>
                              ) : metrics.outOfRange === "after" ? (
                                <button
                                  type="button"
                                  onClick={() => setAnchorDate(startOfDay(metrics.dueDate))}
                                  className="relative z-10 ml-auto mr-2 inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-2 py-0.5 text-[10px] font-medium text-zinc-600 hover:text-zinc-900"
                                >
                                  {format(metrics.dueDate, "dd/MM")}
                                  <ArrowRight className="h-3 w-3" />
                                </button>
                              ) : (
                                <div
                                  className={`group/bar absolute z-10 h-6 rounded-[5px] border px-2 flex items-center justify-between gap-1.5 text-[11px] font-medium cursor-pointer transition-colors ${barClass}`}
                                  style={{
                                    left: metrics.left,
                                    width: metrics.width,
                                  }}
                                  onClick={() => onCardClick(card.id)}
                                  title={`${card.title} — Hạn: ${format(metrics.dueDate, "dd/MM/yyyy")}`}
                                >
                                  {canWrite ? (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        shiftDueDays(card, -1);
                                      }}
                                      className="hidden group-hover/bar:inline-flex h-4 w-4 items-center justify-center rounded bg-black/15 hover:bg-black/30 shrink-0"
                                      title="Dời sớm 1 ngày"
                                    >
                                      <ChevronLeft className="h-3 w-3" />
                                    </button>
                                  ) : null}
                                  {card.topic?.color ? (
                                    <span
                                      className="h-1.5 w-1.5 rounded-full shrink-0"
                                      style={{ backgroundColor: card.topic.color }}
                                    />
                                  ) : null}
                                  <span className="truncate flex-1">{card.title}</span>
                                  <span className="text-[10px] opacity-75 tabular-nums shrink-0">
                                    {format(metrics.dueDate, "dd/MM")}
                                  </span>
                                  {canWrite ? (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        shiftDueDays(card, 1);
                                      }}
                                      className="hidden group-hover/bar:inline-flex h-4 w-4 items-center justify-center rounded bg-black/15 hover:bg-black/30 shrink-0"
                                      title="Dời trễ 1 ngày"
                                    >
                                      <ChevronRight className="h-3 w-3" />
                                    </button>
                                  ) : null}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })
                    : null}
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Unscheduled Cards Drawer */}
      {unscheduled.length > 0 ? (
        <div className="border-t bg-muted/25 shrink-0">
          <button
            type="button"
            onClick={() => setShowUnscheduled((v) => !v)}
            className="w-full flex items-center justify-between px-4 py-2 text-xs font-semibold text-foreground hover:bg-muted/40"
          >
            <span className="flex items-center gap-2">
              {showUnscheduled ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
              Chưa đặt hạn chót ({unscheduled.length} thẻ) — bấm để lên lịch nhanh lên Timeline
            </span>
          </button>
          {showUnscheduled ? (
            <div className="max-h-44 overflow-y-auto px-4 pb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {unscheduled.map(({ card, listName }) => (
                <div
                  key={card.id}
                  className="flex items-center justify-between gap-2 rounded-lg border bg-background px-2.5 py-1.5 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => onCardClick(card.id)}
                    className="min-w-0 flex-1 text-left truncate font-medium hover:text-primary"
                    title={`${card.title} (${listName})`}
                  >
                    {card.title}
                  </button>
                  {canWrite ? (
                    <input
                      type="date"
                      aria-label={`Đặt hạn chót cho ${card.title}`}
                      onChange={(e) => {
                        if (!e.target.value) return;
                        rescheduleMutation.mutate({
                          cardId: card.id,
                          dueAt: new Date(`${e.target.value}T17:00:00`).toISOString(),
                        });
                      }}
                      className="h-7 w-32 shrink-0 rounded border bg-muted/30 px-1.5 text-[11px]"
                    />
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
};
