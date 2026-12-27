import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Eye, EyeOff, Pencil, Trash2, X } from "lucide-react";
import { toast } from "sonner";

import type { Label } from "../../../types/api";
import { labelsApi } from "../../../api/labels.api";
import { Button } from "../../../components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "../../../components/ui/dialog";
import { Input } from "../../../components/ui/input";
import { getToastErrorMessage } from "../../../lib/apiError";

const DEFAULT_COLOR = "#3B82F6";

export function BoardLabelsDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  boardId: string;
}) {
  const queryClient = useQueryClient();
  const [q, setQ] = useState("");
  const [name, setName] = useState("");
  const [color, setColor] = useState(DEFAULT_COLOR);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editColor, setEditColor] = useState(DEFAULT_COLOR);

  const listQuery = useQuery({
    queryKey: ["labels", "board", props.boardId],
    queryFn: () => labelsApi.listByBoard(props.boardId),
    enabled: props.open && !!props.boardId,
    staleTime: 10_000,
  });

  const invalidateBoard = async () => {
    await listQuery.refetch();
    queryClient.invalidateQueries({ queryKey: ["board", props.boardId, "detail"] });
  };

  const createMutation = useMutation({
    mutationFn: () => labelsApi.create({ boardId: props.boardId, name: name.trim(), color }),
    onSuccess: async () => {
      setName("");
      await invalidateBoard();
      toast.success("Đã tạo label");
    },
    onError: (err) => toast.error(getToastErrorMessage(err, "Không thể tạo label")),
  });

  const updateMutation = useMutation({
    mutationFn: (payload: { id: string; name?: string; color?: string; isArchived?: boolean }) =>
      labelsApi.update(payload.id, {
        name: payload.name,
        color: payload.color,
        isArchived: payload.isArchived,
      }),
    onSuccess: async (_res, vars) => {
      if (vars.id === editingId && vars.isArchived === undefined) {
        setEditingId(null);
      }
      await invalidateBoard();
      if (vars.isArchived !== undefined) {
        toast.success(vars.isArchived ? "Đã ẩn label khỏi thẻ" : "Đã bật lại label");
      } else {
        toast.success("Đã cập nhật label");
      }
    },
    onError: (err) => toast.error(getToastErrorMessage(err, "Không thể cập nhật label")),
  });

  const deleteMutation = useMutation({
    mutationFn: (labelId: string) => labelsApi.delete(labelId),
    onSuccess: async () => {
      await invalidateBoard();
      toast.success("Đã xóa label");
    },
    onError: (err) => toast.error(getToastErrorMessage(err, "Không thể xóa label")),
  });

  const startEdit = (l: Label) => {
    setEditingId(l.id);
    setEditName(l.name);
    setEditColor(l.color || DEFAULT_COLOR);
  };

  const filtered = useMemo(() => {
    const labels = [...(listQuery.data ?? [])].sort(
      (a, b) => Number(Boolean(a.isArchived)) - Number(Boolean(b.isArchived)),
    );
    const needle = q.trim().toLowerCase();
    if (!needle) return labels;
    return labels.filter((l) => l.name.toLowerCase().includes(needle));
  }, [listQuery.data, q]);

  const canCreate = name.trim().length > 0;

  return (
    <Dialog
      open={props.open}
      onOpenChange={(next) => {
        props.onOpenChange(next);
        if (!next) {
          setQ("");
          setName("");
          setColor(DEFAULT_COLOR);
          setEditingId(null);
        }
      }}
    >
      <DialogContent className="sm:max-w-lg max-h-[90dvh] flex flex-col">
        <DialogHeader>
          <DialogTitle>Labels trong board</DialogTitle>
        </DialogHeader>

        <div className="space-y-3 min-h-0 flex-1 overflow-y-auto pr-0.5">
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm label..." />

          <div className="max-h-72 space-y-1 overflow-auto rounded-md border p-2">
            {listQuery.isLoading ? (
              <div className="text-sm text-muted-foreground">Đang tải labels...</div>
            ) : filtered.length === 0 ? (
              <div className="text-sm text-muted-foreground">Chưa có label nào.</div>
            ) : (
              filtered.map((l: Label) => {
                const isEditing = editingId === l.id;
                if (isEditing) {
                  return (
                    <div key={l.id} className="space-y-2 rounded-md border bg-muted/40 p-2">
                      <Input
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        placeholder="Tên label..."
                        className="h-8 text-sm"
                        autoFocus
                      />
                      <div className="flex items-center gap-2">
                        <Input
                          type="color"
                          value={editColor}
                          onChange={(e) => setEditColor(e.target.value)}
                          className="h-8 w-12 p-1 shrink-0"
                          aria-label="Chọn màu label"
                        />
                        <Input
                          value={editColor}
                          onChange={(e) => setEditColor(e.target.value)}
                          placeholder="#RRGGBB"
                          className="h-8 font-mono text-xs"
                        />
                        <Button
                          type="button"
                          size="icon"
                          className="h-8 w-8 shrink-0"
                          disabled={!editName.trim() || updateMutation.isPending}
                          onClick={() =>
                            updateMutation.mutate({
                              id: l.id,
                              name: editName.trim(),
                              color: editColor,
                            })
                          }
                          title="Lưu"
                        >
                          <Check className="h-4 w-4" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 shrink-0"
                          onClick={() => setEditingId(null)}
                          title="Huỷ"
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  );
                }

                return (
                  <div
                    key={l.id}
                    className={`flex items-center justify-between gap-2 rounded-md px-2 py-1.5 hover:bg-accent ${
                      l.isArchived ? "opacity-55" : ""
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="h-3 w-8 shrink-0 rounded" style={{ backgroundColor: l.color || "#64748B" }} />
                      <span className={`truncate text-sm ${l.isArchived ? "line-through" : ""}`}>{l.name}</span>
                      {l.isArchived ? (
                        <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                          Đã ẩn
                        </span>
                      ) : null}
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-muted-foreground hover:text-foreground"
                        disabled={updateMutation.isPending}
                        onClick={() => startEdit(l)}
                        title="Chỉnh sửa tên & màu"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-muted-foreground hover:text-foreground"
                        disabled={updateMutation.isPending}
                        onClick={() => updateMutation.mutate({ id: l.id, isArchived: !l.isArchived })}
                        title={l.isArchived ? "Bật lại để hiện trong thẻ" : "Ẩn khỏi thẻ (không xóa dữ liệu cũ)"}
                      >
                        {l.isArchived ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-muted-foreground hover:text-destructive"
                        disabled={deleteMutation.isPending}
                        onClick={() => deleteMutation.mutate(l.id)}
                        title="Xóa vĩnh viễn label"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="rounded-md border p-3">
            <div className="text-sm font-medium">Tạo label mới</div>
            <div className="mt-2 space-y-2">
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Tên label..." />
              <div className="flex items-center gap-3">
                <Input
                  type="color"
                  value={color}
                  onChange={(e) => setColor(e.target.value)}
                  className="h-9 w-14 p-1"
                  aria-label="Chọn màu label"
                />
                <Input
                  value={color}
                  onChange={(e) => setColor(e.target.value)}
                  placeholder="#RRGGBB"
                  className="font-mono"
                />
              </div>
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => props.onOpenChange(false)}>
            Đóng
          </Button>
          <Button
            type="button"
            disabled={!canCreate || createMutation.isPending}
            onClick={() => createMutation.mutate()}
          >
            {createMutation.isPending ? "Đang tạo..." : "Tạo label"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
