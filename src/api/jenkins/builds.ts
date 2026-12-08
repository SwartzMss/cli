import type { CliContext } from "../../cli/context.js";
import {
  buildJenkinsBuildSelector,
  buildJenkinsJobPath,
  requestJenkinsJson,
  requestJenkinsText,
} from "./client.js";
import { JenkinsBuildSchema } from "./schemas.js";

export async function getJenkinsBuild(
  context: CliContext,
  job: string,
  buildSelector: string,
) {
  const selector = buildJenkinsBuildSelector(buildSelector);
  const path =
    buildJenkinsJobPath(job) + "/" + selector + "/api/json";
  const response = await requestJenkinsJson(
    context,
    path,
    JenkinsBuildSchema,
    {
      tree: "number,url,displayName,fullDisplayName,result,building,timestamp,duration,estimatedDuration,description,queueId,artifacts[fileName,relativePath]",
    },
  );

  const build = response.data;
  return {
    job,
    number: build.number,
    url: build.url ?? null,
    displayName: build.displayName ?? null,
    fullDisplayName: build.fullDisplayName ?? null,
    result: build.result ?? null,
    building: build.building ?? false,
    timestamp: build.timestamp ?? null,
    startedAt: build.timestamp !== undefined
      ? new Date(build.timestamp).toISOString()
      : null,
    durationMs: build.duration ?? null,
    estimatedDurationMs: build.estimatedDuration ?? null,
    description: build.description ?? null,
    queueId: build.queueId ?? null,
    artifacts: (build.artifacts ?? []).map((artifact) => ({
      fileName: artifact.fileName,
      relativePath: artifact.relativePath,
    })),
  };
}

export async function getJenkinsBuildLog(
  context: CliContext,
  job: string,
  buildSelector: string,
  tailLines: number,
) {
  const selector = buildJenkinsBuildSelector(buildSelector);
  const path =
    buildJenkinsJobPath(job) + "/" + selector + "/consoleText";
  const content = await requestJenkinsText(context, path);
  const normalized = content.replace(/\r\n/g, "\n").replace(/\n+$/, "");
  const lines = normalized.length === 0 ? [] : normalized.split("\n");
  const selected = lines.slice(-tailLines);

  return {
    job,
    build: selector,
    totalLines: lines.length,
    returnedLines: selected.length,
    truncated: lines.length > selected.length,
    log: selected.join("\n"),
  };
}
