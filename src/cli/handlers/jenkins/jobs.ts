import type { CliContext } from "../../context.js";
import { CliError } from "../../../utils/errors.js";
import { buildJenkinsJobPath } from "../../../api/jenkins/client.js";
import {
  getJenkinsJob,
  getJenkinsJobBuilds,
} from "../../../api/jenkins/jobs.js";

function parsePositiveInteger(
  value: string,
  label: string,
  maximum: number,
): number {
  if (!/^[1-9][0-9]*$/.test(value)) {
    throw new CliError(
      "INVALID_ARGUMENT",
      `${label} must be a positive integer.`,
      { hint: `Provide a value between 1 and ${maximum}.`, exitCode: 2 },
    );
  }

  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed > maximum) {
    throw new CliError(
      "INVALID_ARGUMENT",
      `${label} is outside the supported range.`,
      { hint: `Provide a value between 1 and ${maximum}.`, exitCode: 2 },
    );
  }

  return parsed;
}

function validateJob(job: string): string {
  buildJenkinsJobPath(job);
  return job.trim();
}

export async function handleJenkinsJobGet(
  context: CliContext,
  job: string,
) {
  return getJenkinsJob(context.timeoutMs, validateJob(job));
}

export async function handleJenkinsJobBuilds(
  context: CliContext,
  job: string,
  limit: string,
) {
  return getJenkinsJobBuilds(
    context.timeoutMs,
    validateJob(job),
    parsePositiveInteger(limit, "Build limit", 50),
  );
}
