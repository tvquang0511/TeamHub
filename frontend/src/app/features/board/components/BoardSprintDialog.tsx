import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { addDays, format } from "date-fns";
import { toast } from "sonner";

import type { BoardDetail, Sprint } from "../../../types/api";
import { sprintsApi } from "../../../api/sprints.api";
import { Button } from "../../../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../../components/ui/dialog";
import { Input } from "../../../components/ui/input";
import { Label } from "../../../components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../../components/ui/select";
import { getToastErrorMessage } from "../../../lib/apiError";

const toDateInput = (d: Date) => format(d, "yyyy-MM-dd");

export function BoardSprintDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  board: BoardDetail;
  mode: "create" | "complete";
  activeSprint?: Sprint | null;
  effectiveSprintFilter?: string;
  onSprintFilterChange?: (sprintId: string) => void;
  canManageSprints?: boolean;
  onSprintSelected?: (sprintId: string) => void;
}) {
  const {
    open,
    onOpenChange,
    board,
    mode,
    activeSprint,
    effectiveSprintFilter = "__all__",
    onSprintFilterChange,
    canManageSprints = true,
    onSprintSelected,
  } = props;
  const queryClient = useQueryClient();

  const existingSprints = useMemo(() => board.sprints ?? [], [board.sprints]);
  const nextNumber = existingSprints.length + 1;

  const allCards = useMemo(
    () => board.lists.flatMap((l) => l.cards),
    [board.lists],
  );

  const viewingSprint = useMemo(
    () => existingSprints.find((s) => s.id === effectiveSprintFilter) ?? null,
    [existingSprints, effectiveSprintFilter],
  );

  const viewingSprintProgress = useMemo(() => {
    if (!viewingSprint) return null;
    const cards = allCards.filter((c) => c.sprintId === viewingSprint.id);
    const done = cards.filter((c) => c.isDone).length;
    return { done, total: cards.length };
  }, [allCards, viewingSprint]);

  const unassignedUndoneCount = useMemo(
    () => allCards.filter((c) => !c.isDone && !c.isCanceled && !c.sprintId).length,
    [allCards],
  );

  const activeSprintStats = useMemo(() => {
    if (!activeSprint) return { done: 0, canceled: 0, undone: 0 };
    const inSprint = allCards.filter((c) => c.sprintId === activeSprint.id);
    const done = inSprint.filter((c) => c.isDone).length;
    const canceled = inSprint.filter((c) => c.isCanceled).length;
    return { done, canceled, undone: inSprint.length - done - canceled };
  }, [allCards, activeSprint]);

  const defaultStartStr = useMemo(() => {
    if (mode === "complete" && activeSprint?.endDate) {
      return toDateInput(addDays(new Date(activeSprint.endDate), 1));
    }
    return toDateInput(new Date());
  }, [mode, activeSprint]);

  const [name, setName] = useState(`Sprint ${nextNumber}`);
  const [startDate, setStartDate] = useState(defaultStartStr);
  const [durationWeeks, setDurationWeeks] = useState<number>(activeSprint?.durationWeeks ?? 1);
  const [includeUndoneBacklog, setIncludeUndoneBacklog] = useState(true);
  const [createNextSprint, setCreateNextSprint] = useState(true);
  const [moveUndoneToNext, setMoveUndoneToNext] = useState(true);

  const previewEndDate = useMemo(() => {
    const start = new Date(`${startDate}T00:00:00`);
    if (Number.isNaN(start.getTime())) return "";
    return format(addDays(start, durationWeeks * 7 - 1), "dd/MM/yyyy");
  }, [startDate, durationWeeks]);

  const resetDefaults = () => {
    setName(`Sprint ${existingSprints.length + 1}`);
    setStartDate(defaultStartStr);
    setDurationWeeks(activeSprint?.durationWeeks ?? 1);
    setIncludeUndoneBacklog(true);
    setCreateNextSprint(true);
    setMoveUndoneToNext(true);
  };

  const createMutation = useMutation({
    mutationFn: () =>
      sprintsApi.create({
        boardId: board.id,
        name: name.trim(),
        startDate: new Date(`${startDate}T00:00:00`).toISOString(),
        durationWeeks,
        includeUndoneBacklog,
      }),
    onSuccess: async (res) => {
      await queryClient.invalidateQueries({ queryKey: ["board", board.id, "detail"] });
      onSprintSelected?.(res.sprint.id);
      toast.success(
        res.assignedCount > 0
          ? `Đã tạo ${res.sprint.name} và đưa ${res.assignedCount} task chưa Done vào Sprint`
          : `Đã tạo ${res.sprint.name}`,
      );
      onOpenChange(false);
    },
    onError: (err) => toast.error(getToastErrorMessage(err, "Không thể tạo Sprint")),
  });

  const completeMutation = useMutation({
    mutationFn: () =>
      sprintsApi.completeAndRollover(activeSprint!.id, {
        moveUndoneToNext: createNextSprint && moveUndoneToNext,
        nextSprint: createNextSprint
          ? {
              name: name.trim(),
              startDate: new Date(`${startDate}T00:00:00`).toISOString(),
              durationWeeks,
            }
          : undefined,
      }),
    onSuccess: async (res) => {
      await queryClient.invalidateQueries({ queryKey: ["board", board.id, "detail"] });
      if (res.nextSprint) {
        onSprintSelected?.(res.nextSprint.id);
        toast.success(
          res.movedCardsCount > 0
            ? `Đã chuyển sang ${res.nextSprint.name} và đẩy ${res.movedCardsCount} task chưa Done sang`
            : `Đã đóng ${res.completedSprint.name} và mở ${res.nextSprint.name}`,
        );
      } else {
        onSprintSelected?.("__all__");
        toast.success(`Đã kết thúc ${res.completedSprint.name}`);
      }
      onOpenChange(false);
    },
    onError: (err) => toast.error(getToastErrorMessage(err, "Không thể kết thúc Sprint")),
  });

  const isPending = createMutation.isPending || completeMutation.isPending;
  const canSubmit = mode === "complete" && !createNextSprint ? true : name.trim().length > 0 && !!startDate;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) resetDefaults();
        onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-md max-h-[85dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {!canManageSprints
              ? "Chọn Sprint hiển thị"
              : mode === "complete" && activeSprint
                ? `Sprint & Kết thúc ${activeSprint.name}`
                : "Sprint"}
          </DialogTitle>
          <DialogDescription>
            {!canManageSprints
              ? "Chọn Sprint muốn xem trên bảng."
              : mode === "complete"
                ? "Chuyển đổi Sprint hiển thị hoặc kết thúc Sprint hiện tại (task đã Done được lưu lại)."
                : "Chuyển đổi Sprint hiển thị hoặc tạo Sprint mới theo tuần (không bắt buộc)."}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {existingSprints.length > 0 && onSprintFilterChange ? (
            <div className="space-y-2 rounded-lg border bg-slate-50/70 p-3">
              <div className="flex items-center justify-between gap-2">
                <Label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Sprint đang hiển thị
                </Label>
                {viewingSprint && viewingSprintProgress ? (
                  <span className="rounded-md border bg-white px-2 py-0.5 text-[11px] font-medium text-foreground">
                    {viewingSprintProgress.done}/{viewingSprintProgress.total} Done
                  </span>
                ) : null}
              </div>

              <Select
                value={effectiveSprintFilter}
                onValueChange={(val) => onSprintFilterChange(val)}
              >
                <SelectTrigger className="h-9 bg-background text-xs font-medium">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {existingSprints.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name} ({format(new Date(s.startDate), "dd/MM")} –{" "}
                      {format(new Date(s.endDate), "dd/MM")})
                      {s.status === "ACTIVE" ? " · Đang chạy" : " · Đã xong"}
                    </SelectItem>
                  ))}
                  <SelectItem value="__backlog__">Chưa gán Sprint (Backlog)</SelectItem>
                  <SelectItem value="__all__">Tất cả task</SelectItem>
                </SelectContent>
              </Select>

              {viewingSprint && viewingSprint.status === "COMPLETED" ? (
                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="rounded-md bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-700 border border-amber-500/30">
                    Đang xem Sprint cũ
                  </span>
                  {activeSprint && effectiveSprintFilter !== activeSprint.id ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 text-xs"
                      onClick={() => onSprintFilterChange(activeSprint.id)}
                    >
                      Về Sprint hiện tại
                    </Button>
                  ) : null}
                </div>
              ) : activeSprint && effectiveSprintFilter !== activeSprint.id ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs w-full"
                  onClick={() => onSprintFilterChange(activeSprint.id)}
                >
                  Về Sprint hiện tại
                </Button>
              ) : null}
            </div>
          ) : null}

          {canManageSprints ? (
            <>
          {mode === "complete" && activeSprint ? (
            <div className="rounded-lg border bg-slate-50 p-3 text-sm space-y-1">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Task đã Done (giữ ở Sprint cũ):</span>
                <span className="font-semibold text-emerald-700">{activeSprintStats.done}</span>
              </div>
              {activeSprintStats.canceled > 0 ? (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Task đã Cancel (giữ ở Sprint cũ):</span>
                  <span className="font-semibold text-rose-600">{activeSprintStats.canceled}</span>
                </div>
              ) : null}
              <div className="flex justify-between">
                <span className="text-muted-foreground">Task chưa Done (sẽ đẩy sang Sprint mới):</span>
                <span className="font-semibold text-amber-700">{activeSprintStats.undone}</span>
              </div>
            </div>
          ) : null}

          {mode === "complete" ? (
            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={createNextSprint}
                onChange={(e) => setCreateNextSprint(e.target.checked)}
              />
              <span>Tạo ngay Sprint tiếp theo</span>
            </label>
          ) : null}

          {mode === "create" || createNextSprint ? (
            <div className="space-y-3 rounded-lg border p-3">
              <div className="space-y-1.5">
                <Label>Tên Sprint</Label>
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={`Sprint ${nextNumber}`}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label>Ngày bắt đầu</Label>
                  <Input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Thời lượng</Label>
                  <Select
                    value={String(durationWeeks)}
                    onValueChange={(v) => setDurationWeeks(Number(v))}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="1">1 tuần</SelectItem>
                      <SelectItem value="2">2 tuần</SelectItem>
                      <SelectItem value="3">3 tuần</SelectItem>
                      <SelectItem value="4">4 tuần</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {previewEndDate ? (
                <div className="text-xs text-muted-foreground">
                  Kết thúc dự kiến: <span className="font-medium text-foreground">{previewEndDate}</span>
                </div>
              ) : null}

              {mode === "complete" && activeSprintStats.undone > 0 ? (
                <label className="flex items-center gap-2 text-sm pt-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={moveUndoneToNext}
                    onChange={(e) => setMoveUndoneToNext(e.target.checked)}
                  />
                  <span>Đẩy {activeSprintStats.undone} task chưa Done sang Sprint mới</span>
                </label>
              ) : null}

              {mode === "create" && unassignedUndoneCount > 0 ? (
                <label className="flex items-center gap-2 text-sm pt-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeUndoneBacklog}
                    onChange={(e) => setIncludeUndoneBacklog(e.target.checked)}
                  />
                  <span>Đưa {unassignedUndoneCount} task chưa Done (chưa gán Sprint) vào Sprint này</span>
                </label>
              ) : null}
            </div>
          ) : null}
            </>
          ) : null}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {canManageSprints ? "Huỷ" : "Đóng"}
          </Button>
          {canManageSprints ? (
            <Button
              type="button"
              disabled={!canSubmit || isPending}
              onClick={() => {
                if (mode === "complete") completeMutation.mutate();
                else createMutation.mutate();
              }}
            >
              {isPending
                ? "Đang xử lý..."
                : mode === "complete"
                  ? createNextSprint
                    ? "Kết thúc & tạo Sprint mới"
                    : "Kết thúc Sprint"
                  : "Tạo Sprint"}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
