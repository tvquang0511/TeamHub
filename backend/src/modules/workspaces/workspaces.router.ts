import { Router } from 'express';
import { authJwt } from '../../common/middlewares/authJwt';
import { workspacesRateLimit } from "../../common/middlewares/rateLimit";
import {
  requireWorkspaceMember,
  requireWorkspaceOwner,
} from '../../common/middlewares/requireWorkspaceRole';
import {
  commitWorkspaceBackgroundUpload,
  createWorkspace,
  deleteWorkspace,
  getWorkspaceDetail,
  getWorkspacePermissionsHandler,
  initWorkspaceBackgroundUpload,
  listMyWorkspaces,
  listWorkspaceMembers,
  leaveWorkspace,
  removeWorkspaceMember,
  updateWorkspace,
  updateWorkspaceMemberRole,
  updateWorkspacePermissionsHandler,
} from './workspaces.controller';

const router = Router();

router.use(authJwt);
router.use(workspacesRateLimit);

router.post('/', createWorkspace);
router.get('/', listMyWorkspaces);
router.get('/:id', requireWorkspaceMember(), getWorkspaceDetail);
router.patch('/:id', requireWorkspaceMember(), updateWorkspace);
router.delete('/:id', requireWorkspaceOwner(), deleteWorkspace);
router.get('/:id/members', requireWorkspaceMember(), listWorkspaceMembers);

// Workspace customizable RBAC permissions
router.get('/:id/permissions', requireWorkspaceMember(), getWorkspacePermissionsHandler);
router.patch('/:id/permissions', requireWorkspaceMember(), updateWorkspacePermissionsHandler);

// Workspace background image upload (public)
router.post('/:id/background/init', requireWorkspaceMember(), initWorkspaceBackgroundUpload);
router.post('/:id/background/commit', requireWorkspaceMember(), commitWorkspaceBackgroundUpload);

// Workspace member management
router.patch('/:id/members/:userId', requireWorkspaceMember(), updateWorkspaceMemberRole);
router.delete('/:id/members/:userId', requireWorkspaceMember(), removeWorkspaceMember);
router.post('/:id/leave', requireWorkspaceMember(), leaveWorkspace);

export default router;
