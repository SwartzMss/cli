import type { CliContext } from "../../cli/context.js";
import {
  buildGitLabProjectPath,
  requestGitLabJson,
  requestGitLabList,
} from "./client.js";
import {
  MergeRequestApprovalSchema,
  MergeRequestDiffSchema,
  MergeRequestDiscussionsSchema,
  MergeRequestPipelineSchema,
  MergeRequestSchema,
  type GitLabUser,
  type MergeRequest,
  type MergeRequestDiscussion,
} from "./schemas.js";

function mapUser(user: GitLabUser | null | undefined) {
  if (!user) return null;
  return {
    id: user.id ?? null,
    name: user.name ?? null,
    username: user.username ?? null,
    webUrl: user.web_url ?? null,
  };
}

function mergeRequestPath(project: string, iid: number): string {
  return buildGitLabProjectPath(
    project,
    "merge_requests/" + String(iid),
  );
}

function normalizeDiscussion(discussion: MergeRequestDiscussion) {
  const notes = (discussion.notes ?? []).map((note) => ({
    id: note.id,
    body: note.body,
    system: note.system ?? false,
    resolvable: note.resolvable ?? false,
    resolved: note.resolved ?? false,
    createdAt: note.created_at ?? null,
    updatedAt: note.updated_at ?? null,
    author: mapUser(note.author),
  }));

  return {
    id: discussion.id,
    individualNote: discussion.individual_note ?? false,
    unresolved: notes.some((note) => note.resolvable && !note.resolved),
    notes,
  };
}

export async function getMergeRequest(
  context: CliContext,
  project: string,
  iid: number,
) {
  const response = await requestGitLabJson(
    context,
    mergeRequestPath(project, iid),
    MergeRequestSchema,
  );
  const mr: MergeRequest = response.data;

  return {
    project,
    id: mr.id,
    iid: mr.iid,
    title: mr.title,
    description: mr.description ?? "",
    state: mr.state,
    draft: mr.draft ?? mr.work_in_progress ?? false,
    sourceBranch: mr.source_branch,
    targetBranch: mr.target_branch,
    author: mapUser(mr.author),
    assignees: (mr.assignees ?? []).map(mapUser),
    reviewers: (mr.reviewers ?? []).map(mapUser),
    webUrl: mr.web_url ?? null,
    createdAt: mr.created_at ?? null,
    updatedAt: mr.updated_at ?? null,
    mergedAt: mr.merged_at ?? null,
    labels: mr.labels ?? [],
    detailedMergeStatus:
      mr.detailed_merge_status ?? mr.merge_status ?? "unknown",
    hasConflicts: mr.has_conflicts ?? null,
    blockingDiscussionsResolved: mr.blocking_discussions_resolved ?? null,
    headSha: mr.sha ?? mr.diff_refs?.head_sha ?? null,
    headPipeline: mr.head_pipeline
      ? {
          id: mr.head_pipeline.id,
          status: mr.head_pipeline.status,
          webUrl: mr.head_pipeline.web_url ?? null,
          ref: mr.head_pipeline.ref ?? null,
          sha: mr.head_pipeline.sha ?? null,
        }
      : null,
  };
}

export async function getMergeRequestDiffs(
  context: CliContext,
  project: string,
  iid: number,
) {
  const result = await requestGitLabList(
    context,
    mergeRequestPath(project, iid) + "/diffs",
    MergeRequestDiffSchema,
  );

  return {
    project,
    iid,
    files: result.items.map((file) => ({
      oldPath: file.old_path ?? file.new_path ?? null,
      newPath: file.new_path ?? file.old_path ?? null,
      diff: file.diff ?? "",
      newFile: file.new_file ?? false,
      deletedFile: file.deleted_file ?? false,
      renamedFile: file.renamed_file ?? false,
      generatedFile: file.generated_file ?? false,
      collapsed: file.collapsed ?? false,
      tooLarge: file.too_large ?? false,
    })),
    pagination: result.pagination,
  };
}

export async function getMergeRequestPipelines(
  context: CliContext,
  project: string,
  iid: number,
) {
  const result = await requestGitLabList(
    context,
    mergeRequestPath(project, iid) + "/pipelines",
    MergeRequestPipelineSchema,
  );

  return {
    project,
    iid,
    pipelines: result.items.map((pipeline) => ({
      id: pipeline.id,
      status: pipeline.status,
      ref: pipeline.ref ?? null,
      sha: pipeline.sha ?? null,
      webUrl: pipeline.web_url ?? null,
      createdAt: pipeline.created_at ?? null,
      updatedAt: pipeline.updated_at ?? null,
      finishedAt: pipeline.finished_at ?? null,
      duration: pipeline.duration ?? null,
    })),
    pagination: result.pagination,
  };
}

export async function getMergeRequestApprovals(
  context: CliContext,
  project: string,
  iid: number,
) {
  const response = await requestGitLabJson(
    context,
    mergeRequestPath(project, iid) + "/approvals",
    MergeRequestApprovalSchema,
  );
  const approvals = response.data;

  return {
    project,
    iid,
    approved: approvals.approved ?? null,
    approvalsRequired: approvals.approvals_required ?? null,
    approvalsLeft: approvals.approvals_left ?? null,
    approvalRequirementsAvailable:
      approvals.approvals_required !== undefined &&
      approvals.approvals_left !== undefined,
    userCanApprove: approvals.user_can_approve ?? null,
    userHasApproved: approvals.user_has_approved ?? null,
    approvedBy: (approvals.approved_by ?? []).map((entry) => ({
      approvedAt: entry.approved_at ?? null,
      user: mapUser(entry.user),
    })),
  };
}

export async function getMergeRequestDiscussions(
  context: CliContext,
  project: string,
  iid: number,
) {
  const result = await requestGitLabList(
    context,
    mergeRequestPath(project, iid) + "/discussions",
    MergeRequestDiscussionsSchema,
  );
  const discussions = result.items.map(normalizeDiscussion);

  return {
    project,
    iid,
    discussions,
    unresolvedCount: discussions.filter((discussion) => discussion.unresolved).length,
    pagination: result.pagination,
  };
}
