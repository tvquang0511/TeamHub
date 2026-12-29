import React, { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  Clock,
  Layers,
  ListChecks,
  Plus,
  Table as TableIcon,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";

import { cardsApi } from "../../../api/cards.api";
import type { BoardDetail, Card } from "../../../types/api";
import { Avatar, AvatarFallback, AvatarImage } from "../../../components/ui/avatar";
import { Button } from "../../../components/ui/button";
import { Input } from "../../../components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../../components/ui/select";
import { getToastErrorMessage } from "../../../lib/apiError";

interface BoardTableViewProps {
  board: BoardDetail;
  onCardClick: (cardId: string) => void;
  sprintId?: string | null;
  canWrite?: boolean;
}

type StatusFilter = "all" | "in_progress" | "done" | "overdue" | "canceled";
type GroupByMode = "none" | "list" | "topic" | "status";
type SortField = "title" | "dueAt" | "loggedSeconds" | "status";
type SortDir = "asc" | "desc";

interface FlatRow {
  card: Card;
  listId: string;
  listName: string;
  statusKey: "done" | "canceled" | "overdue" | "in_progress";
}

const getStatusOrder = (s: FlatRow["statusKey"]) =>
  s === "overdue" ? 0 : s === "in_progress" ? 1 : s === "done" ? 2 : 3;

const formatHours = (sec?: number) => {
  if (!sec || sec <= 0) return "—";
  const h = Math.round((sec / 3600) * 100) / 100;
  return `${h}h`;
};

const toDateInput = (iso?: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return format(d, "yyyy-MM-dd");
};

export const BoardTableView: React.FC<BoardTableViewProps> = ({
  board,
  onCardClick,
  sprintId = null,
  canWrite = true,
}) => {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [groupBy, setGroupBy] = useState<GroupByMode>("none");
  const [sortField, setSortField] = useState<SortField>("dueAt");
  const [sortDir, setSortDir] = useState<SortDir>("asc");
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [quickTitle, setQuickTitle] = useState("");
  const [quickListId, setQuickListId] = useState<string>("");

  const sortedLists = useMemo(
    () => [...board.lists].sort((a, b) => a.position - b.position),
    [board.lists],
  );
  const boardTopics = useMemo(() => board.topics ?? [], [board.topics]);
  const activeTopics = useMemo(() => boardTopics.filter((t) => !t.isArchived), [boardTopics]);
  const effectiveQuickListId =
    quickListId && sortedLists.some((l) => l.id === quickListId)
      ? quickListId
      : sortedLists[0]?.id ?? "";

  const invalidateBoard = async () => {
    await queryClient.invalidateQueries({ queryKey: ["board", board.id, "detail"] });
  };

  const toggleDoneMutation = useMutation({
    mutationFn: ({ cardId, isDone }: { cardId: string; isDone: boolean }) =>
      cardsApi.setDone(cardId, isDone),
    onSuccess: invalidateBoard,
    onError: (err) => toast.error(getToastErrorMessage(err, "Không thể đổi trạng thái Done")),
  });

  const moveListMutation = useMutation({
    mutationFn: ({ cardId, toListId }: { cardId: string; toListId: string }) =>
      cardsApi.move(cardId, { toListId }),
    onSuccess: invalidateBoard,
    onError: (err) => toast.error(getToastErrorMessage(err, "Không thể chuyển cột")),
  });

  const updateTopicMutation = useMutation({
    mutationFn: ({ cardId, topicId }: { cardId: string; topicId: string | null }) =>
      cardsApi.update(cardId, { topicId }),
    onSuccess: invalidateBoard,
    onError: (err) => toast.error(getToastErrorMessage(err, "Không thể đổi chủ đề")),
  });

  const updateDueMutation = useMutation({
    mutationFn: ({ cardId, dueAt }: { cardId: string; dueAt: string | null }) =>
      cardsApi.setDueDate(cardId, dueAt),
    onSuccess: invalidateBoard,
    onError: (err) => toast.error(getToastErrorMessage(err, "Không thể đổi hạn chót")),
  });

  const quickCreateMutation = useMutation({
    mutationFn: (payload: { title: string; listId: string }) =>
      cardsApi.create({
        title: payload.title,
        listId: payload.listId,
        sprintId,
      }),
    onSuccess: async () => {
      setQuickTitle("");
      await invalidateBoard();
      toast.success("Đã thêm thẻ mới");
    },
    onError: (err) => toast.error(getToastErrorMessage(err, "Không thể tạo thẻ")),
  });

  const bulkActionMutation = useMutation({
    mutationFn: async (
      action:
        | { type: "done"; isDone: boolean }
        | { type: "move"; toListId: string }
        | { type: "topic"; topicId: string | null }
        | { type: "delete" },
    ) => {
      const ids = Array.from(selectedIds);
      if (ids.length === 0) return;
      if (action.type === "done") {
        await Promise.all(ids.map((id) => cardsApi.setDone(id, action.isDone)));
      } else if (action.type === "move") {
        await Promise.all(ids.map((id) => cardsApi.move(id, { toListId: action.toListId })));
      } else if (action.type === "topic") {
        await Promise.all(ids.map((id) => cardsApi.update(id, { topicId: action.topicId })));
      } else if (action.type === "delete") {
        await Promise.all(ids.map((id) => cardsApi.delete(id)));
      }
    },
    onSuccess: async () => {
      setSelectedIds(new Set());
      await invalidateBoard();
      toast.success("Đã cập nhật hàng loạt thẻ");
    },
    onError: (err) => toast.error(getToastErrorMessage(err, "Thao tác hàng loạt thất bại")),
  });

  const allRows = useMemo<FlatRow[]>(() => {
    const now = Date.now();
    const rows: FlatRow[] = [];
    for (const list of sortedLists) {
      for (const card of list.cards) {
        const isOverdue =
          Boolean(card.dueAt) &&
          new Date(card.dueAt!).getTime() < now &&
          !card.isDone &&
          !card.isCanceled;
        const statusKey: FlatRow["statusKey"] = card.isDone
          ? "done"
          : card.isCanceled
            ? "canceled"
            : isOverdue
              ? "overdue"
              : "in_progress";
        rows.push({ card, listId: list.id, listName: list.name, statusKey });
      }
    }
    return rows;
  }, [sortedLists]);

  const filteredAndSortedRows = useMemo(() => {
    const filtered = allRows.filter((r) => {
      if (statusFilter === "all") return true;
      return r.statusKey === statusFilter;
    });

    return [...filtered].sort((a, b) => {
      let cmp = 0;
      if (sortField === "title") {
        cmp = a.card.title.localeCompare(b.card.title, "vi");
      } else if (sortField === "dueAt") {
        const ta = a.card.dueAt ? new Date(a.card.dueAt).getTime() : Number.POSITIVE_INFINITY;
        const tb = b.card.dueAt ? new Date(b.card.dueAt).getTime() : Number.POSITIVE_INFINITY;
        cmp = ta - tb;
      } else if (sortField === "loggedSeconds") {
        cmp = (a.card.loggedSeconds ?? 0) - (b.card.loggedSeconds ?? 0);
      } else if (sortField === "status") {
        cmp = getStatusOrder(a.statusKey) - getStatusOrder(b.statusKey);
      }
      return sortDir === "asc" ? cmp : -cmp;
    });
  }, [allRows, statusFilter, sortField, sortDir]);

  const groupedRows = useMemo(() => {
    if (groupBy === "none") {
      return [{ key: "__all__", label: "", color: undefined as string | undefined, rows: filteredAndSortedRows }];
    }

    const map = new Map<string, { key: string; label: string; color?: string; rows: FlatRow[] }>();
    for (const row of filteredAndSortedRows) {
      let key = "";
      let label = "";
      let color: string | undefined;
      if (groupBy === "list") {
        key = row.listId;
        label = row.listName;
      } else if (groupBy === "topic") {
        key = row.card.topic?.id ?? "__no_topic__";
        label = row.card.topic?.name ?? "Chưa gắn chủ đề";
        color = row.card.topic?.color ?? "#94A3B8";
      } else {
        key = row.statusKey;
        label =
          row.statusKey === "overdue"
            ? "Quá hạn"
            : row.statusKey === "in_progress"
              ? "Đang làm"
              : row.statusKey === "done"
                ? "Hoàn thành"
                : "Đã huỷ (Cancel)";
        color =
          row.statusKey === "overdue"
            ? "#EF4444"
            : row.statusKey === "in_progress"
              ? "#2563EB"
              : row.statusKey === "done"
                ? "#10B981"
                : "#94A3B8";
      }

      if (!map.has(key)) map.set(key, { key, label, color, rows: [] });
      map.get(key)!.rows.push(row);
    }
    return Array.from(map.values());
  }, [filteredAndSortedRows, groupBy]);

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortDir("asc");
    }
  };

  const renderSortIcon = (field: SortField) => {
    if (sortField !== field) return <ArrowUpDown className="h-3 w-3 opacity-40" />;
    return sortDir === "asc" ? (
      <ArrowUp className="h-3 w-3 text-primary" />
    ) : (
      <ArrowDown className="h-3 w-3 text-primary" />
    );
  };

  const allVisibleSelected =
    filteredAndSortedRows.length > 0 &&
    filteredAndSortedRows.every((r) => selectedIds.has(r.card.id));

  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredAndSortedRows.map((r) => r.card.id)));
    }
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const totalHoursAll = Math.round(
    (filteredAndSortedRows.reduce((s, r) => s + (r.card.loggedSeconds ?? 0), 0) / 3600) * 100,
  ) / 100;

  return (
    <div className="relative flex flex-col h-full bg-white dark:bg-zinc-950 rounded-lg border border-zinc-200/90 dark:border-zinc-800 shadow-xs overflow-hidden m-1 sm:m-2">
      {/* Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between border-b border-zinc-200 dark:border-zinc-800 px-3 sm:px-4 py-2.5 bg-white dark:bg-zinc-950 gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <TableIcon className="h-4 w-4 text-zinc-500 shrink-0" />
          <h2 className="text-sm font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">Bảng</h2>
          <span className="text-xs text-zinc-500 tabular-nums">
            {filteredAndSortedRows.length} thẻ · {totalHoursAll}h
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Group By */}
          <div className="flex items-center gap-1.5 text-xs">
            <Layers className="h-3.5 w-3.5 text-zinc-400" />
            <Select value={groupBy} onValueChange={(v) => setGroupBy(v as GroupByMode)}>
              <SelectTrigger className="h-7 w-36 text-xs bg-white border-zinc-200 shadow-none">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Không gom nhóm</SelectItem>
                <SelectItem value="list">Gom theo Cột</SelectItem>
                <SelectItem value="topic">Gom theo Chủ đề</SelectItem>
                <SelectItem value="status">Gom theo Trạng thái</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Status Filter Pills */}
          <div className="flex items-center gap-0.5 bg-zinc-100 dark:bg-zinc-900 p-0.5 rounded-md text-xs overflow-x-auto">
            {(
              [
                { id: "all", label: "Tất cả" },
                { id: "in_progress", label: "Đang làm" },
                { id: "done", label: "Done" },
                { id: "overdue", label: "Quá hạn" },
                { id: "canceled", label: "Cancel" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-2.5 py-1 rounded-[5px] transition-colors shrink-0 ${
                  statusFilter === tab.id
                    ? "bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 font-medium shadow-2xs"
                    : "text-zinc-500 hover:text-zinc-900"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Table Body */}
      <div className="flex-1 overflow-auto">
        <table className="w-full min-w-[920px] text-left text-xs border-collapse">
          <thead className="bg-zinc-50/90 dark:bg-zinc-900/80 text-zinc-500 font-medium sticky top-0 z-10 border-b border-zinc-200 dark:border-zinc-800">
            <tr>
              <th className="w-10 px-3 py-2.5 text-center">
                <input
                  type="checkbox"
                  checked={allVisibleSelected}
                  onChange={toggleSelectAll}
                  className="h-3.5 w-3.5 accent-primary cursor-pointer"
                  aria-label="Chọn tất cả"
                />
              </th>
              <th className="px-3 py-2.5">
                <button
                  type="button"
                  onClick={() => toggleSort("title")}
                  className="inline-flex items-center gap-1 hover:text-foreground"
                >
                  Tiêu đề thẻ {renderSortIcon("title")}
                </button>
              </th>
              <th className="w-36 px-3 py-2.5">Cột (List)</th>
              <th className="w-40 px-3 py-2.5">Chủ đề</th>
              <th className="w-36 px-3 py-2.5">Nhãn</th>
              <th className="w-28 px-3 py-2.5">Thành viên</th>
              <th className="w-36 px-3 py-2.5">
                <button
                  type="button"
                  onClick={() => toggleSort("dueAt")}
                  className="inline-flex items-center gap-1 hover:text-foreground"
                >
                  Hạn chót {renderSortIcon("dueAt")}
                </button>
              </th>
              <th className="w-32 px-3 py-2.5">
                <button
                  type="button"
                  onClick={() => toggleSort("loggedSeconds")}
                  className="inline-flex items-center gap-1 hover:text-foreground"
                >
                  Tiến độ & Giờ {renderSortIcon("loggedSeconds")}
                </button>
              </th>
              <th className="w-28 px-3 py-2.5">
                <button
                  type="button"
                  onClick={() => toggleSort("status")}
                  className="inline-flex items-center gap-1 hover:text-foreground"
                >
                  Trạng thái {renderSortIcon("status")}
                </button>
              </th>
            </tr>
          </thead>

          <tbody className="divide-y divide-border/40 bg-card/40">
            {filteredAndSortedRows.length === 0 ? (
              <tr>
                <td colSpan={9} className="py-12 text-center text-muted-foreground italic">
                  Không có thẻ nào khớp bộ lọc hiện tại.
                </td>
              </tr>
            ) : (
              groupedRows.map((group) => {
                const isCollapsed = Boolean(collapsedGroups[group.key]);
                const groupHours =
                  Math.round(
                    (group.rows.reduce((s, r) => s + (r.card.loggedSeconds ?? 0), 0) / 3600) * 100,
                  ) / 100;

                return (
                  <React.Fragment key={group.key}>
                    {groupBy !== "none" ? (
                      <tr className="bg-muted/40 hover:bg-muted/60">
                        <td colSpan={9} className="px-3 py-2">
                          <button
                            type="button"
                            onClick={() =>
                              setCollapsedGroups((prev) => ({
                                ...prev,
                                [group.key]: !prev[group.key],
                              }))
                            }
                            className="flex items-center gap-2 font-semibold text-xs text-foreground"
                          >
                            {isCollapsed ? (
                              <ChevronRight className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5" />
                            )}
                            {group.color ? (
                              <span
                                className="h-2.5 w-2.5 rounded-full"
                                style={{ backgroundColor: group.color }}
                              />
                            ) : null}
                            <span>{group.label}</span>
                            <span className="text-[11px] font-mono text-muted-foreground font-normal">
                              ({group.rows.length} thẻ · {groupHours}h)
                            </span>
                          </button>
                        </td>
                      </tr>
                    ) : null}

                    {!isCollapsed
                      ? group.rows.map(({ card, listId, statusKey }) => {
                          const isSelected = selectedIds.has(card.id);
                          const isOverdue = statusKey === "overdue";
                          const selectableTopics = boardTopics.filter(
                            (t) => !t.isArchived || t.id === card.topicId,
                          );

                          return (
                            <tr
                              key={card.id}
                              className={`transition-colors ${
                                isSelected ? "bg-primary/5" : "hover:bg-muted/50"
                              }`}
                            >
                              {/* Checkbox */}
                              <td className="px-3 py-2 text-center">
                                <input
                                  type="checkbox"
                                  checked={isSelected}
                                  onChange={() => toggleSelectOne(card.id)}
                                  className="h-3.5 w-3.5 accent-primary cursor-pointer"
                                />
                              </td>

                              {/* Quick Done + Title */}
                              <td className="px-3 py-2">
                                <div className="flex items-center gap-2 min-w-[200px]">
                                  <button
                                    type="button"
                                    disabled={!canWrite || toggleDoneMutation.isPending}
                                    onClick={() =>
                                      toggleDoneMutation.mutate({
                                        cardId: card.id,
                                        isDone: !card.isDone,
                                      })
                                    }
                                    title={card.isDone ? "Bỏ đánh dấu Done" : "Đánh dấu Done"}
                                    className="shrink-0 text-muted-foreground hover:text-emerald-600 transition-colors"
                                  >
                                    {card.isDone ? (
                                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                                    ) : card.isCanceled ? (
                                      <XCircle className="h-4 w-4 text-slate-400" />
                                    ) : (
                                      <Circle className="h-4 w-4" />
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onCardClick(card.id)}
                                    className={`text-left text-xs sm:text-sm font-medium hover:text-primary hover:underline truncate max-w-[320px] ${
                                      card.isDone || card.isCanceled
                                        ? "line-through text-muted-foreground"
                                        : "text-foreground"
                                    }`}
                                    title={card.title}
                                  >
                                    {card.title}
                                  </button>
                                </div>
                              </td>

                              {/* Inline List Select */}
                              <td className="px-2 py-1.5">
                                <Select
                                  value={listId}
                                  disabled={!canWrite}
                                  onValueChange={(toListId) => {
                                    if (toListId !== listId) {
                                      moveListMutation.mutate({ cardId: card.id, toListId });
                                    }
                                  }}
                                >
                                  <SelectTrigger className="h-7 text-xs border-transparent bg-transparent shadow-none hover:bg-zinc-100 dark:hover:bg-zinc-800 focus:border-zinc-300 focus:bg-white">
                                    <SelectValue />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {sortedLists.map((l) => (
                                      <SelectItem key={l.id} value={l.id}>
                                        {l.name}
                                      </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                              </td>

                              {/* Inline Topic Select */}
                              <td className="px-2 py-1.5">
                                <Select
                                  value={card.topicId ?? "__none__"}
                                  disabled={!canWrite}
                                  onValueChange={(val) =>
                                    updateTopicMutation.mutate({
                                      cardId: card.id,
                                      topicId: val === "__none__" ? null : val,
                                    })
                                  }
                                >
                                  <SelectTrigger className="h-7 text-xs border-transparent bg-transparent shadow-none hover:bg-zinc-100 dark:hover:bg-zinc-800 focus:border-zinc-300 focus:bg-white">
                                    <SelectValue placeholder="—" />
                                  </SelectTrigger>
                                  <SelectContent>
                                    <SelectItem value="__none__">Không có</SelectItem>
                                    {selectableTopics.map((t) => (
                                      <SelectItem key={t.id} value={t.id}>
                                        <span className="inline-flex items-center gap-1.5">
                                          <span
                                            className="h-2 w-2 rounded-full shrink-0"
                                            style={{ backgroundColor: t.color || "#64748B" }}
                                          />
                                          {t.name}
                                        </span>
                                      </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                              </td>

                              {/* Labels */}
                              <td className="px-3 py-1.5">
                                <div className="flex flex-wrap gap-1">
                                  {(card.labels ?? []).length === 0 ? (
                                    <span className="text-zinc-300">—</span>
                                  ) : (
                                    (card.labels ?? []).slice(0, 3).map((l) => (
                                      <span
                                        key={l.id}
                                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-[11px] font-medium text-zinc-700 dark:text-zinc-300 truncate max-w-[90px]"
                                      >
                                        <span
                                          className="h-1.5 w-1.5 rounded-full shrink-0"
                                          style={{ backgroundColor: l.color || "#64748B" }}
                                        />
                                        <span className="truncate">{l.name}</span>
                                      </span>
                                    ))
                                  )}
                                </div>
                              </td>

                              {/* Assignees */}
                              <td className="px-3 py-1.5">
                                {(card.assignees ?? []).length === 0 ? (
                                  <span className="text-zinc-300">—</span>
                                ) : (
                                  <div className="flex -space-x-1.5">
                                    {(card.assignees ?? []).slice(0, 3).map((u) => (
                                      <Avatar
                                        key={u.id}
                                        className="h-5 w-5 border border-white dark:border-zinc-950"
                                        title={u.displayName || u.email}
                                      >
                                        {u.avatarUrl ? <AvatarImage src={u.avatarUrl} /> : null}
                                        <AvatarFallback className="text-[9px] bg-zinc-200 text-zinc-700">
                                          {(u.displayName || u.email || "?").slice(0, 2).toUpperCase()}
                                        </AvatarFallback>
                                      </Avatar>
                                    ))}
                                  </div>
                                )}
                              </td>

                              {/* Inline Due Date */}
                              <td className="px-2 py-1.5">
                                <input
                                  type="date"
                                  disabled={!canWrite}
                                  value={toDateInput(card.dueAt)}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    const iso = val ? new Date(`${val}T17:00:00`).toISOString() : null;
                                    updateDueMutation.mutate({ cardId: card.id, dueAt: iso });
                                  }}
                                  className={`h-7 w-full rounded-md border border-transparent bg-transparent px-1.5 text-[11px] tabular-nums outline-none hover:bg-zinc-100 focus:border-zinc-300 focus:bg-white ${
                                    isOverdue ? "text-red-600 font-medium" : "text-zinc-600"
                                  }`}
                                />
                              </td>

                              {/* Checklist & Logged Hours */}
                              <td className="px-3 py-1.5 tabular-nums text-[11px] text-zinc-500">
                                <div className="flex items-center gap-2.5">
                                  {(card.checklistTotal ?? 0) > 0 ? (
                                    <span className="inline-flex items-center gap-1">
                                      <ListChecks className="h-3 w-3 text-zinc-400" />
                                      {card.checklistDone ?? 0}/{card.checklistTotal}
                                    </span>
                                  ) : null}
                                  <span className="inline-flex items-center gap-1">
                                    <Clock className="h-3 w-3 text-zinc-400" />
                                    {formatHours(card.loggedSeconds)}
                                  </span>
                                </div>
                              </td>

                              {/* Status */}
                              <td className="px-3 py-1.5">
                                {statusKey === "done" ? (
                                  <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-700">
                                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                                    Done
                                  </span>
                                ) : statusKey === "canceled" ? (
                                  <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-zinc-400">
                                    <span className="h-1.5 w-1.5 rounded-full bg-zinc-300" />
                                    Cancel
                                  </span>
                                ) : statusKey === "overdue" ? (
                                  <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-red-600">
                                    <AlertCircle className="h-3 w-3" />
                                    Quá hạn
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-zinc-600">
                                    <span className="h-1.5 w-1.5 rounded-full bg-zinc-400" />
                                    Đang làm
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      : null}
                  </React.Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Quick Add Row */}
      {canWrite && sortedLists.length > 0 ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!quickTitle.trim() || !effectiveQuickListId) return;
            quickCreateMutation.mutate({ title: quickTitle.trim(), listId: effectiveQuickListId });
          }}
          className="flex flex-wrap items-center gap-2 border-t bg-muted/20 px-3 sm:px-5 py-2.5 shrink-0"
        >
          <Plus className="h-4 w-4 text-muted-foreground shrink-0" />
          <Input
            value={quickTitle}
            onChange={(e) => setQuickTitle(e.target.value)}
            placeholder="Thêm thẻ nhanh (nhập tiêu đề rồi Enter)..."
            className="h-8 text-xs flex-1 min-w-[180px] bg-background"
          />
          <Select value={effectiveQuickListId} onValueChange={setQuickListId}>
            <SelectTrigger className="h-8 w-36 text-xs bg-background">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {sortedLists.map((l) => (
                <SelectItem key={l.id} value={l.id}>
                  {l.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            type="submit"
            size="sm"
            className="h-8 text-xs"
            disabled={!quickTitle.trim() || quickCreateMutation.isPending}
          >
            Thêm thẻ
          </Button>
        </form>
      ) : null}

      {/* Floating Bulk Action Bar */}
      {selectedIds.size > 0 && canWrite ? (
        <div className="absolute bottom-14 left-1/2 -translate-x-1/2 z-20 flex flex-wrap items-center gap-2 rounded-xl border bg-slate-900 text-white px-3.5 py-2 shadow-2xl text-xs">
          <span className="font-semibold">Đã chọn {selectedIds.size} thẻ</span>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="h-7 text-xs"
            disabled={bulkActionMutation.isPending}
            onClick={() => bulkActionMutation.mutate({ type: "done", isDone: true })}
          >
            <CheckCircle2 className="mr-1 h-3.5 w-3.5 text-emerald-600" />
            Done
          </Button>

          <Select
            onValueChange={(toListId) => bulkActionMutation.mutate({ type: "move", toListId })}
            disabled={bulkActionMutation.isPending}
          >
            <SelectTrigger className="h-7 w-32 text-xs bg-white text-slate-900">
              <SelectValue placeholder="Chuyển cột..." />
            </SelectTrigger>
            <SelectContent>
              {sortedLists.map((l) => (
                <SelectItem key={l.id} value={l.id}>
                  {l.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {activeTopics.length > 0 ? (
            <Select
              onValueChange={(val) =>
                bulkActionMutation.mutate({
                  type: "topic",
                  topicId: val === "__none__" ? null : val,
                })
              }
              disabled={bulkActionMutation.isPending}
            >
              <SelectTrigger className="h-7 w-32 text-xs bg-white text-slate-900">
                <SelectValue placeholder="Gán chủ đề..." />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">Bỏ chủ đề</SelectItem>
                {activeTopics.map((t) => (
                  <SelectItem key={t.id} value={t.id}>
                    {t.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}

          <Button
            type="button"
            size="sm"
            variant="destructive"
            className="h-7 text-xs"
            disabled={bulkActionMutation.isPending}
            onClick={() => bulkActionMutation.mutate({ type: "delete" })}
          >
            <Trash2 className="mr-1 h-3.5 w-3.5" />
            Xoá
          </Button>

          <button
            type="button"
            onClick={() => setSelectedIds(new Set())}
            className="p-1 text-slate-300 hover:text-white"
            title="Bỏ chọn"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ) : null}
    </div>
  );
};
