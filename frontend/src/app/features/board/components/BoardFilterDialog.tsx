import React from "react";
import { User, X, Calendar, Tag, Check, SlidersHorizontal } from "lucide-react";
import { Button } from "../../../components/ui/button";
import { Input } from "../../../components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../../components/ui/dialog";
import { Avatar, AvatarFallback, AvatarImage } from "../../../components/ui/avatar";
import type { BoardDetail } from "../../../types/api";
import type { BoardFilterState } from "./BoardFilterBar";

interface BoardFilterDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  board: BoardDetail;
  filters: BoardFilterState;
  onFilterChange: (filters: BoardFilterState) => void;
}

export const BoardFilterDialog: React.FC<BoardFilterDialogProps> = ({
  open,
  onOpenChange,
  board,
  filters,
  onFilterChange,
}) => {
  const members = board.members ?? [];
  const labels = (board.labels ?? []).filter(
    (l) => !l.isArchived || filters.labelIds.includes(l.id),
  );

  const isFiltered =
    Boolean(filters.search) ||
    filters.onlyMyCards ||
    filters.assigneeIds.length > 0 ||
    filters.labelIds.length > 0 ||
    filters.dueDate !== "all";

  const clearFilters = () => {
    onFilterChange({
      search: "",
      onlyMyCards: false,
      assigneeIds: [],
      labelIds: [],
      dueDate: "all",
    });
  };

  const toggleAssignee = (userId: string) => {
    const exists = filters.assigneeIds.includes(userId);
    const next = exists
      ? filters.assigneeIds.filter((id) => id !== userId)
      : [...filters.assigneeIds, userId];
    onFilterChange({ ...filters, assigneeIds: next });
  };

  const toggleLabel = (labelId: string) => {
    const exists = filters.labelIds.includes(labelId);
    const next = exists
      ? filters.labelIds.filter((id) => id !== labelId)
      : [...filters.labelIds, labelId];
    onFilterChange({ ...filters, labelIds: next });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md max-h-[85dvh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <SlidersHorizontal className="h-4 w-4 text-primary" />
            Lọc thẻ trên bảng
          </DialogTitle>
          <DialogDescription className="sr-only">
            Tìm kiếm và lọc thẻ theo thành viên, nhãn hoặc hạn chót
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto space-y-4 pr-1 text-xs">
          {/* Search */}
          <div className="space-y-1.5">
            <div className="font-semibold text-muted-foreground">Từ khóa</div>
            <div className="relative">
              <Input
                value={filters.search}
                onChange={(e) => onFilterChange({ ...filters, search: e.target.value })}
                placeholder="Tìm kiếm tiêu đề hoặc mô tả thẻ..."
                className="h-9 text-xs pr-8"
              />
              {filters.search ? (
                <button
                  type="button"
                  onClick={() => onFilterChange({ ...filters, search: "" })}
                  className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground"
                >
                  <X className="h-4 w-4" />
                </button>
              ) : null}
            </div>
          </div>

          {/* Quick toggle: My Cards */}
          <div>
            <Button
              type="button"
              variant={filters.onlyMyCards ? "default" : "outline"}
              size="sm"
              onClick={() => onFilterChange({ ...filters, onlyMyCards: !filters.onlyMyCards })}
              className="h-8 text-xs w-full justify-start"
            >
              <User className="mr-2 h-3.5 w-3.5" />
              Chỉ hiện thẻ được giao cho tôi
            </Button>
          </div>

          {/* Assignees */}
          <div className="space-y-1.5">
            <div className="font-semibold text-muted-foreground flex items-center gap-1.5">
              <User className="h-3.5 w-3.5" />
              Thành viên
            </div>
            <div className="space-y-1 max-h-40 overflow-y-auto rounded-lg border p-1.5">
              {members.length === 0 ? (
                <div className="px-2 py-2 text-muted-foreground">Chưa có thành viên.</div>
              ) : (
                members.map((m) => {
                  const selected = filters.assigneeIds.includes(m.userId);
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => toggleAssignee(m.userId)}
                      className="w-full flex items-center justify-between px-2 py-1.5 rounded-md hover:bg-accent text-left transition-colors"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Avatar className="h-5 w-5">
                          {m.user?.avatarUrl ? <AvatarImage src={m.user.avatarUrl} /> : null}
                          <AvatarFallback className="text-[9px] bg-primary/10 text-primary">
                            {m.user?.displayName?.slice(0, 2).toUpperCase() || "??"}
                          </AvatarFallback>
                        </Avatar>
                        <span className="truncate">{m.user?.displayName}</span>
                      </div>
                      {selected ? <Check className="h-3.5 w-3.5 text-primary shrink-0" /> : null}
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Labels */}
          <div className="space-y-1.5">
            <div className="font-semibold text-muted-foreground flex items-center gap-1.5">
              <Tag className="h-3.5 w-3.5" />
              Nhãn (Labels)
            </div>
            <div className="space-y-1 max-h-40 overflow-y-auto rounded-lg border p-1.5">
              {labels.length === 0 ? (
                <div className="px-2 py-2 text-muted-foreground">Chưa có nhãn nào.</div>
              ) : (
                labels.map((l) => {
                  const selected = filters.labelIds.includes(l.id);
                  return (
                    <button
                      key={l.id}
                      type="button"
                      onClick={() => toggleLabel(l.id)}
                      className="w-full flex items-center justify-between px-2 py-1.5 rounded-md hover:bg-accent text-left transition-colors"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="h-3 w-3 rounded-full shrink-0"
                          style={{ backgroundColor: l.color }}
                        />
                        <span className="truncate">{l.name}</span>
                      </div>
                      {selected ? <Check className="h-3.5 w-3.5 text-primary shrink-0" /> : null}
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Due Date */}
          <div className="space-y-1.5">
            <div className="font-semibold text-muted-foreground flex items-center gap-1.5">
              <Calendar className="h-3.5 w-3.5" />
              Hạn chót
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {[
                { id: "all", label: "Tất cả" },
                { id: "overdue", label: "Quá hạn" },
                { id: "due_today", label: "Hạn hôm nay" },
                { id: "due_this_week", label: "Hạn tuần này" },
                { id: "no_due", label: "Không có hạn" },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() =>
                    onFilterChange({
                      ...filters,
                      dueDate: opt.id as BoardFilterState["dueDate"],
                    })
                  }
                  className={`flex items-center justify-between px-2.5 py-1.5 rounded-md border text-left transition-colors ${
                    filters.dueDate === opt.id
                      ? "border-primary bg-primary/10 text-primary font-semibold"
                      : "hover:bg-accent"
                  }`}
                >
                  <span>{opt.label}</span>
                  {filters.dueDate === opt.id ? <Check className="h-3.5 w-3.5 shrink-0" /> : null}
                </button>
              ))}
            </div>
          </div>
        </div>

        <DialogFooter className="flex-row justify-between sm:justify-between gap-2 pt-2 border-t">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={!isFiltered}
            onClick={clearFilters}
          >
            <X className="mr-1.5 h-3.5 w-3.5" />
            Xóa bộ lọc
          </Button>
          <Button type="button" size="sm" onClick={() => onOpenChange(false)}>
            Xong
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
