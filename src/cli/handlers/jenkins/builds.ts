import type { CliContext } from "../../context.js";
import { CliError } from "../../../utils/errors.js";
import { buildJenkinsJobPath } from "../../../api/jenkins/client.js";
import {
  getJenkinsBuild,
  getJenkinsBuildLog,
} from "../../../api/jenkins/builds.js";

function validateJob(job: string): string {
  buildJenkinsJobPath(job);
  return job.trim();
}

function parseTailLines(value: string): number {
  if (!/^[1-9][0-9]*$/.test(value)) {
    throw new CliError(
      "INVALID_ARGUMENT",
      "Tail line count must be a positive integer.",
      {
        hint: "Provide a value between 1 and 2000.",
        exitCode: 2,
      },
    );
  }

  const lines = Number(value);
  if (!Number.isSafeInteger(lines) || lines > 2000) {
    throw new CliError(
      "INVALID_ARGUMENT",
      "Tail line count is outside the supported range.",
      {
        hint: "Provide a value between 1 and 2000.",
        exitCode: 2,
      },
    );
  }

  return lines;
}

export async function handleJenkinsBuildGet(
  context: CliContext,
  job: string,
  build: string,
) {
  return getJenkinsBuild(context.timeoutMs, validateJob(job), build);
}

export async function handleJenkinsBuildLog(
  context: CliContext,
  job: string,
  build: string,
  tailLines: string,
) {
  return getJenkinsBuildLog(
    context.timeoutMs,
    validateJob(job),
    build,
    parseTailLines(tailLines),
  );
}
