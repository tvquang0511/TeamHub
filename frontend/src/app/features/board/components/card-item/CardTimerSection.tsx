import React, { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Play, Square, Clock, RotateCcw, Pencil } from "lucide-react";
import { toast } from "sonner";
import { cardsApi } from "../../../../api/cards.api";
import type { Card } from "../../../../types/api";
import { Button } from "../../../../components/ui/button";
import { Input } from "../../../../components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "../../../../components/ui/popover";

interface CardTimerSectionProps {
  card: Card;
  boardId: string;
  canWrite: boolean;
  canEditDoneAt: boolean;
}

const toDateTimeLocal = (date: string) => {
  const parsed = new Date(date);
  return new Date(parsed.getTime() - parsed.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

export const CardTimerSection: React.FC<CardTimerSectionProps> = ({
  card,
  boardId,
  canWrite,
  canEditDoneAt,
}) => {
  const queryClient = useQueryClient();
  const [liveElapsed, setLiveElapsed] = useState(0);
  const [editHours, setEditHours] = useState("0");
  const [editMinutes, setEditMinutes] = useState("0");
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [editDoneAt, setEditDoneAt] = useState("");
  const [isDoneAtEditOpen, setIsDoneAtEditOpen] = useState(false);

  const isTimerRunning = !!card.timerStartedAt;

  useEffect(() => {
    if (!isTimerRunning || !card.timerStartedAt) {
      return;
    }

    const startTime = new Date(card.timerStartedAt).getTime();
    const updateElapsed = () => {
      const seconds = Math.max(0, Math.floor((Date.now() - startTime) / 1000));
      setLiveElapsed(seconds);
    };

    updateElapsed();
    const interval = setInterval(updateElapsed, 1000);
    return () => clearInterval(interval);
  }, [isTimerRunning, card.timerStartedAt]);

  const updateCardCache = (updatedCard: Card) => {
    queryClient.setQueryData(["board", boardId, "detail"], (oldData: any) => {
      if (!oldData || !oldData.lists) return oldData;
      return {
        ...oldData,
        lists: oldData.lists.map((list: any) => ({
          ...list,
          cards: list.cards.map((c: any) =>
            c.id === card.id ? { ...c, ...updatedCard } : c
          ),
        })),
      };
    });
    queryClient.invalidateQueries({ queryKey: ["board", boardId, "analytics"] });
  };

  const startTimerMutation = useMutation({
    mutationFn: () => cardsApi.startTimer(card.id),
    onMutate: () => {
      updateCardCache({ ...card, timerStartedAt: new Date().toISOString() });
    },
    onSuccess: (updatedCard) => {
      updateCardCache(updatedCard);
      toast.success("Đã bắt đầu bấm giờ!");
    },
    onError: () => {
      queryClient.invalidateQueries({ queryKey: ["board", boardId, "detail"] });
    },
  });

  const stopTimerMutation = useMutation({
    mutationFn: () => cardsApi.stopTimer(card.id),
    onMutate: () => {
      const newLogged = (card.loggedSeconds || 0) + liveElapsed;
      updateCardCache({ ...card, loggedSeconds: newLogged, timerStartedAt: null, timerStartedBy: null });
    },
    onSuccess: (updatedCard) => {
      updateCardCache(updatedCard);
      toast.success("Đã dừng bấm giờ và lưu thời gian thực!");
    },
    onError: () => {
      queryClient.invalidateQueries({ queryKey: ["board", boardId, "detail"] });
    },
  });

  const logManualMutation = useMutation({
    mutationFn: (seconds: number) => cardsApi.logTimeManual(card.id, seconds),
    onSuccess: (updatedCard) => {
      updateCardCache(updatedCard);
      toast.success("Đã cộng thêm thời gian thực!");
    },
  });

  const setLoggedTimeMutation = useMutation({
    mutationFn: (loggedSeconds: number) => cardsApi.setLoggedTime(card.id, loggedSeconds),
    onSuccess: (updatedCard) => {
      updateCardCache(updatedCard);
      setIsEditOpen(false);
      toast.success("Đã cập nhật thời gian thực!");
    },
  });

  const setDoneAtMutation = useMutation({
    mutationFn: (doneAt: string) => cardsApi.update(card.id, { doneAt }),
    onSuccess: (updatedCard) => {
      updateCardCache(updatedCard);
      queryClient.invalidateQueries({ queryKey: ["card", card.id] });
      setIsDoneAtEditOpen(false);
      toast.success("Đã cập nhật thời gian Done!");
    },
    onError: () => {
      queryClient.invalidateQueries({ queryKey: ["board", boardId, "detail"] });
      toast.error("Không thể cập nhật thời gian Done");
    },
  });

  const formatSecondsToHms = (totalSeconds: number) => {
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const secs = totalSeconds % 60;

    const pad = (n: number) => String(n).padStart(2, "0");
    if (hours > 0) {
      return `${hours}h ${pad(minutes)}m ${pad(secs)}s`;
    }
    return `${pad(minutes)}m ${pad(secs)}s`;
  };

  const totalLoggedSec = (card.loggedSeconds || 0) + (isTimerRunning ? liveElapsed : 0);
  const loggedHoursText = `${(totalLoggedSec / 3600).toFixed(2).replace(/\.00$/, "")} giờ`;

  const openEditPopover = (open: boolean) => {
    if (open) {
      const base = card.loggedSeconds || 0;
      setEditHours(String(Math.floor(base / 3600)));
      setEditMinutes(String(Math.floor((base % 3600) / 60)));
    }
    setIsEditOpen(open);
  };

  const handleSaveDirectTime = () => {
    const h = Math.max(0, parseFloat(editHours) || 0);
    const m = Math.max(0, parseFloat(editMinutes) || 0);
    const totalSec = Math.round(h * 3600 + m * 60);
    setLoggedTimeMutation.mutate(totalSec);
  };

  return (
    <div className="rounded-xl border border-border/60 bg-muted/30 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Clock className="h-4 w-4 text-primary" />
          <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
            Thời gian thực (dùng cho thống kê)
          </h4>
        </div>

        {canWrite && (
          <div className="flex items-center gap-2">
            {isTimerRunning ? (
              <Button
                size="sm"
                variant="destructive"
                onClick={() => stopTimerMutation.mutate()}
                disabled={stopTimerMutation.isPending}
                className="h-8 gap-1.5 font-semibold animate-pulse"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                <span>Dừng ({formatSecondsToHms(liveElapsed)})</span>
              </Button>
            ) : (
              <Button
                size="sm"
                variant="default"
                onClick={() => startTimerMutation.mutate()}
                disabled={startTimerMutation.isPending}
                className="h-8 gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                <span>Bấm giờ</span>
              </Button>
            )}
          </div>
        )}
      </div>

      {/* Main Actual Time Display + Direct Edit */}
      <div className="rounded-lg border bg-background p-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-lg font-bold text-foreground">
            {loggedHoursText}
            <span className="text-xs font-normal text-muted-foreground ml-1.5">
              ({formatSecondsToHms(totalLoggedSec)})
            </span>
          </div>
          {card.isDone && card.doneAt ? (
            <div className="flex items-center gap-1 text-[11px] text-emerald-700 mt-0.5">
              <span>Đã bấm Done lúc: {new Date(card.doneAt).toLocaleString("vi-VN")}</span>
              {canEditDoneAt && (
                <Popover
                  open={isDoneAtEditOpen}
                  onOpenChange={(open) => {
                    if (open && card.doneAt) setEditDoneAt(toDateTimeLocal(card.doneAt));
                    setIsDoneAtEditOpen(open);
                  }}
                >
                  <PopoverTrigger asChild>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-6 w-6 text-emerald-700"
                      aria-label="Sửa thời gian Done"
                    >
                      <Pencil className="h-3 w-3" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent align="start" className="w-64 space-y-3 p-3">
                    <div className="text-xs font-semibold">Thay đổi thời gian Done</div>
                    <Input
                      type="datetime-local"
                      value={editDoneAt}
                      onChange={(event) => setEditDoneAt(event.target.value)}
                      className="h-8 text-xs"
                    />
                    <Button
                      type="button"
                      size="sm"
                      className="h-8 w-full"
                      disabled={!editDoneAt || setDoneAtMutation.isPending}
                      onClick={() => setDoneAtMutation.mutate(new Date(editDoneAt).toISOString())}
                    >
                      {setDoneAtMutation.isPending ? "Đang lưu..." : "Lưu thời gian"}
                    </Button>
                  </PopoverContent>
                </Popover>
              )}
            </div>
          ) : null}
        </div>

        {canWrite && (
          <div className="flex items-center gap-1.5">
            <Popover open={isEditOpen} onOpenChange={openEditPopover}>
              <PopoverTrigger asChild>
                <Button type="button" size="sm" variant="outline" className="h-8 text-xs">
                  Sửa trực tiếp
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-64 p-3 space-y-3">
                <div className="text-xs font-semibold">Đặt lại tổng thời gian thực</div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] text-muted-foreground">Giờ</label>
                    <Input
                      type="number"
                      min="0"
                      step="0.5"
                      value={editHours}
                      onChange={(e) => setEditHours(e.target.value)}
                      className="h-8 text-xs mt-1"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-muted-foreground">Phút</label>
                    <Input
                      type="number"
                      min="0"
                      step="5"
                      value={editMinutes}
                      onChange={(e) => setEditMinutes(e.target.value)}
                      className="h-8 text-xs mt-1"
                    />
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 text-xs text-muted-foreground"
                    disabled={setLoggedTimeMutation.isPending}
                    onClick={() => setLoggedTimeMutation.mutate(0)}
                  >
                    <RotateCcw className="h-3 w-3 mr-1" />
                    Về 0
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    className="h-7 text-xs"
                    disabled={setLoggedTimeMutation.isPending}
                    onClick={handleSaveDirectTime}
                  >
                    Lưu thời gian
                  </Button>
                </div>
              </PopoverContent>
            </Popover>
          </div>
        )}
      </div>

      {/* Quick Add Buttons */}
      {canWrite && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-muted-foreground mr-1">Cộng nhanh:</span>
          {[
            { label: "+15p", sec: 15 * 60 },
            { label: "+30p", sec: 30 * 60 },
            { label: "+1h", sec: 60 * 60 },
            { label: "+2h", sec: 120 * 60 },
          ].map((preset) => (
            <Button
              key={preset.label}
              type="button"
              size="sm"
              variant="secondary"
              className="h-6 px-2 text-[11px]"
              disabled={logManualMutation.isPending}
              onClick={() => logManualMutation.mutate(preset.sec)}
            >
              {preset.label}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
};
