import type { CliContext } from "../../cli/context.js";
import { buildJenkinsJobPath, requestJenkinsJson } from "./client.js";
import {
  JenkinsJobBuildsSchema,
  JenkinsJobSchema,
  type JenkinsBuildReference,
} from "./schemas.js";

function normalizeBuild(build: JenkinsBuildReference | null | undefined) {
  if (!build) return null;

  return {
    number: build.number,
    url: build.url ?? null,
    result: build.result ?? null,
    building: build.building ?? null,
    timestamp: build.timestamp ?? null,
    durationMs: build.duration ?? null,
  };
}

export async function getJenkinsJob(context: CliContext, job: string) {
  const path = buildJenkinsJobPath(job) + "/api/json";
  const response = await requestJenkinsJson(
    context,
    path,
    JenkinsJobSchema,
    {
      tree: "name,fullName,url,color,buildable,disabled,lastBuild[number,url,result,timestamp,duration,building],lastSuccessfulBuild[number,url,result,timestamp,duration,building],lastFailedBuild[number,url,result,timestamp,duration,building]",
    },
  );

  const result = response.data;
  return {
    name: result.name,
    fullName: result.fullName ?? job,
    url: result.url ?? null,
    color: result.color ?? null,
    buildable: result.buildable ?? null,
    disabled: result.disabled ?? null,
    lastBuild: normalizeBuild(result.lastBuild),
    lastSuccessfulBuild: normalizeBuild(result.lastSuccessfulBuild),
    lastFailedBuild: normalizeBuild(result.lastFailedBuild),
  };
}

export async function getJenkinsJobBuilds(
  context: CliContext,
  job: string,
  limit: number,
) {
  const path = buildJenkinsJobPath(job) + "/api/json";
  const response = await requestJenkinsJson(
    context,
    path,
    JenkinsJobBuildsSchema,
    {
      tree: `name,fullName,url,builds[number,url,result,timestamp,duration,building]{0,${limit}}`,
    },
  );

  return {
    name: response.data.name ?? job.split("/").at(-1),
    fullName: response.data.fullName ?? job,
    url: response.data.url ?? null,
    limit,
    builds: (response.data.builds ?? []).map(normalizeBuild),
  };
}
