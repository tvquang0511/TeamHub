import React, { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  addDays,
  addMonths,
  addWeeks,
  endOfMonth,
  endOfWeek,
  format,
  isSameDay,
  isSameMonth,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  ListChecks,
  PanelRight,
  Plus,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { cardsApi } from "../../../api/cards.api";
import type { BoardDetail, Card } from "../../../types/api";
import { Button } from "../../../components/ui/button";
import { Input } from "../../../components/ui/input";
import { getToastErrorMessage } from "../../../lib/apiError";

interface BoardCalendarViewProps {
  board: BoardDetail;
  onCardClick: (cardId: string) => void;
  sprintId?: string | null;
  canWrite?: boolean;
}

type CalendarMode = "month" | "week";
const WEEKDAY_HEADERS = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];

const toYmd = (d: Date) => format(d, "yyyy-MM-dd");

export const BoardCalendarView: React.FC<BoardCalendarViewProps> = ({
  board,
  onCardClick,
  sprintId = null,
  canWrite = true,
}) => {
  const queryClient = useQueryClient();
  const [cursorDate, setCursorDate] = useState<Date>(() => new Date());
  const [mode, setMode] = useState<CalendarMode>("month");
  const [showUnscheduled, setShowUnscheduled] = useState(true);
  const [dragOverYmd, setDragOverYmd] = useState<string | null>(null);
  const [addingYmd, setAddingYmd] = useState<string | null>(null);
  const [newCardTitle, setNewCardTitle] = useState("");

  const sortedLists = useMemo(
    () => [...board.lists].sort((a, b) => a.position - b.position),
    [board.lists],
  );
  const defaultListId = sortedLists[0]?.id ?? "";

  const invalidateBoard = async () => {
    await queryClient.invalidateQueries({ queryKey: ["board", board.id, "detail"] });
  };

  const rescheduleMutation = useMutation({
    mutationFn: ({ cardId, dueAt }: { cardId: string; dueAt: string | null }) =>
      cardsApi.setDueDate(cardId, dueAt),
    onSuccess: async () => {
      await invalidateBoard();
      toast.success("Đã cập nhật ngày hạn chót");
    },
    onError: (err) => toast.error(getToastErrorMessage(err, "Không thể đổi hạn chót")),
  });

  const createOnDateMutation = useMutation({
    mutationFn: (payload: { title: string; dueAt: string }) =>
      cardsApi.create({
        title: payload.title,
        listId: defaultListId,
        sprintId,
        dueAt: payload.dueAt,
      }),
    onSuccess: async () => {
      setAddingYmd(null);
      setNewCardTitle("");
      await invalidateBoard();
      toast.success("Đã tạo thẻ mới trên lịch");
    },
    onError: (err) => toast.error(getToastErrorMessage(err, "Không thể tạo thẻ")),
  });

  const { cardsByYmd, cardById, unscheduled } = useMemo(() => {
    const byYmd = new Map<string, Card[]>();
    const byId = new Map<string, Card>();
    const noDue: Array<{ card: Card; listName: string }> = [];

    for (const list of sortedLists) {
      for (const card of list.cards) {
        byId.set(card.id, card);
        if (card.dueAt) {
          const ymd = toYmd(new Date(card.dueAt));
          const arr = byYmd.get(ymd) ?? [];
          arr.push(card);
          byYmd.set(ymd, arr);
        } else {
          noDue.push({ card, listName: list.name });
        }
      }
    }
    return { cardsByYmd: byYmd, cardById: byId, unscheduled: noDue };
  }, [sortedLists]);

  const calendarDays = useMemo(() => {
    if (mode === "week") {
      const start = startOfWeek(cursorDate, { weekStartsOn: 1 });
      return Array.from({ length: 7 }, (_, i) => addDays(start, i));
    }
    const monthStart = startOfMonth(cursorDate);
    const monthEnd = endOfMonth(cursorDate);
    const gridStart = startOfWeek(monthStart, { weekStartsOn: 1 });
    const gridEnd = endOfWeek(monthEnd, { weekStartsOn: 1 });
    const days: Date[] = [];
    let d = gridStart;
    while (d <= gridEnd) {
      days.push(d);
      d = addDays(d, 1);
    }
    return days;
  }, [cursorDate, mode]);

  const handleDropOnDay = (targetYmd: string, cardId: string) => {
    setDragOverYmd(null);
    if (!canWrite || !cardId) return;
    const card = cardById.get(cardId);
    // Preserve time of day if card already had a dueAt, otherwise default to 17:00 local
    let timePart = "17:00:00";
    if (card?.dueAt) {
      const prev = new Date(card.dueAt);
      const pad = (n: number) => String(n).padStart(2, "0");
      timePart = `${pad(prev.getHours())}:${pad(prev.getMinutes())}:00`;
    }
    const nextIso = new Date(`${targetYmd}T${timePart}`).toISOString();
    rescheduleMutation.mutate({ cardId, dueAt: nextIso });
  };

  const today = new Date();
  const headerRangeLabel =
    mode === "month"
      ? `Tháng ${format(cursorDate, "MM / yyyy")}`
      : `${format(calendarDays[0], "dd/MM")} – ${format(calendarDays[6], "dd/MM/yyyy")}`;

  return (
    <div className="flex flex-col h-full bg-white dark:bg-zinc-950 rounded-lg border border-zinc-200/90 dark:border-zinc-800 shadow-xs overflow-hidden m-1 sm:m-2">
      {/* Header Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-zinc-200 dark:border-zinc-800 px-3 sm:px-4 py-2.5 bg-white dark:bg-zinc-950 gap-2 shrink-0">
        <div className="flex items-center gap-2 flex-wrap">
          <CalendarDays className="h-4 w-4 text-zinc-500 shrink-0" />
          <h2 className="text-sm font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
            {headerRangeLabel}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Month / Week Switcher */}
          <div className="flex items-center gap-0.5 bg-zinc-100 dark:bg-zinc-900 p-0.5 rounded-md text-xs">
            <button
              type="button"
              onClick={() => setMode("month")}
              className={`px-2.5 py-1 rounded-[5px] transition-colors ${
                mode === "month"
                  ? "bg-white dark:bg-zinc-800 text-zinc-900 font-medium shadow-2xs"
                  : "text-zinc-500 hover:text-zinc-900"
              }`}
            >
              Tháng
            </button>
            <button
              type="button"
              onClick={() => setMode("week")}
              className={`px-2.5 py-1 rounded-[5px] transition-colors ${
                mode === "week"
                  ? "bg-white dark:bg-zinc-800 text-zinc-900 font-medium shadow-2xs"
                  : "text-zinc-500 hover:text-zinc-900"
              }`}
            >
              Tuần
            </button>
          </div>

          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 text-xs border-zinc-200 shadow-none"
              onClick={() => setCursorDate(new Date())}
            >
              Hôm nay
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="h-7 w-7 border-zinc-200 shadow-none"
              onClick={() =>
                setCursorDate((d) => (mode === "month" ? addMonths(d, -1) : addWeeks(d, -1)))
              }
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="h-7 w-7 border-zinc-200 shadow-none"
              onClick={() =>
                setCursorDate((d) => (mode === "month" ? addMonths(d, 1) : addWeeks(d, 1)))
              }
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>

          <Button
            type="button"
            variant={showUnscheduled ? "secondary" : "outline"}
            size="sm"
            className="h-7 text-xs border-zinc-200 shadow-none"
            onClick={() => setShowUnscheduled((v) => !v)}
          >
            <PanelRight className="mr-1.5 h-3.5 w-3.5 text-zinc-500" />
            Chưa đặt hạn ({unscheduled.length})
          </Button>
        </div>
      </div>

      {/* Main Split: Calendar Grid + Unscheduled Sidebar */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {/* Calendar Grid */}
        <div className="flex-1 min-w-0 flex flex-col overflow-auto">
          {/* Weekday Header */}
          <div className="grid grid-cols-7 border-b bg-muted/40 shrink-0 min-w-[640px]">
            {WEEKDAY_HEADERS.map((wd, idx) => (
              <div
                key={wd}
                className={`px-2 py-2 text-center text-xs font-semibold border-r last:border-r-0 ${
                  idx >= 5 ? "text-rose-600/80 bg-slate-100/60" : "text-muted-foreground"
                }`}
              >
                {wd}
              </div>
            ))}
          </div>

          {/* Days Grid */}
          <div
            className={`grid grid-cols-7 flex-1 min-w-[640px] ${
              mode === "month" ? "auto-rows-[minmax(110px,1fr)]" : "grid-rows-1"
            }`}
          >
            {calendarDays.map((day) => {
              const ymd = toYmd(day);
              const dayCards = cardsByYmd.get(ymd) ?? [];
              const isToday = isSameDay(day, today);
              const inCurrentMonth = mode === "week" || isSameMonth(day, cursorDate);
              const isWeekend = day.getDay() === 0 || day.getDay() === 6;
              const isDragTarget = dragOverYmd === ymd;

              return (
                <div
                  key={ymd}
                  onDragOver={(e) => {
                    if (!canWrite) return;
                    e.preventDefault();
                    if (dragOverYmd !== ymd) setDragOverYmd(ymd);
                  }}
                  onDragLeave={() => {
                    if (dragOverYmd === ymd) setDragOverYmd(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    const cardId = e.dataTransfer.getData("text/teamhub-card-id");
                    handleDropOnDay(ymd, cardId);
                  }}
                  className={`group/day flex flex-col border-r border-b last:border-r-0 p-1.5 transition-colors ${
                    isDragTarget
                      ? "bg-primary/10 ring-2 ring-inset ring-primary/50"
                      : !inCurrentMonth
                        ? "bg-muted/30 text-muted-foreground/60"
                        : isWeekend
                          ? "bg-slate-50/70"
                          : "bg-background"
                  }`}
                >
                  {/* Day number + Quick Add button */}
                  <div className="flex items-center justify-between mb-1">
                    <span
                      className={`inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-xs font-semibold ${
                        isToday
                          ? "bg-primary text-primary-foreground"
                          : inCurrentMonth
                            ? "text-foreground"
                            : "text-muted-foreground"
                      }`}
                    >
                      {day.getDate()}
                    </span>
                    {canWrite && defaultListId ? (
                      <button
                        type="button"
                        onClick={() => {
                          setAddingYmd(ymd);
                          setNewCardTitle("");
                        }}
                        className="opacity-0 group-hover/day:opacity-100 h-5 w-5 rounded hover:bg-muted flex items-center justify-center text-muted-foreground hover:text-foreground transition-opacity"
                        title={`Thêm thẻ vào ngày ${format(day, "dd/MM")}`}
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    ) : null}
                  </div>

                  {/* Quick-create inline input */}
                  {addingYmd === ymd ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!newCardTitle.trim()) return;
                        createOnDateMutation.mutate({
                          title: newCardTitle.trim(),
                          dueAt: new Date(`${ymd}T17:00:00`).toISOString(),
                        });
                      }}
                      className="mb-1.5 space-y-1"
                    >
                      <Input
                        value={newCardTitle}
                        onChange={(e) => setNewCardTitle(e.target.value)}
                        placeholder="Tên thẻ..."
                        autoFocus
                        className="h-7 text-[11px] px-2"
                        onKeyDown={(e) => {
                          if (e.key === "Escape") setAddingYmd(null);
                        }}
                      />
                      <div className="flex items-center gap-1">
                        <Button
                          type="submit"
                          size="sm"
                          className="h-6 px-2 text-[10px] flex-1"
                          disabled={!newCardTitle.trim() || createOnDateMutation.isPending}
                        >
                          Thêm
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-6 w-6"
                          onClick={() => setAddingYmd(null)}
                        >
                          <X className="h-3 w-3" />
                        </Button>
                      </div>
                    </form>
                  ) : null}

                  {/* Cards in this day */}
                  <div className="space-y-1 overflow-y-auto flex-1">
                    {dayCards.map((card) => {
                      const isOverdue =
                        Boolean(card.dueAt) &&
                        new Date(card.dueAt!).getTime() < today.getTime() &&
                        !card.isDone &&
                        !card.isCanceled;

                      return (
                        <div
                          key={card.id}
                          draggable={canWrite}
                          onDragStart={(e) => {
                            e.dataTransfer.setData("text/teamhub-card-id", card.id);
                            e.dataTransfer.effectAllowed = "move";
                          }}
                          onClick={() => onCardClick(card.id)}
                          className={`rounded-md border px-2 py-1 text-[11px] cursor-pointer transition-colors ${
                            card.isDone
                              ? "bg-zinc-50 border-zinc-200/80 text-zinc-500 hover:bg-zinc-100"
                              : card.isCanceled
                                ? "bg-zinc-50/70 border-zinc-200/60 text-zinc-400"
                                : isOverdue
                                  ? "bg-red-50/60 border-red-200/80 text-red-900 hover:bg-red-50"
                                  : "bg-white border-zinc-200/90 text-zinc-800 hover:bg-zinc-50 hover:border-zinc-300"
                          }`}
                          title={card.title}
                        >
                          <div className="flex items-center gap-1.5">
                            {card.isDone ? (
                              <CheckCircle2 className="h-3 w-3 text-emerald-600 shrink-0" />
                            ) : isOverdue ? (
                              <AlertCircle className="h-3 w-3 text-red-500 shrink-0" />
                            ) : card.topic?.color ? (
                              <span
                                className="h-1.5 w-1.5 rounded-full shrink-0"
                                style={{ backgroundColor: card.topic.color }}
                              />
                            ) : null}
                            <span
                              className={`truncate font-medium ${
                                card.isDone || card.isCanceled ? "line-through opacity-75" : ""
                              }`}
                            >
                              {card.title}
                            </span>
                          </div>

                          {mode === "week" ? (
                            <div className="mt-1 flex flex-wrap items-center gap-2 text-[10px] text-zinc-500">
                              {card.topic?.name ? (
                                <span className="truncate max-w-[110px] text-zinc-600">
                                  {card.topic.name}
                                </span>
                              ) : null}
                              {(card.checklistTotal ?? 0) > 0 ? (
                                <span className="inline-flex items-center gap-0.5 tabular-nums">
                                  <ListChecks className="h-2.5 w-2.5" />
                                  {card.checklistDone ?? 0}/{card.checklistTotal}
                                </span>
                              ) : null}
                              {(card.loggedSeconds ?? 0) > 0 ? (
                                <span className="inline-flex items-center gap-0.5 tabular-nums">
                                  <Clock className="h-2.5 w-2.5" />
                                  {Math.round(((card.loggedSeconds ?? 0) / 3600) * 10) / 10}h
                                </span>
                              ) : null}
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Unscheduled Sidebar (drag onto calendar to schedule) */}
        {showUnscheduled ? (
          <div className="lg:w-64 shrink-0 border-t lg:border-t-0 lg:border-l bg-muted/20 flex flex-col max-h-48 lg:max-h-none">
            <div className="px-3 py-2.5 border-b text-xs font-semibold text-foreground flex items-center justify-between">
              <span>Chưa đặt hạn ({unscheduled.length})</span>
              <span className="text-[10px] font-normal text-muted-foreground hidden lg:inline">
                Kéo vào lịch
              </span>
            </div>
            <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
              {unscheduled.length === 0 ? (
                <div className="py-6 text-center text-xs text-muted-foreground italic">
                  Tất cả thẻ đã có hạn chót!
                </div>
              ) : (
                unscheduled.map(({ card, listName }) => (
                  <div
                    key={card.id}
                    draggable={canWrite}
                    onDragStart={(e) => {
                      e.dataTransfer.setData("text/teamhub-card-id", card.id);
                      e.dataTransfer.effectAllowed = "move";
                    }}
                    onClick={() => onCardClick(card.id)}
                    className="rounded-md border border-zinc-200/90 bg-white px-2.5 py-2 text-xs cursor-grab active:cursor-grabbing hover:bg-zinc-50 hover:border-zinc-300 transition-colors"
                  >
                    <div className="flex items-center gap-1.5">
                      {card.topic?.color ? (
                        <span
                          className="h-1.5 w-1.5 rounded-full shrink-0"
                          style={{ backgroundColor: card.topic.color }}
                        />
                      ) : null}
                      <span className="font-medium truncate text-zinc-800">{card.title}</span>
                    </div>
                    <div className="mt-1 text-[10px] text-zinc-500 flex items-center justify-between">
                      <span className="truncate">{listName}</span>
                      {card.topic?.name ? (
                        <span className="truncate max-w-[90px]">{card.topic.name}</span>
                      ) : null}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
};
