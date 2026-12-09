import type { Command } from "commander";
import type { CliContext } from "../../context.js";
import { attachCommandAction } from "../execute.js";
import { setCommandMetadata } from "../metadata.js";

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
      handler: async (context: CliContext, project: string, iid: string) => {
        const handler = await import("../../handlers/gitlab/merge-requests.js");
        return handler.handleMergeRequestGet(context, project, iid);
      },
    },
    {
      name: "diff",
      description: "List changed files and unified diffs.",
      handler: async (context: CliContext, project: string, iid: string) => {
        const handler = await import("../../handlers/gitlab/merge-requests.js");
        return handler.handleMergeRequestDiffs(context, project, iid);
      },
    },
    {
      name: "pipelines",
      description: "List pipelines associated with the merge request.",
      handler: async (context: CliContext, project: string, iid: string) => {
        const handler = await import("../../handlers/gitlab/merge-requests.js");
        return handler.handleMergeRequestPipelines(context, project, iid);
      },
    },
    {
      name: "approvals",
      description: "Get approval state and approvers.",
      handler: async (context: CliContext, project: string, iid: string) => {
        const handler = await import("../../handlers/gitlab/merge-requests.js");
        return handler.handleMergeRequestApprovals(context, project, iid);
      },
    },
    {
      name: "discussions",
      description: "List review discussions and unresolved threads.",
      handler: async (context: CliContext, project: string, iid: string) => {
        const handler = await import("../../handlers/gitlab/merge-requests.js");
        return handler.handleMergeRequestDiscussions(context, project, iid);
      },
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

    attachCommandAction(command, (context, project: string, iid: string) =>
      item.handler(context, project, iid),
    );
  }
}
