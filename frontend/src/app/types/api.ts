// API Types for TeamHub

export interface User {
  id: string;
  email: string;
  displayName: string;
  avatarUrl?: string | null;
  createdAt?: string;
}

export interface AuthResponse {
  accessToken: string;
  user: User;
}

export interface RegisterResponse {
  user: User;
  message?: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface RegisterRequest {
  email: string;
  password: string;
  displayName: string;
}

export interface InviteToWorkspaceRequest {
  email: string;
  role?: "ADMIN" | "MEMBER";
}

export interface Workspace {
  id: string;
  name: string;
  description?: string;
  backgroundImageUrl?: string | null;
  createdAt: string;
  updatedAt: string;
  ownerId: string;
}

export interface WorkspaceMember {
  id: string;
  userId: string;
  workspaceId: string;
  role: "OWNER" | "ADMIN" | "MEMBER";
  email?: string;
  displayName?: string;
  avatarUrl?: string | null;
  joinedAt?: string;
}

export type WorkspacePermissionKey =
  | "ws.createBoard"
  | "ws.deleteBoard"
  | "ws.inviteMembers"
  | "ws.manageMembers"
  | "ws.updateSettings"
  | "ws.viewPrivateBoards"
  | "ws.managePermissions";

export type BoardPermissionKey =
  | "board.updateSettings"
  | "board.deleteBoard"
  | "board.manageMembers"
  | "board.manageLists"
  | "board.deleteLists"
  | "board.manageCards"
  | "board.deleteCards"
  | "board.markCardDone"
  | "board.manageAssignees"
  | "board.manageLabelsTopics"
  | "board.manageSprints"
  | "board.deleteAnyComment"
  | "board.manageAttachments"
  | "board.exportBoard"
  | "board.useAiBreakdown"
  | "board.viewAnalytics";

export interface WorkspacePermissionsConfig {
  workspace: {
    ADMIN: Record<WorkspacePermissionKey, boolean>;
    MEMBER: Record<WorkspacePermissionKey, boolean>;
  };
  board: {
    ADMIN: Record<BoardPermissionKey, boolean>;
    MEMBER: Record<BoardPermissionKey, boolean>;
  };
}

export interface WorkspacePermissionsResponse {
  permissions: WorkspacePermissionsConfig;
  defaults: WorkspacePermissionsConfig;
  actor: {
    role: "OWNER" | "ADMIN" | "MEMBER";
    canManagePermissions: boolean;
    canEditWorkspaceAdmin: boolean;
  };
}

export interface Board {
  id: string;
  name: string;
  description?: string;
  workspaceId: string;
  privacy: "PRIVATE" | "WORKSPACE";
  backgroundColor?: string;
  backgroundLeftColor?: string;
  backgroundRightColor?: string;
  backgroundSplitPct?: number;
  createdAt: string;
  updatedAt: string;
  actor?: {
    workspaceRole?: "OWNER" | "ADMIN" | "MEMBER";
    boardRole?: "OWNER" | "ADMIN" | "MEMBER" | null;
    isWorkspaceMember?: boolean;
    isBoardMember?: boolean;
    canReadBoard?: boolean;
    canWriteBoard?: boolean;
    canManageBoardMembers?: boolean;
    canUpdateBoardSettings?: boolean;
    canDeleteBoard?: boolean;
    canArchiveBoard?: boolean;
    canLeaveBoard?: boolean;
    canManageLists?: boolean;
    canDeleteLists?: boolean;
    canManageCards?: boolean;
    canDeleteCards?: boolean;
    canMarkCardDone?: boolean;
    canManageAssignees?: boolean;
    canManageLabelsTopics?: boolean;
    canManageSprints?: boolean;
    canDeleteAnyComment?: boolean;
    canManageAttachments?: boolean;
    canExportBoard?: boolean;
    canUseAiBreakdown?: boolean;
    canViewAnalytics?: boolean;
    readOnlyReason?: string | null;
  };
}

export interface BoardDetail extends Board {
  lists: List[];
  members: BoardMember[];
  labels?: Label[];
  topics?: Topic[];
  sprints?: Sprint[];
}

export interface BoardMember {
  id: string;
  userId: string;
  boardId: string;
  role: "OWNER" | "ADMIN" | "MEMBER";
  user: User;
  joinedAt: string;
}

export interface List {
  id: string;
  name: string;
  boardId: string;
  position: number;
  cards: Card[];
  isDoing?: boolean;
  isDone?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Card {
  id: string;
  title: string;
  description?: string;
  listId: string;
  position: number;
  dueAt?: string;
  isDone?: boolean;
  doneAt?: string | null;
  isCanceled?: boolean;
  canceledAt?: string | null;
  checklistTotal?: number;
  checklistDone?: number;
  labels?: Label[];
  topicId?: string | null;
  topic?: Topic | null;
  sprintId?: string | null;
  assignees?: User[];
  estimatedHours?: number | null;
  loggedSeconds?: number;
  timerStartedAt?: string | null;
  timerStartedBy?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ReminderJob {
  id: string;
  cardId: string;
  userId: string;
  remindAt: string;
  status: "PENDING" | "SENT" | "CANCELED" | "FAILED";
  attempts: number;
  lastError?: string | null;
  sentAt?: string | null;
  createdAt: string;
}

export interface Label {
  id: string;
  name: string;
  color: string;
  boardId: string;
  isArchived?: boolean;
  createdAt?: string;
}

export interface Topic {
  id: string;
  name: string;
  color: string;
  boardId: string;
  isArchived?: boolean;
  createdAt?: string;
}

export interface Sprint {
  id: string;
  boardId: string;
  name: string;
  startDate: string;
  endDate: string;
  durationWeeks: number;
  status: "ACTIVE" | "COMPLETED";
  createdAt?: string;
  updatedAt?: string;
}

export interface ApiError {
  code: string;
  message: string;
  details?: Record<string, any>;
}

export interface ApiErrorResponse {
  error: ApiError;
}

export interface MoveCardRequest {
  toListId: string;
  prevCardId?: string;
  nextCardId?: string;
}

export interface MoveListRequest {
  prevListId?: string;
  nextListId?: string;
}

export interface CreateWorkspaceRequest {
  name: string;
  description?: string;
}

export interface CreateBoardRequest {
  name: string;
  workspaceId: string;
  description?: string;
  backgroundColor?: string;
  backgroundLeftColor?: string;
  backgroundRightColor?: string;
  backgroundSplitPct?: number;
  privacy?: "PRIVATE" | "WORKSPACE";
}

export interface CreateListRequest {
  name: string;
  boardId: string;
}

export interface CreateCardRequest {
  title: string;
  listId: string;
  description?: string;
  sprintId?: string | null;
}

export interface UpdateCardRequest {
  title?: string;
  description?: string;
  /** @deprecated Use dueAt */
  dueDate?: string;
  dueAt?: string | null;
  isDone?: boolean;
  doneAt?: string;
  isCanceled?: boolean;
  topicId?: string | null;
  sprintId?: string | null;
}

export interface AddBoardMemberByEmailRequest {
  email: string;
  role?: "ADMIN" | "MEMBER";
}

export interface BoardMessageSender {
  id: string;
  displayName: string;
  avatarUrl: string | null;
}

export interface BoardMessageAttachment {
  id: string;
  bucket: string;
  objectKey: string;
  url: string | null;
  fileName: string;
  mimeType: string;
  size: number;
  createdAt: string;
}

export interface BoardMessage {
  id: string;
  boardId: string;
  senderId: string;
  content: string;
  createdAt: string;
  editedAt: string | null;
  deletedAt: string | null;
  sender: BoardMessageSender;
  attachments: BoardMessageAttachment[];
}

export interface ListBoardMessagesResponse {
  messages: BoardMessage[];
  nextCursor: string | null;
}

export interface BoardMetricsDaily {
  date: string;
  cardsCreatedCount: number;
  cardsDoneCount: number;
  cardsMovedCount: number;
  commentsCount: number;
  attachmentsCount: number;
  assigneesAddedCount: number;
  assigneesRemovedCount: number;
  wipCount: number;
  overdueCount: number;
  avgCycleTimeSec: number | null;
  avgLeadTimeSec: number | null;
}

export interface BoardAnalyticsSummary {
  cardsCreatedCount: number;
  cardsDoneCount: number;
  cardsMovedCount: number;
  commentsCount: number;
  attachmentsCount: number;
  assigneesAddedCount: number;
  assigneesRemovedCount: number;
  avgCycleTimeSec: number | null;
  avgLeadTimeSec: number | null;
  latestWipCount: number;
  latestOverdueCount: number;
}

export interface BoardAnalyticsResponse {
  range: { from: string; to: string };
  daily: BoardMetricsDaily[];
  summary: BoardAnalyticsSummary;
}
