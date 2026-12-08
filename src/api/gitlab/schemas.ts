import { z } from "zod";

export const GitLabUserSchema = z.object({
  id: z.number().optional(),
  name: z.string().optional(),
  username: z.string().optional(),
  web_url: z.string().optional(),
}).passthrough();

export const MergeRequestSchema = z.object({
  id: z.number(),
  iid: z.number(),
  title: z.string(),
  description: z.string().nullable().optional(),
  state: z.string(),
  draft: z.boolean().optional(),
  work_in_progress: z.boolean().optional(),
  source_branch: z.string(),
  target_branch: z.string(),
  author: GitLabUserSchema.nullable().optional(),
  assignees: z.array(GitLabUserSchema).optional(),
  reviewers: z.array(GitLabUserSchema).optional(),
  web_url: z.string().optional(),
  created_at: z.string().optional(),
  updated_at: z.string().optional(),
  merged_at: z.string().nullable().optional(),
  labels: z.array(z.string()).optional(),
  merge_status: z.string().optional(),
  detailed_merge_status: z.string().optional(),
  has_conflicts: z.boolean().optional(),
  blocking_discussions_resolved: z.boolean().optional(),
  sha: z.string().optional(),
  diff_refs: z.object({
    head_sha: z.string().optional(),
    base_sha: z.string().optional(),
    start_sha: z.string().optional(),
  }).passthrough().nullable().optional(),
  head_pipeline: z.object({
    id: z.number(),
    status: z.string(),
    web_url: z.string().optional(),
    ref: z.string().optional(),
    sha: z.string().optional(),
  }).passthrough().nullable().optional(),
}).passthrough();

export const MergeRequestDiffSchema = z.array(z.object({
  old_path: z.string().optional(),
  new_path: z.string().optional(),
  diff: z.string().optional(),
  new_file: z.boolean().optional(),
  deleted_file: z.boolean().optional(),
  renamed_file: z.boolean().optional(),
  generated_file: z.boolean().optional(),
  collapsed: z.boolean().optional(),
  too_large: z.boolean().optional(),
}).passthrough());

export const MergeRequestPipelineSchema = z.array(z.object({
  id: z.number(),
  status: z.string(),
  ref: z.string().optional(),
  sha: z.string().optional(),
  web_url: z.string().optional(),
  created_at: z.string().optional(),
  updated_at: z.string().optional(),
  finished_at: z.string().nullable().optional(),
  duration: z.number().nullable().optional(),
}).passthrough());

export const MergeRequestApprovalSchema = z.object({
  approved: z.boolean().optional(),
  approvals_required: z.number().optional(),
  approvals_left: z.number().optional(),
  user_can_approve: z.boolean().optional(),
  user_has_approved: z.boolean().optional(),
  approved_by: z.array(z.object({
    approved_at: z.string().optional(),
    user: GitLabUserSchema.optional(),
  }).passthrough()).optional(),
}).passthrough();

export const MergeRequestDiscussionsSchema = z.array(z.object({
  id: z.string(),
  individual_note: z.boolean().optional(),
  notes: z.array(z.object({
    id: z.number(),
    body: z.string(),
    system: z.boolean().optional(),
    resolvable: z.boolean().optional(),
    resolved: z.boolean().optional(),
    created_at: z.string().optional(),
    updated_at: z.string().optional(),
    author: GitLabUserSchema.optional(),
  }).passthrough()).optional(),
}).passthrough());

export type GitLabUser = z.infer<typeof GitLabUserSchema>;
export type MergeRequest = z.infer<typeof MergeRequestSchema>;
export type MergeRequestDiff = z.infer<typeof MergeRequestDiffSchema>[number];
export type MergeRequestPipeline = z.infer<typeof MergeRequestPipelineSchema>[number];
export type MergeRequestApproval = z.infer<typeof MergeRequestApprovalSchema>;
export type MergeRequestDiscussion = z.infer<typeof MergeRequestDiscussionsSchema>[number];
