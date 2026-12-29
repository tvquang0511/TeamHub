import React, { useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileUp,
  Info,
  Loader2,
  MessageSquare,
  Plus,
  Send,
  Trash2,
  Wrench,
} from "lucide-react";
import { toast } from "sonner";

import {
  boardsApi,
  type AiAgentCheck,
  type AiAgentStepTrace,
  type AiAgentStopReason,
  type AiDraftCard,
  type BulkCardPlan,
} from "../../../api/boards.api";
import type { BoardDetail } from "../../../types/api";
import { Button } from "../../../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../../../components/ui/dialog";
import { Input } from "../../../components/ui/input";
import { Textarea } from "../../../components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../../components/ui/select";
import { getToastErrorMessage } from "../../../lib/apiError";

interface ChatMsg {
  id: string;
  role: "user" | "assistant";
  content: string;
  displayPreview?: string;
  diffSummary?: string[];
  checks?: AiAgentCheck[];
  trace?: AiAgentStepTrace[];
  stopReason?: AiAgentStopReason;
  provider?: string;
}

const STOP_REASON_BADGE: Record<AiAgentStopReason, { label: string; cls: string }> = {
  AWAITING_HUMAN_APPROVAL: { label: "Chờ bạn chốt", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  ANSWERED: { label: "Đã trả lời", cls: "bg-blue-50 text-blue-700 border-blue-200" },
  NEED_CLARIFICATION: { label: "Cần làm rõ", cls: "bg-amber-50 text-amber-700 border-amber-200" },
  MAX_STEPS_REACHED: { label: "Đạt giới hạn bước", cls: "bg-amber-50 text-amber-700 border-amber-200" },
  TIMEOUT: { label: "Hết thời gian", cls: "bg-rose-50 text-rose-700 border-rose-200" },
  PROVIDER_BUDGET_EXCEEDED: { label: "Hết hạn mức AI", cls: "bg-rose-50 text-rose-700 border-rose-200" },
  FAILED: { label: "Lỗi", cls: "bg-rose-50 text-rose-700 border-rose-200" },
};

interface BoardAiAgentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  board: BoardDetail;
  defaultSprintId?: string | null;
}

export const BoardAiAgentDialog: React.FC<BoardAiAgentDialogProps> = ({
  open,
  onOpenChange,
  board,
  defaultSprintId = null,
}) => {
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const sortedLists = useMemo(
    () => [...(board.lists ?? [])].sort((a, b) => a.position - b.position),
    [board.lists],
  );
  const sprints = board.sprints ?? [];

  const [defaultListId, setDefaultListId] = useState<string>(() => sortedLists[0]?.id ?? "");
  const [sprintId, setSprintId] = useState<string | null>(defaultSprintId);
  const [sessionId, setSessionId] = useState<string | undefined>(undefined);
  const [inputText, setInputText] = useState("");
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [plan, setPlan] = useState<BulkCardPlan | null>(null);
  const [expandedCards, setExpandedCards] = useState<Record<string, boolean>>({});
  const [expandedTraces, setExpandedTraces] = useState<Record<string, boolean>>({});
  const [mobileTab, setMobileTab] = useState<"chat" | "plan">("chat");

  const effectiveDefaultListId =
    defaultListId && sortedLists.some((l) => l.id === defaultListId)
      ? defaultListId
      : sortedLists[0]?.id ?? "";

  const agentTurnMutation = useMutation({
    mutationFn: (vars: { message: string }) =>
      boardsApi.aiAgentTurn(board.id, {
        sessionId,
        message: vars.message,
        defaultListId: effectiveDefaultListId || undefined,
        sprintId,
        currentPlan: plan,
        history: messages.slice(-6).map((m) => ({
          role: m.role,
          content: m.content.slice(0, 3500),
        })),
      }),
    onSuccess: (res) => {
      setSessionId(res.sessionId);
      const hadPlan = Boolean(plan);
      if (res.plan) {
        setPlan(res.plan);
      }
      setMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          content: res.assistantMessage,
          diffSummary: res.diffSummary,
          checks: res.checks,
          trace: res.trace,
          stopReason: res.stopReason,
          provider: res.provider,
        },
      ]);
      if (!hadPlan && res.plan && res.stopReason === "AWAITING_HUMAN_APPROVAL") {
        setMobileTab("plan");
      }
    },
    onError: (err) => {
      toast.error(getToastErrorMessage(err, "AI Agent không thể xử lý yêu cầu"));
    },
  });

  const executeMutation = useMutation({
    mutationFn: (approvedPlan: BulkCardPlan) => boardsApi.aiExecuteCards(board.id, approvedPlan, sessionId),
    onSuccess: async (res) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["board", board.id, "detail"] }),
        queryClient.invalidateQueries({ queryKey: ["topics", "board", board.id] }),
        queryClient.invalidateQueries({ queryKey: ["labels", "board", board.id] }),
      ]);
      toast.success(
        `Đã tạo ${res.createdCardsCount} thẻ (${res.createdChecklistItemsCount} mục checklist` +
          (res.createdSprintName ? `, Sprint mới "${res.createdSprintName}"` : "") +
          (res.createdTopicsCount > 0 ? `, ${res.createdTopicsCount} chủ đề mới` : "") +
          (res.createdLabelsCount > 0 ? `, ${res.createdLabelsCount} nhãn mới` : "") +
          ")!",
      );
      resetAndClose();
    },
    onError: (err) => {
      toast.error(getToastErrorMessage(err, "Không thể tạo đồng loạt thẻ"));
    },
  });

  const resetAndClose = () => {
    setSessionId(undefined);
    setInputText("");
    setMessages([]);
    setPlan(null);
    setExpandedCards({});
    setExpandedTraces({});
    setMobileTab("chat");
    onOpenChange(false);
  };

  const handleSend = (customMessage?: string) => {
    const text = (customMessage ?? inputText).trim();
    if (!text || agentTurnMutation.isPending) return;

    const preview =
      text.length > 260 ? `${text.slice(0, 260).trimEnd()}… (${text.length.toLocaleString()} ký tự)` : text;

    setMessages((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        role: "user",
        content: text,
        displayPreview: preview,
      },
    ]);
    if (!customMessage) setInputText("");
    agentTurnMutation.mutate({ message: text });
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      setInputText(text);
      toast.success(`Đã nạp file "${file.name}" (${text.length.toLocaleString()} ký tự)`);
    } catch {
      toast.error("Không thể đọc file");
    } finally {
      e.target.value = "";
    }
  };

  const updateCard = (tempId: string, patch: Partial<AiDraftCard>) => {
    setPlan((prev) =>
      prev
        ? {
            ...prev,
            cards: prev.cards.map((c) => (c.tempId === tempId ? { ...c, ...patch } : c)),
          }
        : prev,
    );
  };

  const updateTagColor = (kind: "topics" | "labels", name: string, color: string) => {
    setPlan((prev) =>
      prev
        ? {
            ...prev,
            [kind]: prev[kind].map((t) => (t.name === name ? { ...t, color } : t)),
          }
        : prev,
    );
  };

  const selectedCards = plan?.cards.filter((c) => c.selected) ?? [];
  const totalSelectedChecklistItems = selectedCards.reduce(
    (sum, c) => sum + c.checklists.reduce((s, cl) => s + cl.items.length, 0),
    0,
  );

  const quickPrompts = plan
    ? [
        "Rải hạn chót các thẻ trong tuần sau cho Sprint mới",
        "Bỏ thẻ tổng kết / Overall Criteria ở cuối",
        "Viết gọn lại phần mô tả của các thẻ",
      ]
    : [
        "Kiểm tra các thẻ đang quá hạn trên bảng",
        "Tóm tắt tình hình hiện tại của Board",
      ];

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && (agentTurnMutation.isPending || executeMutation.isPending)) return;
        onOpenChange(next);
      }}
    >
      <DialogContent className="w-[calc(100vw-1rem)] sm:w-full sm:max-w-6xl h-[90dvh] p-0 flex flex-col overflow-hidden gap-0">
        {/* Header */}
        <DialogHeader className="px-4 sm:px-6 py-3.5 border-b shrink-0 bg-muted/30">
          <div className="flex items-center justify-between gap-3 pr-6">
            <div className="min-w-0">
              <DialogTitle className="text-base truncate">
                AI Board Agent — Lập kế hoạch & Tạo thẻ đồng loạt
              </DialogTitle>
              <DialogDescription className="text-xs truncate">
                Agent phân tích & tự kiểm tra — chỉ tạo thẻ thật sau khi bạn kiểm tra và bấm Chốt
              </DialogDescription>
            </div>
            {plan || messages.length > 0 ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 text-xs shrink-0 hidden sm:inline-flex"
                onClick={() => {
                  setSessionId(undefined);
                  setPlan(null);
                  setMessages([]);
                  setExpandedCards({});
                  setExpandedTraces({});
                }}
              >
                Phiên mới
              </Button>
            ) : null}
          </div>
        </DialogHeader>

        {/* Mobile Tab Switcher (< md) */}
        <div className="grid grid-cols-2 gap-1 p-2 border-b bg-muted/20 md:hidden shrink-0">
          <button
            type="button"
            onClick={() => setMobileTab("chat")}
            className={`py-1.5 rounded-md text-xs font-medium transition-colors ${
              mobileTab === "chat"
                ? "bg-primary text-primary-foreground shadow-2xs"
                : "text-muted-foreground hover:bg-muted"
            }`}
          >
            1. Chat với Agent
          </button>
          <button
            type="button"
            onClick={() => setMobileTab("plan")}
            className={`py-1.5 rounded-md text-xs font-medium transition-colors ${
              mobileTab === "plan"
                ? "bg-primary text-primary-foreground shadow-2xs"
                : "text-muted-foreground hover:bg-muted"
            }`}
          >
            2. Kiểm tra & Chốt ({selectedCards.length})
          </button>
        </div>

        {/* Main Split-Pane Workspace */}
        <div className="flex-1 min-h-0 grid md:grid-cols-12 overflow-hidden">
          {/* LEFT PANE: Conversational Agent Chat */}
          <div
            className={`md:col-span-5 flex flex-col min-h-0 md:border-r bg-slate-50/50 ${
              mobileTab === "chat" ? "flex" : "hidden md:flex"
            }`}
          >
            <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3">
              {messages.length === 0 ? (
                <div className="rounded-xl border border-dashed bg-white p-4 space-y-2.5 text-xs text-muted-foreground">
                  <div className="flex items-center gap-2 font-semibold text-foreground text-sm">
                    <Bot className="h-4 w-4 text-primary" />
                    Bắt đầu với AI Board Agent
                  </div>
                  <p>
                    Dán tài liệu lộ trình Markdown (có <code className="rounded bg-muted px-1">## CARD</code>,{" "}
                    <code className="rounded bg-muted px-1">Topic</code>,{" "}
                    <code className="rounded bg-muted px-1">Labels</code>,{" "}
                    <code className="rounded bg-muted px-1">Checklist</code>,{" "}
                    <code className="rounded bg-muted px-1">Comment template</code>) hoặc gõ yêu cầu tự do bên dưới.
                  </p>
                  <p>
                    Agent sẽ bóc tách, đối chiếu Topic/Label đang có trên bảng và hiển thị bản nháp ở cột bên phải để bạn{" "}
                    <strong>kiểm tra, chat chỉnh sửa thêm và chốt</strong> trước khi tạo.
                  </p>
                </div>
              ) : (
                messages.map((m) => (
                  <div
                    key={m.id}
                    className={`flex flex-col gap-1.5 ${m.role === "user" ? "items-end" : "items-start"}`}
                  >
                    <div
                      className={`max-w-[92%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                        m.role === "user"
                          ? "bg-primary text-primary-foreground"
                          : "bg-white border shadow-2xs text-foreground"
                      }`}
                    >
                      {m.role === "assistant" ? (
                        <div className="flex flex-wrap items-center gap-1.5 mb-1.5 text-[11px] font-semibold text-primary">
                          <Bot className="h-3.5 w-3.5" />
                          <span>Board Agent</span>
                          {m.provider ? (
                            <span className="rounded bg-primary/10 px-1.5 py-0 text-[10px] font-medium">
                              {m.provider}
                            </span>
                          ) : null}
                          {m.stopReason ? (
                            <span
                              className={`rounded border px-1.5 py-0 text-[10px] font-medium ${STOP_REASON_BADGE[m.stopReason].cls}`}
                            >
                              {STOP_REASON_BADGE[m.stopReason].label}
                            </span>
                          ) : null}
                        </div>
                      ) : null}

                      {/* Collapsible Agent Execution Trace Timeline */}
                      {m.trace && m.trace.length > 0 ? (
                        <div className="mb-2 rounded-lg border bg-slate-50/80 text-[11px]">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedTraces((prev) => ({ ...prev, [m.id]: !prev[m.id] }))
                            }
                            className="w-full flex items-center justify-between px-2.5 py-1.5 text-left font-medium text-slate-700 hover:bg-slate-100/70 rounded-lg"
                          >
                            <span className="flex items-center gap-1.5">
                              <Wrench className="h-3 w-3 text-primary" />
                              Quá trình suy luận ({m.trace.length} bước ·{" "}
                              {(
                                m.trace.reduce((s, t) => s + t.durationMs, 0) / 1000
                              ).toFixed(1)}
                              s)
                            </span>
                            {expandedTraces[m.id] ? (
                              <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
                            )}
                          </button>
                          {expandedTraces[m.id] ? (
                            <div className="border-t px-2.5 py-2 space-y-2">
                              {m.trace.map((st, idx) => (
                                <div key={idx} className="space-y-0.5 border-l-2 border-primary/30 pl-2">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="font-mono font-semibold text-slate-800">
                                      #{st.step} {st.toolName}
                                    </span>
                                    <span
                                      className={`text-[10px] ${
                                        st.status === "ok" ? "text-emerald-600" : "text-amber-600"
                                      }`}
                                    >
                                      {st.status === "ok" ? "OK" : "Tự sửa"} · {st.durationMs}ms
                                    </span>
                                  </div>
                                  {st.thought ? (
                                    <div className="text-[10px] italic text-muted-foreground">
                                      Suy luận: {st.thought}
                                    </div>
                                  ) : null}
                                  <div className="text-[10px] text-slate-600">
                                    → {st.observationSummary}
                                  </div>
                                </div>
                              ))}
                            </div>
                          ) : null}
                        </div>
                      ) : null}

                      <div>{m.displayPreview ?? m.content}</div>

                      {m.diffSummary && m.diffSummary.length > 0 ? (
                        <div className="mt-2 pt-2 border-t space-y-1">
                          {m.diffSummary.map((d, idx) => (
                            <div key={idx} className="text-[11px] text-muted-foreground">
                              • {d}
                            </div>
                          ))}
                        </div>
                      ) : null}

                      {m.checks && m.checks.length > 0 ? (
                        <div className="mt-2 pt-2 border-t space-y-1">
                          {m.checks.map((ck, idx) => (
                            <div key={idx} className="flex items-start gap-1.5 text-[11px]">
                              {ck.level === "ok" ? (
                                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0 mt-0.5" />
                              ) : ck.level === "warning" ? (
                                <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0 mt-0.5" />
                              ) : (
                                <Info className="h-3.5 w-3.5 text-blue-600 shrink-0 mt-0.5" />
                              )}
                              <span>{ck.message}</span>
                            </div>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  </div>
                ))
              )}

              {agentTurnMutation.isPending ? (
                <div className="flex items-center gap-2 rounded-xl border bg-white px-3.5 py-2.5 text-xs text-muted-foreground w-fit">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                  <span>Agent đang phân tích & tự kiểm tra bản nháp...</span>
                </div>
              ) : null}
            </div>

            {/* Quick follow-up chips */}
            {quickPrompts.length > 0 && !agentTurnMutation.isPending ? (
              <div className="px-3 pt-2 flex flex-wrap gap-1.5 border-t bg-white/70">
                {quickPrompts.map((qp) => (
                  <button
                    key={qp}
                    type="button"
                    onClick={() => handleSend(qp)}
                    className="rounded-full border bg-white px-2.5 py-1 text-[11px] text-slate-700 hover:bg-accent transition-colors"
                  >
                    {qp}
                  </button>
                ))}
              </div>
            ) : null}

            {/* Input composer */}
            <div className="p-3 border-t bg-white space-y-2 shrink-0">
              <Textarea
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                placeholder={
                  plan
                    ? "Nhắn Agent chỉnh sửa bản nháp (vd: Bỏ Card 07, đổi Topic Card 05, chuyển sang cột khác)..."
                    : "Dán nội dung Markdown lộ trình hoặc mô tả kế hoạch dự án..."
                }
                rows={plan ? 3 : 5}
                className={`field-sizing-fixed text-xs resize-none overflow-y-auto ${
                  plan ? "h-20 max-h-24" : "h-32 max-h-40"
                }`}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                    e.preventDefault();
                    handleSend();
                  }
                }}
              />
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".md,.txt,text/markdown,text/plain"
                    className="hidden"
                    onChange={handleFileUpload}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 text-xs"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={agentTurnMutation.isPending}
                  >
                    <FileUp className="mr-1.5 h-3.5 w-3.5" />
                    Nạp .md
                  </Button>
                </div>

                <Button
                  type="button"
                  size="sm"
                  className="h-8 text-xs"
                  disabled={!inputText.trim() || agentTurnMutation.isPending}
                  onClick={() => handleSend()}
                >
                  {agentTurnMutation.isPending ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Send className="mr-1.5 h-3.5 w-3.5" />
                  )}
                  {plan ? "Gửi yêu cầu sửa" : "Phân tích & Lập kế hoạch"}
                </Button>
              </div>
            </div>
          </div>

          {/* RIGHT PANE: Interactive Draft Plan Inspector & Human Approval Gate */}
          <div
            className={`md:col-span-7 flex flex-col min-h-0 bg-white ${
              mobileTab === "plan" ? "flex" : "hidden md:flex"
            }`}
          >
            {/* Global Target Defaults */}
            <div className="px-4 py-2.5 border-b bg-muted/20 flex flex-wrap items-center gap-2 text-xs shrink-0">
              <div className="flex items-center gap-1.5">
                <span className="text-muted-foreground font-medium">Cột mặc định:</span>
                <Select
                  value={effectiveDefaultListId}
                  onValueChange={(val) => {
                    setDefaultListId(val);
                    setPlan((prev) =>
                      prev
                        ? {
                            ...prev,
                            defaultListId: val,
                            cards: prev.cards.map((c) =>
                              c.listId === prev.defaultListId ? { ...c, listId: val } : c,
                            ),
                          }
                        : prev,
                    );
                  }}
                >
                  <SelectTrigger className="h-7 w-36 text-xs bg-white">
                    <SelectValue placeholder="Chọn cột" />
                  </SelectTrigger>
                  <SelectContent>
                    {sortedLists.map((l) => (
                      <SelectItem key={l.id} value={l.id}>
                        {l.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {sprints.length > 0 ? (
                <div className="flex items-center gap-1.5">
                  <span className="text-muted-foreground font-medium">Sprint:</span>
                  <Select
                    value={sprintId ?? "__none__"}
                    onValueChange={(val) => {
                      const nextSprint = val === "__none__" ? null : val;
                      setSprintId(nextSprint);
                      setPlan((prev) => (prev ? { ...prev, sprintId: nextSprint } : prev));
                    }}
                  >
                    <SelectTrigger className="h-7 w-40 text-xs bg-white">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">Không gán Sprint</SelectItem>
                      {sprints.map((s) => (
                        <SelectItem key={s.id} value={s.id}>
                          {s.name} {s.status === "ACTIVE" ? "(Đang chạy)" : "(Cũ)"}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ) : null}

              {plan ? (
                <div className="ml-auto font-mono text-[11px] text-slate-700 font-semibold">
                  {selectedCards.length}/{plan.cards.length} thẻ · {totalSelectedChecklistItems} checklist
                </div>
              ) : null}
            </div>

            {/* Draft Body */}
            <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
              {!plan ? (
                <div className="h-full flex flex-col items-center justify-center text-center text-muted-foreground p-6 space-y-2">
                  <div className="text-sm font-medium text-foreground">Chưa có bản nháp kế hoạch</div>
                  <p className="text-xs max-w-sm">
                    Hãy gửi tài liệu hoặc yêu cầu ở cột bên trái. Bản nháp chi tiết từng thẻ sẽ hiện ở đây để bạn kiểm tra và tinh chỉnh trước khi chốt tạo.
                  </p>
                </div>
              ) : (
                <>
                  {/* Planned New Sprint Banner */}
                  {plan.plannedSprint ? (
                    <div className="rounded-lg border border-indigo-200 bg-indigo-50/70 p-3 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-indigo-900">
                          Sẽ tạo Sprint mới & gán toàn bộ thẻ vào:
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setPlan((prev) => (prev ? { ...prev, plannedSprint: null } : prev))
                          }
                          className="text-[11px] text-rose-600 hover:underline"
                        >
                          Huỷ tạo Sprint mới
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <Input
                          value={plan.plannedSprint.name}
                          onChange={(e) =>
                            setPlan((prev) =>
                              prev && prev.plannedSprint
                                ? { ...prev, plannedSprint: { ...prev.plannedSprint, name: e.target.value } }
                                : prev,
                            )
                          }
                          placeholder="Tên Sprint..."
                          className="h-7 text-xs bg-white"
                        />
                        <input
                          type="date"
                          value={plan.plannedSprint.startDate.slice(0, 10)}
                          onChange={(e) =>
                            setPlan((prev) =>
                              prev && prev.plannedSprint
                                ? { ...prev, plannedSprint: { ...prev.plannedSprint, startDate: e.target.value } }
                                : prev,
                            )
                          }
                          className="h-7 rounded-md border bg-white px-2 text-xs"
                        />
                        <Select
                          value={String(plan.plannedSprint.durationWeeks)}
                          onValueChange={(v) =>
                            setPlan((prev) =>
                              prev && prev.plannedSprint
                                ? { ...prev, plannedSprint: { ...prev.plannedSprint, durationWeeks: Number(v) } }
                                : prev,
                            )
                          }
                        >
                          <SelectTrigger className="h-7 text-xs bg-white">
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
                  ) : null}

                  {/* Topics & Labels preview with inline color customization */}
                  {(plan.topics.length > 0 || plan.labels.length > 0) ? (
                    <div className="rounded-lg border bg-slate-50/70 p-3 space-y-2 text-xs">
                      {plan.topics.length > 0 ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-muted-foreground mr-1">Chủ đề:</span>
                          {plan.topics.map((t) => (
                            <label
                              key={t.name}
                              className="inline-flex items-center gap-1.5 rounded-full border bg-white px-2 py-0.5 text-[11px] cursor-pointer"
                              title={t.status === "new" ? "Bấm chấm màu để đổi màu Topic mới" : undefined}
                            >
                              {t.status === "new" ? (
                                <input
                                  type="color"
                                  value={t.color}
                                  onChange={(e) => updateTagColor("topics", t.name, e.target.value)}
                                  className="h-3.5 w-3.5 cursor-pointer border-0 bg-transparent p-0"
                                />
                              ) : (
                                <span
                                  className="h-2.5 w-2.5 rounded-full shrink-0"
                                  style={{ backgroundColor: t.color }}
                                />
                              )}
                              <span className="font-medium">{t.name}</span>
                              <span className="text-[10px] text-muted-foreground">
                                {t.status === "new"
                                  ? "(Mới)"
                                  : t.status === "unarchive"
                                    ? "(Bật lại)"
                                    : "(Có sẵn)"}
                              </span>
                            </label>
                          ))}
                        </div>
                      ) : null}

                      {plan.labels.length > 0 ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-muted-foreground mr-1">Nhãn:</span>
                          {plan.labels.map((l) => (
                            <label
                              key={l.name}
                              className="inline-flex items-center gap-1.5 rounded-full border bg-white px-2 py-0.5 text-[11px] cursor-pointer"
                            >
                              {l.status === "new" ? (
                                <input
                                  type="color"
                                  value={l.color}
                                  onChange={(e) => updateTagColor("labels", l.name, e.target.value)}
                                  className="h-3.5 w-3.5 cursor-pointer border-0 bg-transparent p-0"
                                />
                              ) : (
                                <span
                                  className="h-2.5 w-2.5 rounded-full shrink-0"
                                  style={{ backgroundColor: l.color }}
                                />
                              )}
                              <span>{l.name}</span>
                              <span className="text-[10px] text-muted-foreground">
                                {l.status === "new"
                                  ? "(Mới)"
                                  : l.status === "unarchive"
                                    ? "(Bật lại)"
                                    : "(Có sẵn)"}
                              </span>
                            </label>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  ) : null}

                  {/* Cards Draft List */}
                  <div className="space-y-2.5">
                    {plan.cards.map((card, idx) => {
                      const isExpanded = Boolean(expandedCards[card.tempId]);
                      const topicObj = plan.topics.find(
                        (t) => t.name.toLowerCase() === card.topicName?.toLowerCase(),
                      );
                      const checklistCount = card.checklists.reduce((s, cl) => s + cl.items.length, 0);

                      return (
                        <div
                          key={card.tempId}
                          className={`rounded-xl border transition-all ${
                            card.selected ? "bg-white border-border" : "bg-muted/30 opacity-55"
                          }`}
                        >
                          {/* Card Summary Row */}
                          <div className="flex items-start gap-2.5 p-3">
                            <input
                              type="checkbox"
                              checked={card.selected}
                              onChange={(e) => updateCard(card.tempId, { selected: e.target.checked })}
                              className="mt-1.5 h-4 w-4 accent-primary cursor-pointer shrink-0"
                            />
                            <div className="flex-1 min-w-0 space-y-1.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-[11px] font-mono text-muted-foreground shrink-0">
                                  #{idx + 1}
                                </span>
                                <Input
                                  value={card.title}
                                  onChange={(e) => updateCard(card.tempId, { title: e.target.value })}
                                  className="h-7 text-xs font-semibold flex-1 min-w-[160px]"
                                />
                                <Select
                                  value={card.listId}
                                  onValueChange={(val) => updateCard(card.tempId, { listId: val })}
                                >
                                  <SelectTrigger className="h-7 w-28 text-[11px]">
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
                                <input
                                  type="date"
                                  value={card.dueAt ? card.dueAt.slice(0, 10) : ""}
                                  onChange={(e) => {
                                    const v = e.target.value;
                                    updateCard(card.tempId, {
                                      dueAt: v ? new Date(`${v}T17:00:00`).toISOString() : null,
                                    });
                                  }}
                                  className="h-7 w-32 rounded-md border bg-white px-1.5 text-[11px]"
                                  title="Ngày hạn chót (hiển thị trên Lịch & Timeline)"
                                />
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                {card.topicName ? (
                                  <span
                                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium text-white"
                                    style={{ backgroundColor: topicObj?.color || "#2563EB" }}
                                  >
                                    {card.topicName}
                                  </span>
                                ) : (
                                  <span className="rounded border px-1.5 py-0.5 text-muted-foreground">
                                    Chưa có chủ đề
                                  </span>
                                )}
                                {card.labelNames.map((lbl) => (
                                  <span
                                    key={lbl}
                                    className="rounded bg-slate-100 border px-1.5 py-0.5 text-slate-700"
                                  >
                                    {lbl}
                                  </span>
                                ))}
                                <span className="text-muted-foreground ml-1">
                                  · {checklistCount} checklist
                                </span>
                                {card.initialComment ? (
                                  <span className="inline-flex items-center gap-0.5 text-muted-foreground">
                                    · <MessageSquare className="h-3 w-3" /> Comment mẫu
                                  </span>
                                ) : null}
                              </div>
                            </div>

                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 shrink-0"
                              onClick={() =>
                                setExpandedCards((prev) => ({
                                  ...prev,
                                  [card.tempId]: !prev[card.tempId],
                                }))
                              }
                              title="Xem / Sửa chi tiết thẻ"
                            >
                              {isExpanded ? (
                                <ChevronDown className="h-4 w-4" />
                              ) : (
                                <ChevronRight className="h-4 w-4" />
                              )}
                            </Button>
                          </div>

                          {/* Expanded Inspector */}
                          {isExpanded ? (
                            <div className="border-t bg-slate-50/60 p-3 space-y-3 text-xs">
                              <div className="space-y-1">
                                <div className="font-semibold text-muted-foreground">Mô tả (Description)</div>
                                <Textarea
                                  value={card.description}
                                  onChange={(e) =>
                                    updateCard(card.tempId, { description: e.target.value })
                                  }
                                  rows={5}
                                  className="field-sizing-fixed h-32 max-h-48 overflow-y-auto text-xs bg-white font-mono"
                                />
                              </div>

                              {/* Checklists */}
                              {card.checklists.map((cl, clIdx) => (
                                <div key={clIdx} className="space-y-1.5 rounded-lg border bg-white p-2.5">
                                  <div className="flex items-center justify-between">
                                    <span className="font-semibold text-slate-800">
                                      {cl.title} ({cl.items.length})
                                    </span>
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="sm"
                                      className="h-6 text-[11px] px-2"
                                      onClick={() => {
                                        const nextChecklists = card.checklists.map((cItem, i) =>
                                          i === clIdx
                                            ? {
                                                ...cItem,
                                                items: [
                                                  ...cItem.items,
                                                  { title: "Mục mới...", isDone: false },
                                                ],
                                              }
                                            : cItem,
                                        );
                                        updateCard(card.tempId, { checklists: nextChecklists });
                                      }}
                                    >
                                      <Plus className="h-3 w-3 mr-1" />
                                      Thêm mục
                                    </Button>
                                  </div>
                                  <div className="space-y-1 max-h-48 overflow-y-auto pr-1">
                                    {cl.items.map((it, itemIdx) => (
                                      <div key={itemIdx} className="flex items-center gap-1.5">
                                        <input
                                          type="checkbox"
                                          checked={it.isDone}
                                          onChange={(e) => {
                                            const nextChecklists = card.checklists.map((cItem, i) =>
                                              i === clIdx
                                                ? {
                                                    ...cItem,
                                                    items: cItem.items.map((x, j) =>
                                                      j === itemIdx
                                                        ? { ...x, isDone: e.target.checked }
                                                        : x,
                                                    ),
                                                  }
                                                : cItem,
                                            );
                                            updateCard(card.tempId, { checklists: nextChecklists });
                                          }}
                                          className="h-3.5 w-3.5 shrink-0"
                                        />
                                        <Input
                                          value={it.title}
                                          onChange={(e) => {
                                            const nextChecklists = card.checklists.map((cItem, i) =>
                                              i === clIdx
                                                ? {
                                                    ...cItem,
                                                    items: cItem.items.map((x, j) =>
                                                      j === itemIdx
                                                        ? { ...x, title: e.target.value }
                                                        : x,
                                                    ),
                                                  }
                                                : cItem,
                                            );
                                            updateCard(card.tempId, { checklists: nextChecklists });
                                          }}
                                          className="h-7 text-xs flex-1"
                                        />
                                        <Button
                                          type="button"
                                          variant="ghost"
                                          size="icon"
                                          className="h-7 w-7 text-muted-foreground hover:text-destructive shrink-0"
                                          onClick={() => {
                                            const nextChecklists = card.checklists.map((cItem, i) =>
                                              i === clIdx
                                                ? {
                                                    ...cItem,
                                                    items: cItem.items.filter((_, j) => j !== itemIdx),
                                                  }
                                                : cItem,
                                            );
                                            updateCard(card.tempId, { checklists: nextChecklists });
                                          }}
                                        >
                                          <Trash2 className="h-3.5 w-3.5" />
                                        </Button>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              ))}

                              {/* Initial comment */}
                              {card.initialComment !== null ? (
                                <div className="space-y-1">
                                  <div className="flex items-center justify-between">
                                    <span className="font-semibold text-muted-foreground">
                                      Comment mẫu (tạo sẵn trong thẻ)
                                    </span>
                                    <button
                                      type="button"
                                      className="text-[11px] text-destructive hover:underline"
                                      onClick={() => updateCard(card.tempId, { initialComment: null })}
                                    >
                                      Bỏ comment mẫu
                                    </button>
                                  </div>
                                  <Textarea
                                    value={card.initialComment}
                                    onChange={(e) =>
                                      updateCard(card.tempId, { initialComment: e.target.value })
                                    }
                                    rows={3}
                                    className="field-sizing-fixed h-20 max-h-32 overflow-y-auto text-xs bg-white"
                                  />
                                </div>
                              ) : null}
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>

            {/* Human Approval Gate Footer */}
            <div className="px-4 py-3 border-t bg-muted/20 flex items-center justify-between gap-2 shrink-0">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onOpenChange(false)}
                disabled={executeMutation.isPending}
              >
                Đóng
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={!plan || selectedCards.length === 0 || executeMutation.isPending || agentTurnMutation.isPending}
                onClick={() => plan && executeMutation.mutate(plan)}
                className="gap-1.5"
              >
                {executeMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" />
                )}
                {executeMutation.isPending
                  ? "Đang tạo thẻ..."
                  : `Chốt & Tạo ${selectedCards.length} thẻ lên Board`}
              </Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
