import React, { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Lock, RotateCcw, Save, Shield } from "lucide-react";
import { toast } from "sonner";

import { workspacesApi } from "../../../api/workspaces.api";
import type {
  BoardPermissionKey,
  WorkspacePermissionKey,
  WorkspacePermissionsConfig,
} from "../../../types/api";
import { Button } from "../../../components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../../../components/ui/card";
import { Switch } from "../../../components/ui/switch";
import { getToastErrorMessage } from "../../../lib/apiError";

interface WsPermMeta {
  key: WorkspacePermissionKey;
  label: string;
  description: string;
  lockMemberFalse?: boolean;
}

interface BoardPermMeta {
  key: BoardPermissionKey;
  label: string;
  description: string;
  group: "board" | "list_card" | "collab";
}

const WS_PERMISSION_ROWS: WsPermMeta[] = [
  { key: "ws.createBoard", label: "Tạo / Nhập Board", description: "Tạo bảng mới hoặc nhập bảng từ JSON" },
  { key: "ws.deleteBoard", label: "Xóa Board bất kỳ", description: "Xóa (archive) mọi bảng trong Workspace" },
  { key: "ws.inviteMembers", label: "Mời thành viên", description: "Tạo lời mời / gửi link mời vào Workspace" },
  { key: "ws.manageMembers", label: "Quản lý thành viên", description: "Đổi vai trò hoặc xóa thành viên khỏi Workspace" },
  { key: "ws.updateSettings", label: "Cài đặt Workspace", description: "Sửa tên, mô tả và ảnh nền Workspace" },
  {
    key: "ws.viewPrivateBoards",
    label: "Xem Board Private (chỉ đọc)",
    description: "Giám sát các bảng riêng tư dù chưa tham gia",
    lockMemberFalse: true,
  },
  {
    key: "ws.managePermissions",
    label: "Cấu hình Phân quyền",
    description: "Cho phép Admin chỉnh sửa bảng phân quyền này",
    lockMemberFalse: true,
  },
];

const BOARD_PERMISSION_ROWS: BoardPermMeta[] = [
  { key: "board.updateSettings", label: "Sửa cài đặt Board", description: "Đổi tên, màu nền, chế độ Public/Private", group: "board" },
  { key: "board.deleteBoard", label: "Xóa Board", description: "Xóa (archive) bảng hiện tại", group: "board" },
  { key: "board.manageMembers", label: "Quản lý thành viên Board", description: "Thêm, xóa hoặc đổi vai trò thành viên trên Board", group: "board" },
  { key: "board.manageLabelsTopics", label: "Quản lý Labels & Chủ đề", description: "Tạo, sửa, xóa Labels và Chủ đề (Topics)", group: "board" },
  { key: "board.manageSprints", label: "Quản lý Sprint", description: "Tạo, kết thúc và chuyển task sang Sprint mới", group: "board" },

  { key: "board.manageLists", label: "Tạo / Sửa / Sắp xếp List", description: "Thêm cột mới, đổi tên và kéo thả cột", group: "list_card" },
  { key: "board.deleteLists", label: "Xóa List", description: "Xóa cột (và ẩn các thẻ bên trong)", group: "list_card" },
  { key: "board.manageCards", label: "Tạo / Sửa / Kéo thả Card", description: "Thao tác nội dung, di chuyển và bấm giờ thẻ", group: "list_card" },
  { key: "board.deleteCards", label: "Xóa Card", description: "Xóa (archive) thẻ công việc", group: "list_card" },
  { key: "board.markCardDone", label: "Đánh dấu Done thẻ", description: "Bấm Hoàn thành thẻ (tính vào thống kê tuần)", group: "list_card" },
  { key: "board.manageAssignees", label: "Giao / Gỡ Assignee", description: "Phân công hoặc gỡ người thực hiện khác trên thẻ", group: "list_card" },

  { key: "board.deleteAnyComment", label: "Xóa bình luận người khác", description: "Ai cũng xóa được bình luận của chính mình", group: "collab" },
  { key: "board.manageAttachments", label: "Quản lý tệp đính kèm", description: "Tải lên, đính kèm link hoặc xóa Attachments", group: "collab" },
  { key: "board.exportBoard", label: "Xuất dữ liệu Board (JSON)", description: "Tải xuống bản sao lưu toàn bộ Board", group: "collab" },
  { key: "board.useAiBreakdown", label: "Sử dụng AI Breakdown", description: "Dùng AI phân rã checklist tự động trên thẻ", group: "collab" },
  { key: "board.viewAnalytics", label: "Xem Thống kê tuần", description: "Truy cập trang biểu đồ thống kê của Board", group: "collab" },
];

const clonePolicy = (p: WorkspacePermissionsConfig): WorkspacePermissionsConfig => ({
  workspace: { ADMIN: { ...p.workspace.ADMIN }, MEMBER: { ...p.workspace.MEMBER } },
  board: { ADMIN: { ...p.board.ADMIN }, MEMBER: { ...p.board.MEMBER } },
});

export const WorkspacePermissionsTab: React.FC<{ workspaceId: string }> = ({ workspaceId }) => {
  const queryClient = useQueryClient();

  const permsQuery = useQuery({
    queryKey: ["workspace", workspaceId, "permissions"],
    queryFn: () => workspacesApi.getPermissions(workspaceId),
    enabled: !!workspaceId,
  });

  const [draft, setDraft] = useState<WorkspacePermissionsConfig | null>(null);

  useEffect(() => {
    if (permsQuery.data?.permissions) {
      setDraft(clonePolicy(permsQuery.data.permissions));
    }
  }, [permsQuery.data?.permissions]);

  const canManage = permsQuery.data?.actor.canManagePermissions ?? false;
  const canEditWsAdmin = permsQuery.data?.actor.canEditWorkspaceAdmin ?? false;
  const defaults = permsQuery.data?.defaults;

  const isDirty = useMemo(() => {
    if (!draft || !permsQuery.data?.permissions) return false;
    return JSON.stringify(draft) !== JSON.stringify(permsQuery.data.permissions);
  }, [draft, permsQuery.data?.permissions]);

  const saveMutation = useMutation({
    mutationFn: () => workspacesApi.updatePermissions(workspaceId, draft!),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["workspace", workspaceId, "permissions"] });
      await queryClient.invalidateQueries({ queryKey: ["workspace", workspaceId] });
      await queryClient.invalidateQueries({ queryKey: ["workspace", workspaceId, "boards"] });
      toast.success("Đã lưu cấu hình phân quyền cho Workspace");
    },
    onError: (err) => toast.error(getToastErrorMessage(err, "Không thể lưu phân quyền")),
  });

  const applyPreset = (preset: "standard" | "flexible" | "strict") => {
    if (!defaults || !draft) return;
    const base = clonePolicy(defaults);
    if (!canEditWsAdmin) {
      // Preserve WS ADMIN column if actor is ADMIN (not OWNER)
      base.workspace.ADMIN = { ...draft.workspace.ADMIN };
    }

    if (preset === "flexible") {
      base.workspace.MEMBER["ws.createBoard"] = true;
      base.board.MEMBER["board.manageAssignees"] = true;
      base.board.MEMBER["board.manageLabelsTopics"] = true;
      base.board.MEMBER["board.manageSprints"] = true;
    } else if (preset === "strict") {
      base.board.MEMBER["board.manageLists"] = false;
      base.board.MEMBER["board.deleteLists"] = false;
      base.board.MEMBER["board.deleteCards"] = false;
      base.board.MEMBER["board.manageAssignees"] = false;
      base.board.MEMBER["board.manageLabelsTopics"] = false;
      base.board.MEMBER["board.manageSprints"] = false;
      base.board.MEMBER["board.exportBoard"] = false;
    }

    setDraft(base);
  };

  if (permsQuery.isLoading || !draft) {
    return <div className="py-10 text-center text-sm text-muted-foreground">Đang tải cấu hình phân quyền...</div>;
  }

  const toggleWs = (role: "ADMIN" | "MEMBER", key: WorkspacePermissionKey, val: boolean) => {
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            workspace: {
              ...prev.workspace,
              [role]: { ...prev.workspace[role], [key]: val },
            },
          }
        : prev,
    );
  };

  const toggleBoard = (role: "ADMIN" | "MEMBER", key: BoardPermissionKey, val: boolean) => {
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            board: {
              ...prev.board,
              [role]: { ...prev.board[role], [key]: val },
            },
          }
        : prev,
    );
  };

  const boardGroups: Array<{ id: BoardPermMeta["group"]; title: string }> = [
    { id: "board", title: "Cấu hình & Quản trị Board" },
    { id: "list_card", title: "Cột (Lists) & Thẻ (Cards)" },
    { id: "collab", title: "Tương tác, Dữ liệu & Thống kê" },
  ];

  return (
    <div className="space-y-6">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-white p-4 shadow-2xs">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary shrink-0">
            <Shield className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold">Phân quyền tùy chỉnh cho Workspace</h2>
            <p className="text-xs text-muted-foreground">
              {canManage
                ? canEditWsAdmin
                  ? "Bạn là Owner — có thể tùy chỉnh quyền cho cả Admin và Member. Owner luôn có toàn quyền."
                  : "Bạn là Admin — có thể tùy chỉnh quyền cho Member và cấp Board (cột WS Admin chỉ Owner mới sửa được)."
                : "Bạn đang xem bảng phân quyền của Workspace ở chế độ chỉ đọc."}
            </p>
          </div>
        </div>

        {canManage ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => applyPreset("standard")}>
              Tiêu chuẩn
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => applyPreset("flexible")}>
              Linh hoạt
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => applyPreset("strict")}>
              Chặt chẽ
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={!isDirty}
              onClick={() => permsQuery.data?.permissions && setDraft(clonePolicy(permsQuery.data.permissions))}
            >
              <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
              Hoàn tác
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={!isDirty || saveMutation.isPending}
              onClick={() => saveMutation.mutate()}
            >
              <Save className="mr-1.5 h-3.5 w-3.5" />
              {saveMutation.isPending ? "Đang lưu..." : "Lưu thay đổi"}
            </Button>
          </div>
        ) : null}
      </div>

      {/* Tier 1: Workspace Permissions */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">1. Quyền cấp Workspace</CardTitle>
          <CardDescription>
            Áp dụng cho vai trò thành viên trong toàn Workspace. Xóa Workspace và chuyển Owner luôn chỉ thuộc Owner.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-y bg-slate-50 text-xs text-muted-foreground">
                <tr>
                  <th className="px-5 py-2.5 text-left font-medium">Quyền hạn</th>
                  <th className="w-24 px-3 py-2.5 text-center font-medium">Owner</th>
                  <th className="w-28 px-3 py-2.5 text-center font-medium">Admin</th>
                  <th className="w-28 px-3 py-2.5 text-center font-medium">Member</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {WS_PERMISSION_ROWS.map((row) => (
                  <tr key={row.key} className="hover:bg-slate-50/60">
                    <td className="px-5 py-3">
                      <div className="font-medium text-slate-900">{row.label}</div>
                      <div className="text-xs text-muted-foreground">{row.description}</div>
                    </td>
                    <td className="px-3 py-3 text-center">
                      <span
                        className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700"
                        title="Owner luôn có toàn quyền"
                      >
                        <Lock className="h-3 w-3" />
                        Full
                      </span>
                    </td>
                    <td className="px-3 py-3 text-center">
                      <div className="flex justify-center">
                        <Switch
                          checked={draft.workspace.ADMIN[row.key]}
                          disabled={!canManage || !canEditWsAdmin}
                          onCheckedChange={(v) => toggleWs("ADMIN", row.key, v)}
                        />
                      </div>
                    </td>
                    <td className="px-3 py-3 text-center">
                      <div className="flex justify-center">
                        {row.lockMemberFalse ? (
                          <span
                            className="inline-flex items-center gap-1 text-xs text-muted-foreground"
                            title="Không thể bật cho Member vì lý do bảo mật"
                          >
                            <Lock className="h-3.5 w-3.5" />
                          </span>
                        ) : (
                          <Switch
                            checked={draft.workspace.MEMBER[row.key]}
                            disabled={!canManage}
                            onCheckedChange={(v) => toggleWs("MEMBER", row.key, v)}
                          />
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Tier 2: Board Permissions */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">2. Quyền cấp Board</CardTitle>
          <CardDescription>
            Áp dụng cho vai trò thành viên trên các Board thuộc Workspace này.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-y bg-slate-50 text-xs text-muted-foreground">
                <tr>
                  <th className="px-5 py-2.5 text-left font-medium">Quyền hạn</th>
                  <th className="w-24 px-3 py-2.5 text-center font-medium">Board Owner</th>
                  <th className="w-28 px-3 py-2.5 text-center font-medium">Board Admin</th>
                  <th className="w-28 px-3 py-2.5 text-center font-medium">Board Member</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {boardGroups.map((grp) => (
                  <React.Fragment key={grp.id}>
                    <tr className="bg-slate-100/70">
                      <td colSpan={4} className="px-5 py-1.5 text-xs font-semibold uppercase tracking-wide text-slate-600">
                        {grp.title}
                      </td>
                    </tr>
                    {BOARD_PERMISSION_ROWS.filter((r) => r.group === grp.id).map((row) => (
                      <tr key={row.key} className="hover:bg-slate-50/60">
                        <td className="px-5 py-3">
                          <div className="font-medium text-slate-900">{row.label}</div>
                          <div className="text-xs text-muted-foreground">{row.description}</div>
                        </td>
                        <td className="px-3 py-3 text-center">
                          <span
                            className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700"
                            title="Board Owner luôn có toàn quyền"
                          >
                            <Lock className="h-3 w-3" />
                            Full
                          </span>
                        </td>
                        <td className="px-3 py-3 text-center">
                          <div className="flex justify-center">
                            <Switch
                              checked={draft.board.ADMIN[row.key]}
                              disabled={!canManage}
                              onCheckedChange={(v) => toggleBoard("ADMIN", row.key, v)}
                            />
                          </div>
                        </td>
                        <td className="px-3 py-3 text-center">
                          <div className="flex justify-center">
                            <Switch
                              checked={draft.board.MEMBER[row.key]}
                              disabled={!canManage}
                              onCheckedChange={(v) => toggleBoard("MEMBER", row.key, v)}
                            />
                          </div>
                        </td>
                      </tr>
                    ))}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
};
