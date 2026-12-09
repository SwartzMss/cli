import type { Command } from "commander";
import type { CliContext } from "../../context.js";
import { attachCommandAction } from "../execute.js";
import { setCommandMetadata } from "../metadata.js";

function registerReadCommand<TArgs extends readonly string[]>(
  command: Command,
  name: string,
  handler: (context: CliContext, ...args: TArgs) => Promise<unknown>,
): void {
  setCommandMetadata(command, { name, access: "read" });
  attachCommandAction(command, handler);
}

export function registerDomain(program: Command): void {
  const jenkins = program
    .command("jenkins")
    .description("Inspect Jenkins jobs and build results.");

  const job = jenkins
    .command("job")
    .description("Inspect Jenkins jobs and their build history.");

  registerReadCommand(
    job
      .command("get")
      .description("Get job state and latest build summaries.")
      .argument("<job>", "Jenkins job full name (folder/job)"),
    "jenkins job get",
    async (context, job: string) => {
      const handler = await import("../../handlers/jenkins/jobs.js");
      return handler.handleJenkinsJobGet(context, job);
    },
  );

  registerReadCommand(
    job
      .command("builds")
      .description("List recent builds for a job.")
      .argument("<job>", "Jenkins job full name (folder/job)")
      .argument("[limit]", "Number of recent builds (1-50)", "10"),
    "jenkins job builds",
    async (context, job: string, limit: string) => {
      const handler = await import("../../handlers/jenkins/jobs.js");
      return handler.handleJenkinsJobBuilds(context, job, limit);
    },
  );

  const build = jenkins
    .command("build")
    .description("Inspect an individual Jenkins build.");

  registerReadCommand(
    build
      .command("get")
      .description("Get build status, result, timing, and artifacts.")
      .argument("<job>", "Jenkins job full name (folder/job)")
      .argument("<build>", "Build number or last-build selector"),
    "jenkins build get",
    async (context, job: string, build: string) => {
      const handler = await import("../../handlers/jenkins/builds.js");
      return handler.handleJenkinsBuildGet(context, job, build);
    },
  );

  registerReadCommand(
    build
      .command("log")
      .description("Read the tail of a build console log.")
      .argument("<job>", "Jenkins job full name (folder/job)")
      .argument("<build>", "Build number or last-build selector")
      .argument("[tail-lines]", "Number of trailing log lines (1-2000)", "200"),
    "jenkins build log",
    async (context, job: string, build: string, tailLines: string) => {
      const handler = await import("../../handlers/jenkins/builds.js");
      return handler.handleJenkinsBuildLog(context, job, build, tailLines);
    },
  );
}
