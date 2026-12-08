import type { Command } from "commander";
import { attachCommandAction } from "../execute.js";
import { setCommandMetadata } from "../metadata.js";
import {
  handleMergeRequestApprovals,
  handleMergeRequestDiffs,
  handleMergeRequestDiscussions,
  handleMergeRequestGet,
  handleMergeRequestPipelines,
} from "../../handlers/gitlab/merge-requests.js";

export function registerDomain(program: Command): void {
  const gitlab = program
    .command("gitlab")
    .description("Inspect GitLab projects and merge requests.");

  const mergeRequest = gitlab
    .command("mr")
    .description("Inspect a GitLab merge request.");

  const commands = [
    {
      name: "get",
      description: "Get merge request details and mergeability status.",
      handler: handleMergeRequestGet,
    },
    {
      name: "diff",
      description: "List changed files and unified diffs.",
      handler: handleMergeRequestDiffs,
    },
    {
      name: "pipelines",
      description: "List pipelines associated with the merge request.",
      handler: handleMergeRequestPipelines,
    },
    {
      name: "approvals",
      description: "Get approval state and approvers.",
      handler: handleMergeRequestApprovals,
    },
    {
      name: "discussions",
      description: "List review discussions and unresolved threads.",
      handler: handleMergeRequestDiscussions,
    },
  ] as const;

  for (const item of commands) {
    const command = mergeRequest
      .command(item.name)
      .description(item.description)
      .argument("<project>", "GitLab project ID or full path (group/project)")
      .argument("<iid>", "Project-local merge request IID");

    setCommandMetadata(command, {
      name: "gitlab mr " + item.name,
      access: "read",
    });

    attachCommandAction(command, async (context, project: string, iid: string) =>
      item.handler(context, project, iid),
    );
  }
}
