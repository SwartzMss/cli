import type { CliContext } from "../../context.js";
import { CliError } from "../../../utils/errors.js";
import {
  getMergeRequest,
  getMergeRequestApprovals,
  getMergeRequestDiffs,
  getMergeRequestDiscussions,
  getMergeRequestPipelines,
} from "../../../api/gitlab/merge-requests.js";

function parseIid(value: string): number {
  if (!/^[1-9][0-9]*$/.test(value)) {
    throw new CliError(
      "INVALID_MERGE_REQUEST_IID",
      "Merge request IID must be a positive integer.",
      {
        hint: "Pass the project-local merge request IID shown in the GitLab URL.",
        exitCode: 2,
      },
    );
  }

  const iid = Number(value);
  if (!Number.isSafeInteger(iid)) {
    throw new CliError(
      "INVALID_MERGE_REQUEST_IID",
      "Merge request IID is outside the supported integer range.",
      { exitCode: 2 },
    );
  }

  return iid;
}

function normalizeProject(project: string): string {
  const normalized = project.trim();
  if (!normalized) {
    throw new CliError(
      "INVALID_GITLAB_PROJECT",
      "GitLab project is required.",
      {
        hint: "Pass a project ID or full path such as group/project.",
        exitCode: 2,
      },
    );
  }
  return normalized;
}

function parseArguments(project: string, iid: string) {
  return {
    project: normalizeProject(project),
    iid: parseIid(iid),
  };
}

export async function handleMergeRequestGet(
  context: CliContext,
  project: string,
  iid: string,
) {
  const parsed = parseArguments(project, iid);
  return getMergeRequest(context.timeoutMs, parsed.project, parsed.iid);
}

export async function handleMergeRequestDiffs(
  context: CliContext,
  project: string,
  iid: string,
) {
  const parsed = parseArguments(project, iid);
  return getMergeRequestDiffs(context.timeoutMs, parsed.project, parsed.iid);
}

export async function handleMergeRequestPipelines(
  context: CliContext,
  project: string,
  iid: string,
) {
  const parsed = parseArguments(project, iid);
  return getMergeRequestPipelines(context.timeoutMs, parsed.project, parsed.iid);
}

export async function handleMergeRequestApprovals(
  context: CliContext,
  project: string,
  iid: string,
) {
  const parsed = parseArguments(project, iid);
  return getMergeRequestApprovals(context.timeoutMs, parsed.project, parsed.iid);
}

export async function handleMergeRequestDiscussions(
  context: CliContext,
  project: string,
  iid: string,
) {
  const parsed = parseArguments(project, iid);
  return getMergeRequestDiscussions(context.timeoutMs, parsed.project, parsed.iid);
}
