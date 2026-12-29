import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "../../../components/ui/button";
import { ArrowLeft, Users, Lock, Unlock, Palette, Tag, BarChart3, LayoutGrid, Calendar as CalendarIcon, CalendarDays, Table as TableIcon, History, Download, MoreVertical, FolderKanban, Zap, ChevronDown, SlidersHorizontal, X, Check, MessageCircle, Sparkles } from "lucide-react";
import { BoardMembersDialog } from "./BoardMembersDialog";
import { BoardBackgroundDialog } from "./BoardBackgroundDialog";
import { BoardActivityDialog } from "./BoardActivityDialog";
import { Avatar, AvatarFallback, AvatarImage } from "../../../components/ui/avatar";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { boardsApi } from "../../../api/boards.api";
import type { BoardDetail } from "../../../types/api";
import { BoardLabelsDialog } from "./BoardLabelsDialog";
import { BoardTopicsDialog } from "./BoardTopicsDialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../../components/ui/dropdown-menu";

export type ViewMode = "kanban" | "timeline" | "table" | "calendar";

interface BoardHeaderProps {
  board: BoardDetail;
  viewMode?: ViewMode;
  onViewModeChange?: (mode: ViewMode) => void;
  onOpenSprintDialog?: () => void;
  sprintButtonLabel?: string | null;
  activeFilterCount?: number;
  onOpenFilterDialog?: () => void;
  onClearFilters?: () => void;
  onOpenChat?: () => void;
  onOpenAiAgent?: () => void;
}

export const BoardHeader: React.FC<BoardHeaderProps> = ({
  board,
  viewMode = "kanban",
  onViewModeChange,
  onOpenSprintDialog,
  sprintButtonLabel,
  activeFilterCount = 0,
  onOpenFilterDialog,
  onClearFilters,
  onOpenChat,
  onOpenAiAgent,
}) => {
  const navigate = useNavigate();
  const [isMembersOpen, setIsMembersOpen] = useState(false);
  const [isBackgroundOpen, setIsBackgroundOpen] = useState(false);
  const [isLabelsOpen, setIsLabelsOpen] = useState(false);
  const [isTopicsOpen, setIsTopicsOpen] = useState(false);
  const [isActivityOpen, setIsActivityOpen] = useState(false);
  const queryClient = useQueryClient();

  // Best-effort permission gating:
  // - Prefer canUpdateBoardSettings (ideal)
  // - Fallback to canWriteBoard for older actor payloads
  const canToggleVisibility =
    board.actor?.canUpdateBoardSettings ?? board.actor?.canWriteBoard ?? false;
  const canUpdateBoardSettings =
    board.actor?.canUpdateBoardSettings ?? board.actor?.canWriteBoard ?? false;
  const canManageLabelsTopics =
    board.actor?.canManageLabelsTopics ?? canUpdateBoardSettings;
  const canManageSprints =
    board.actor?.canManageSprints ?? canUpdateBoardSettings;
  const canViewAnalytics =
    board.actor?.canViewAnalytics ??
    (board.actor?.isBoardMember !== false ||
      board.actor?.boardRole === "OWNER" ||
      board.actor?.boardRole === "ADMIN");
  const visibility = board.privacy === "WORKSPACE" ? "WORKSPACE" : "PRIVATE";

  const toggleDisabledReason = useMemo(() => {
    if (canToggleVisibility) return null;
    if (board.actor?.isBoardMember === false) return "Bạn không phải thành viên của board";
    if (board.actor?.boardRole && board.actor.boardRole !== "OWNER" && board.actor.boardRole !== "ADMIN") {
      return "Chỉ OWNER/ADMIN của board mới đổi được visibility";
    }
    return "Bạn không có quyền đổi visibility của board";
  }, [board.actor, canToggleVisibility]);

  const leaderMembers = useMemo(
    () =>
      (board.members ?? [])
        .filter((m) => m.role === "OWNER" || m.role === "ADMIN")
        .sort((a, b) => (a.role === "OWNER" ? -1 : b.role === "OWNER" ? 1 : 0)),
    [board.members],
  );

  const toggleVisibilityMutation = useMutation({
    mutationFn: async () => {
      const next = visibility === "WORKSPACE" ? "PRIVATE" : "WORKSPACE";
      return boardsApi.updateVisibility(board.id, next);
    },
    onMutate: async () => {
      // Optimistic update so the icon flips instantly.
      const next = visibility === "WORKSPACE" ? "PRIVATE" : "WORKSPACE";

      await Promise.all([
        queryClient.cancelQueries({ queryKey: ["board", board.id, "detail"] }),
        queryClient.cancelQueries({ queryKey: ["board", board.id] }),
      ]);

      const prevDetail = queryClient.getQueryData<any>(["board", board.id, "detail"]);
      const prevBoard = queryClient.getQueryData<any>(["board", board.id]);

      if (prevDetail) {
        queryClient.setQueryData(["board", board.id, "detail"], {
          ...prevDetail,
          privacy: next,
        });
      }
      if (prevBoard) {
        queryClient.setQueryData(["board", board.id], {
          ...prevBoard,
          privacy: next,
        });
      }

      return { prevDetail, prevBoard };
    },
    onError: (error: any, _vars, ctx) => {
      if (ctx?.prevDetail) queryClient.setQueryData(["board", board.id, "detail"], ctx.prevDetail);
      if (ctx?.prevBoard) queryClient.setQueryData(["board", board.id], ctx.prevBoard);

      const apiError = error.response?.data?.error;
      toast.error(
        apiError?.message
          ? `${apiError.message} (${apiError.code ?? "ERROR"})`
          : "Không thể cập nhật quyền xem board"
      );
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["board", board.id, "detail"] }),
        queryClient.invalidateQueries({ queryKey: ["board", board.id] }),
        // If workspace board list shows privacy icons/text, keep it fresh too.
        queryClient.invalidateQueries({ queryKey: ["boards", "workspace", board.workspaceId] }),
      ]);
      toast.success("Đã cập nhật quyền xem board");
    },
  });

  const getInitials = (name: string) => {
    return name
      .split(" ")
      .map((n) => n[0])
      .join("")
      .toUpperCase()
      .slice(0, 2);
  };

  const handleExportBoard = async () => {
    try {
      toast.info("Đang xuất dữ liệu Board...");
      const data = await boardsApi.exportBoard(board.id);
      const jsonString = `data:text/json;charset=utf-8,${encodeURIComponent(JSON.stringify(data, null, 2))}`;
      const downloadAnchor = document.createElement("a");
      downloadAnchor.setAttribute("href", jsonString);
      downloadAnchor.setAttribute("download", `teamhub-board-${board.name.toLowerCase().replace(/\s+/g, "-")}.json`);
      document.body.appendChild(downloadAnchor);
      downloadAnchor.click();
      downloadAnchor.remove();
      toast.success("Đã tải xuống file sao lưu Board (JSON)!");
    } catch {
      toast.error("Không thể xuất dữ liệu Board");
    }
  };

  const viewModeMeta: Record<ViewMode, { label: string; icon: React.ReactNode }> = {
    kanban: { label: "Kanban", icon: <LayoutGrid className="h-4 w-4" /> },
    timeline: { label: "Timeline", icon: <CalendarIcon className="h-4 w-4" /> },
    table: { label: "Bảng", icon: <TableIcon className="h-4 w-4" /> },
    calendar: { label: "Lịch", icon: <CalendarDays className="h-4 w-4" /> },
  };

  return (
    <div className="border-b border-white/20 bg-black/15 backdrop-blur-xs">
      <div className="flex items-center justify-between px-2.5 sm:px-4 py-2 gap-1.5 sm:gap-2">
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => navigate(`/workspaces/${board.workspaceId}`)}
            className="h-8 w-8 text-white hover:bg-white/20 shrink-0"
            title="Quay lại Workspace"
            aria-label="Quay lại Workspace"
          >
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div className="flex items-center gap-1 min-w-0 flex-1">
            <h1 className="text-sm sm:text-lg font-bold text-white truncate" title={board.name}>
              {board.name}
            </h1>
            <Button
              variant="ghost"
              size="icon"
              className={
                "hidden sm:inline-flex h-7 w-7 text-white hover:bg-white/20 shrink-0 " +
                (!canToggleVisibility ? "opacity-50" : "")
              }
              onClick={() => {
                if (!canToggleVisibility) {
                  toast.error(toggleDisabledReason ?? "Bạn không đủ quyền đổi visibility của board");
                  return;
                }
                toggleVisibilityMutation.mutate();
              }}
              disabled={toggleVisibilityMutation.isPending}
              title={
                !canToggleVisibility
                  ? toggleDisabledReason ?? "Bạn không có quyền đổi visibility"
                  : visibility === "WORKSPACE"
                    ? "Board đang PUBLIC trong workspace"
                    : "Board đang PRIVATE"
              }
            >
              {visibility === "WORKSPACE" ? (
                <Unlock className="h-3.5 w-3.5" />
              ) : (
                <Lock className="h-3.5 w-3.5" />
              )}
            </Button>
          </div>
        </div>

        {/* Single Taskbar Controls */}
        <div className="flex items-center gap-1.5 shrink-0">
          {/* 1-Button View Mode Dropdown */}
          {onViewModeChange ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="secondary"
                  size="sm"
                  className="h-8 px-2 sm:px-2.5 text-xs gap-1.5"
                  title={`Chế độ xem: ${viewModeMeta[viewMode].label}`}
                >
                  {viewModeMeta[viewMode].icon}
                  <span className="hidden sm:inline">{viewModeMeta[viewMode].label}</span>
                  <ChevronDown className="h-3 w-3 opacity-70" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-40">
                {(["kanban", "timeline", "table", "calendar"] as ViewMode[]).map((mode) => (
                  <DropdownMenuItem
                    key={mode}
                    onClick={() => onViewModeChange(mode)}
                    className="flex items-center justify-between"
                  >
                    <span className="flex items-center gap-2">
                      {viewModeMeta[mode].icon}
                      {viewModeMeta[mode].label}
                    </span>
                    {viewMode === mode ? <Check className="h-3.5 w-3.5 text-primary" /> : null}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}

          {/* Filter Dialog Trigger + Quick Clear */}
          {onOpenFilterDialog ? (
            <div className="flex items-center">
              <Button
                variant={activeFilterCount > 0 ? "default" : "secondary"}
                size="sm"
                onClick={onOpenFilterDialog}
                className={`h-8 px-2 sm:px-2.5 text-xs ${
                  activeFilterCount > 0 && onClearFilters ? "rounded-r-none" : ""
                }`}
                title="Lọc thẻ"
              >
                <SlidersHorizontal className="h-3.5 w-3.5 sm:mr-1.5" />
                <span className="hidden sm:inline">Lọc</span>
                {activeFilterCount > 0 ? (
                  <span className="ml-1 rounded-full bg-white/25 px-1.5 py-0 text-[10px] font-bold">
                    {activeFilterCount}
                  </span>
                ) : null}
              </Button>
              {activeFilterCount > 0 && onClearFilters ? (
                <Button
                  variant="default"
                  size="icon"
                  onClick={onClearFilters}
                  className="h-8 w-7 rounded-l-none border-l border-white/20 px-0"
                  title="Xóa bộ lọc"
                  aria-label="Xóa bộ lọc"
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              ) : null}
            </div>
          ) : null}

          {/* Sprint Dialog Trigger */}
          {onOpenSprintDialog ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                const hasSprints = (board.sprints?.length ?? 0) > 0;
                if (!canManageSprints && !hasSprints) {
                  toast.error("Bạn không đủ quyền để quản lý Sprint");
                  return;
                }
                onOpenSprintDialog();
              }}
              title="Quản lý / Chọn Sprint"
              className={`h-8 px-2 sm:px-2.5 text-xs ${
                !canManageSprints && (board.sprints?.length ?? 0) === 0 ? "opacity-50" : ""
              }`}
            >
              <Zap className="h-3.5 w-3.5 sm:mr-1.5" />
              <span className="hidden sm:inline">{sprintButtonLabel || "Sprint"}</span>
            </Button>
          ) : null}

          {/* Mobile Chat Trigger (< sm, replaces floating FAB) */}
          {onOpenChat ? (
            <Button
              variant="secondary"
              size="icon"
              onClick={onOpenChat}
              className="h-8 w-8 sm:hidden"
              title="Chat nhóm"
              aria-label="Chat nhóm"
            >
              <MessageCircle className="h-4 w-4" />
            </Button>
          ) : null}

          {/* Mobile/Tablet Overflow Menu (< xl) */}
          <div className="flex xl:hidden items-center">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="secondary" size="icon" className="h-8 w-8" aria-label="Menu bảng">
                  <MoreVertical className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuItem
                  className="sm:hidden"
                  onClick={() => {
                    if (!canToggleVisibility) {
                      toast.error(toggleDisabledReason ?? "Bạn không đủ quyền đổi visibility của board");
                      return;
                    }
                    toggleVisibilityMutation.mutate();
                  }}
                >
                  {visibility === "WORKSPACE" ? (
                    <Unlock className="mr-2 h-4 w-4" />
                  ) : (
                    <Lock className="mr-2 h-4 w-4" />
                  )}
                  {visibility === "WORKSPACE" ? "Chế độ: Public" : "Chế độ: Private"}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setIsMembersOpen(true)}>
                  <Users className="mr-2 h-4 w-4" />
                  Thành viên
                </DropdownMenuItem>
                {onOpenAiAgent ? (
                  <DropdownMenuItem onClick={onOpenAiAgent}>
                    <Sparkles className="mr-2 h-4 w-4 text-primary" />
                    AI Tạo thẻ
                  </DropdownMenuItem>
                ) : null}
                <DropdownMenuItem
                  onClick={() => {
                    if (!canUpdateBoardSettings) {
                      toast.error("Bạn không đủ quyền để đổi màu nền board");
                      return;
                    }
                    setIsBackgroundOpen(true);
                  }}
                >
                  <Palette className="mr-2 h-4 w-4" />
                  Màu nền
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => {
                    if (!canManageLabelsTopics) {
                      toast.error("Bạn không đủ quyền để quản lý labels");
                      return;
                    }
                    setIsLabelsOpen(true);
                  }}
                >
                  <Tag className="mr-2 h-4 w-4" />
                  Labels
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => {
                    if (!canManageLabelsTopics) {
                      toast.error("Bạn không đủ quyền để quản lý chủ đề");
                      return;
                    }
                    setIsTopicsOpen(true);
                  }}
                >
                  <FolderKanban className="mr-2 h-4 w-4" />
                  Chủ đề
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={() => {
                    if (!canViewAnalytics) {
                      toast.error("Bạn không có quyền xem thống kê board này");
                      return;
                    }
                    navigate(`/boards/${board.id}/analytics`);
                  }}
                >
                  <BarChart3 className="mr-2 h-4 w-4" />
                  Thống kê
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setIsActivityOpen(true)}>
                  <History className="mr-2 h-4 w-4" />
                  Nhật ký
                </DropdownMenuItem>
                <DropdownMenuItem onClick={handleExportBoard}>
                  <Download className="mr-2 h-4 w-4 text-emerald-600" />
                  Xuất JSON
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          {/* Desktop Inline Actions (>= xl) */}
          <div className="hidden xl:flex items-center gap-1.5">
            {onOpenAiAgent ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={onOpenAiAgent}
                title="AI Agent tạo đồng loạt thẻ từ tài liệu hoặc yêu cầu"
                className="h-8 px-2.5 text-xs"
              >
                <Sparkles className="mr-1.5 h-3.5 w-3.5 text-primary" />
                AI Agent
              </Button>
            ) : null}
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                if (!canUpdateBoardSettings) {
                  toast.error("Bạn không đủ quyền để đổi màu nền board");
                  return;
                }
                setIsBackgroundOpen(true);
              }}
              title="Đổi màu nền board"
              className={`h-8 px-2.5 text-xs ${!canUpdateBoardSettings ? "opacity-50" : ""}`}
            >
              <Palette className="mr-1.5 h-3.5 w-3.5" />
              Màu nền
            </Button>

            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                if (!canManageLabelsTopics) {
                  toast.error("Bạn không đủ quyền để quản lý labels");
                  return;
                }
                setIsLabelsOpen(true);
              }}
              title="Xem/Tạo labels cho board"
              className={`h-8 px-2.5 text-xs ${!canManageLabelsTopics ? "opacity-50" : ""}`}
            >
              <Tag className="mr-1.5 h-3.5 w-3.5" />
              Labels
            </Button>

            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                if (!canManageLabelsTopics) {
                  toast.error("Bạn không đủ quyền để quản lý chủ đề");
                  return;
                }
                setIsTopicsOpen(true);
              }}
              title="Xem/Tạo chủ đề cho board"
              className={`h-8 px-2.5 text-xs ${!canManageLabelsTopics ? "opacity-50" : ""}`}
            >
              <FolderKanban className="mr-1.5 h-3.5 w-3.5" />
              Chủ đề
            </Button>

            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                if (!canViewAnalytics) {
                  toast.error("Bạn không có quyền xem thống kê board này");
                  return;
                }
                navigate(`/boards/${board.id}/analytics`);
              }}
              title="Xem thống kê board"
              className={`h-8 px-2.5 text-xs ${!canViewAnalytics ? "opacity-50" : ""}`}
            >
              <BarChart3 className="mr-1.5 h-3.5 w-3.5" />
              Thống kê
            </Button>

            <Button
              variant="secondary"
              size="sm"
              onClick={handleExportBoard}
              title="Xuất file sao lưu dữ liệu Board (JSON)"
              className="h-8 px-2.5 text-xs"
            >
              <Download className="mr-1.5 h-3.5 w-3.5 text-emerald-600" />
              Xuất JSON
            </Button>

            <Button
              variant="secondary"
              size="sm"
              onClick={() => setIsActivityOpen(true)}
              title="Xem nhật ký hoạt động trên board"
              className="h-8 px-2.5 text-xs"
            >
              <History className="mr-1.5 h-3.5 w-3.5 text-primary" />
              Nhật ký
            </Button>

            <Button
              variant="secondary"
              size="sm"
              onClick={() => setIsMembersOpen(true)}
              className="h-8 px-2.5 text-xs"
            >
              <Users className="mr-1.5 h-3.5 w-3.5" />
              Thành viên
            </Button>
          </div>

          {/* Owner & Admin Avatars (outermost right) */}
          {leaderMembers.length > 0 ? (
            <button
              type="button"
              onClick={() => setIsMembersOpen(true)}
              className="hidden sm:flex -space-x-2 pl-1 shrink-0"
              title={leaderMembers.map((m) => `${m.role}: ${m.user.displayName}`).join(" • ")}
            >
              {leaderMembers.slice(0, 4).map((m) => (
                <Avatar
                  key={m.id}
                  className="h-8 w-8 border-2 border-white shadow-xs"
                  title={`${m.role}: ${m.user.displayName}`}
                >
                  {m.user.avatarUrl ? (
                    <AvatarImage src={m.user.avatarUrl} alt={m.user.displayName} />
                  ) : null}
                  <AvatarFallback className="bg-blue-600 text-[11px] text-white">
                    {getInitials(m.user.displayName)}
                  </AvatarFallback>
                </Avatar>
              ))}
              {leaderMembers.length > 4 ? (
                <div className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-white bg-slate-800 text-[10px] font-semibold text-white">
                  +{leaderMembers.length - 4}
                </div>
              ) : null}
            </button>
          ) : null}
        </div>
      </div>

      <BoardActivityDialog
        boardId={board.id}
        open={isActivityOpen}
        onOpenChange={setIsActivityOpen}
      />

      <BoardMembersDialog
        boardId={board.id}
        workspaceId={board.workspaceId}
        open={isMembersOpen}
        onOpenChange={setIsMembersOpen}
      />

      <BoardBackgroundDialog
        board={board}
        open={isBackgroundOpen}
        onOpenChange={setIsBackgroundOpen}
      />

      <BoardLabelsDialog boardId={board.id} open={isLabelsOpen} onOpenChange={setIsLabelsOpen} />
      <BoardTopicsDialog boardId={board.id} open={isTopicsOpen} onOpenChange={setIsTopicsOpen} />
    </div>
  );
};
