import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { once } from "node:events";
import test from "node:test";

const cliPath = fileURLToPath(new URL("../dist/cli.js", import.meta.url));

function runCli(args, extraEnv = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cliPath, ...args], {
      env: { ...process.env, ...extraEnv },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (chunk) => { stdout += chunk; });
    child.stderr.setEncoding("utf8").on("data", (chunk) => { stderr += chunk; });
    child.once("error", reject);
    child.once("close", (status) => resolve({ status, stdout, stderr }));
  });
}

async function withServer(handler, run) {
  const server = createServer(handler);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Test server did not expose a TCP address.");
  }

  try {
    await run("http://127.0.0.1:" + address.port);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
      server.closeAllConnections?.();
    });
  }
}

function jenkinsEnv(baseUrl) {
  return {
    ENGINEER_CLI_JENKINS_URL: baseUrl,
    ENGINEER_CLI_JENKINS_USER: "build-reader",
    ENGINEER_CLI_JENKINS_TOKEN: "test-api-token",
    JENKINS_URL: "",
    JENKINS_USER: "",
    JENKINS_API_TOKEN: "",
    JENKINS_TOKEN: "",
  };
}

const expectedAuthorization =
  "Basic " + Buffer.from("build-reader:test-api-token").toString("base64");

test("Jenkins job get supports context paths, nested folders, and Basic auth", async () => {
  const requests = [];
  await withServer((request, response) => {
    requests.push({
      url: request.url,
      authorization: request.headers.authorization,
    });
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({
      name: "project#1",
      fullName: "team A/project#1",
      url: "http://jenkins.example.test/jenkins/job/team%20A/job/project%231/",
      color: "blue",
      buildable: true,
      disabled: false,
      lastBuild: {
        number: 18,
        result: "SUCCESS",
        timestamp: 1796724000000,
        duration: 42000,
        building: false,
      },
      lastSuccessfulBuild: {
        number: 18,
        result: "SUCCESS",
        timestamp: 1796724000000,
        duration: 42000,
        building: false,
      },
      lastFailedBuild: null,
    }));
  }, async (baseUrl) => {
    const result = await runCli(
      ["--json", "jenkins", "job", "get", "team A/project#1"],
      jenkinsEnv(baseUrl + "/jenkins"),
    );

    assert.equal(result.status, 0, result.stderr);
    const envelope = JSON.parse(result.stdout);
    assert.equal(envelope.status, "success");
    assert.equal(envelope.context.command, "jenkins job get");
    assert.equal(envelope.data.fullName, "team A/project#1");
    assert.equal(envelope.data.lastBuild.number, 18);
    assert.equal(envelope.data.lastBuild.result, "SUCCESS");
  });

  assert.equal(requests.length, 1);
  assert.equal(
    requests[0].url.split("?")[0],
    "/jenkins/job/team%20A/job/project%231/api/json",
  );
  assert.equal(requests[0].authorization, expectedAuthorization);
});

test("Jenkins job builds requests only the selected recent-build window", async () => {
  let requestedTree = "";
  await withServer((request, response) => {
    requestedTree = new URL(request.url, "http://localhost").searchParams.get("tree") ?? "";
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({
      name: "compile",
      fullName: "platform/compile",
      builds: [
        { number: 22, result: "FAILURE", timestamp: 1796724000000, duration: 30000, building: false },
        { number: 21, result: "SUCCESS", timestamp: 1796723000000, duration: 28000, building: false },
      ],
    }));
  }, async (baseUrl) => {
    const result = await runCli(
      ["--json", "jenkins", "job", "builds", "platform/compile", "5"],
      jenkinsEnv(baseUrl),
    );

    assert.equal(result.status, 0, result.stderr);
    const data = JSON.parse(result.stdout).data;
    assert.equal(data.limit, 5);
    assert.equal(data.builds.length, 2);
    assert.equal(data.builds[0].number, 22);
    assert.equal(data.builds[0].durationMs, 30000);
  });

  assert.match(requestedTree, /builds\[number,url,result,timestamp,duration,building\]\{0,5\}/);
});

test("Jenkins build get accepts lastSuccessfulBuild and normalizes duration", async () => {
  let requestPath = "";
  await withServer((request, response) => {
    requestPath = request.url;
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({
      number: 12,
      url: "http://jenkins.example.test/job/platform/job/compile/12/",
      displayName: "#12",
      fullDisplayName: "platform/compile #12",
      result: "UNSTABLE",
      building: false,
      timestamp: 1796724000000,
      duration: 65000,
      estimatedDuration: 60000,
      description: "Integration tests reported failures.",
      queueId: 99,
      artifacts: [{ fileName: "report.xml", relativePath: "reports/report.xml" }],
    }));
  }, async (baseUrl) => {
    const result = await runCli(
      ["--json", "jenkins", "build", "get", "platform/compile", "lastSuccessfulBuild"],
      jenkinsEnv(baseUrl),
    );

    assert.equal(result.status, 0, result.stderr);
    const data = JSON.parse(result.stdout).data;
    assert.equal(data.number, 12);
    assert.equal(data.result, "UNSTABLE");
    assert.equal(data.durationMs, 65000);
    assert.equal(data.artifacts[0].fileName, "report.xml");
  });

  assert.match(requestPath, /\/job\/platform\/job\/compile\/lastSuccessfulBuild\/api\/json/);
});

test("Jenkins build log returns only the requested tail lines", async () => {
  let requestPath = "";
  let authorization = "";
  await withServer((request, response) => {
    requestPath = request.url;
    authorization = request.headers.authorization ?? "";
    response.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
    response.end("line one\r\nline two\r\ncompile failed\r\nmake: *** Error 2\r\n");
  }, async (baseUrl) => {
    const result = await runCli(
      ["--json", "jenkins", "build", "log", "platform/compile", "42", "2"],
      jenkinsEnv(baseUrl),
    );

    assert.equal(result.status, 0, result.stderr);
    const data = JSON.parse(result.stdout).data;
    assert.equal(data.totalLines, 4);
    assert.equal(data.returnedLines, 2);
    assert.equal(data.truncated, true);
    assert.equal(data.log, "compile failed\nmake: *** Error 2");
  });

  assert.match(requestPath, /\/job\/platform\/job\/compile\/42\/consoleText$/);
  assert.equal(authorization, expectedAuthorization);
});

test("Jenkins HTTP 403 is reported as authentication or permission failure", async () => {
  await withServer((_request, response) => {
    response.writeHead(403, { "content-type": "text/plain" });
    response.end("secret server response must not be exposed");
  }, async (baseUrl) => {
    const result = await runCli(
      ["--json", "jenkins", "job", "get", "platform/compile"],
      jenkinsEnv(baseUrl),
    );

    assert.equal(result.status, 4);
    const envelope = JSON.parse(result.stdout);
    assert.equal(envelope.error.code, "JENKINS_AUTH_OR_PERMISSION_DENIED");
    assert.doesNotMatch(result.stdout, /secret server response/);
    assert.doesNotMatch(result.stdout, /test-api-token/);
  });
});

test("Jenkins configuration errors identify missing connection fields", async () => {
  const result = await runCli(
    ["--json", "jenkins", "job", "get", "platform/compile"],
    {
      ENGINEER_CLI_JENKINS_URL: "",
      ENGINEER_CLI_JENKINS_USER: "",
      ENGINEER_CLI_JENKINS_TOKEN: "",
      JENKINS_URL: "",
      JENKINS_USER: "",
      JENKINS_API_TOKEN: "",
      JENKINS_TOKEN: "",
    },
  );

  assert.equal(result.status, 2);
  const envelope = JSON.parse(result.stdout);
  assert.equal(envelope.error.code, "JENKINS_CONFIG_REQUIRED");
  assert.match(envelope.error.hint, /API token/);
});

test("Jenkins rejects unsafe job paths and unsupported build selectors before HTTP", async () => {
  const env = jenkinsEnv("https://jenkins.example.test");
  const badJob = await runCli(
    ["--json", "jenkins", "job", "get", "../platform/compile"],
    env,
  );
  assert.equal(badJob.status, 2);
  assert.equal(JSON.parse(badJob.stdout).error.code, "INVALID_JENKINS_JOB");

  const badBuild = await runCli(
    ["--json", "jenkins", "build", "get", "platform/compile", "latest"],
    env,
  );
  assert.equal(badBuild.status, 2);
  assert.equal(JSON.parse(badBuild.stdout).error.code, "INVALID_JENKINS_BUILD");
});

test("Jenkins rejects unsupported recent-build and log-tail limits", async () => {
  const env = jenkinsEnv("https://jenkins.example.test");
  const badLimit = await runCli(
    ["--json", "jenkins", "job", "builds", "platform/compile", "51"],
    env,
  );
  assert.equal(badLimit.status, 2);
  assert.equal(JSON.parse(badLimit.stdout).error.code, "INVALID_ARGUMENT");

  const badTail = await runCli(
    ["--json", "jenkins", "build", "log", "platform/compile", "1", "2001"],
    env,
  );
  assert.equal(badTail.status, 2);
  assert.equal(JSON.parse(badTail.stdout).error.code, "INVALID_ARGUMENT");
});

test("Jenkins HTTP 404 reports a missing Job or Build without leaking response text", async () => {
  await withServer((_request, response) => {
    response.writeHead(404, { "content-type": "text/plain" });
    response.end("internal proxy detail");
  }, async (baseUrl) => {
    const result = await runCli(
      ["--json", "jenkins", "job", "get", "missing/job"],
      jenkinsEnv(baseUrl),
    );

    assert.equal(result.status, 4);
    const envelope = JSON.parse(result.stdout);
    assert.equal(envelope.error.code, "JENKINS_RESOURCE_NOT_FOUND");
    assert.match(envelope.error.hint, /folder\/job name/);
    assert.doesNotMatch(result.stdout, /internal proxy detail/);
  });
});
