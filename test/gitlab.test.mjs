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

function gitLabEnv(baseUrl) {
  return {
    ENGINEER_CLI_GITLAB_URL: baseUrl,
    ENGINEER_CLI_GITLAB_TOKEN: "test-token",
    GITLAB_URL: "",
    GITLAB_TOKEN: "",
  };
}

test("GitLab MR get encodes project paths and uses the configured token", async () => {
  const requests = [];
  await withServer((request, response) => {
    requests.push({
      url: request.url,
      authorization: request.headers.authorization,
    });
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({
      id: 321,
      iid: 17,
      title: "Add retry handling",
      description: "Review the API retry behavior.",
      state: "opened",
      draft: false,
      source_branch: "feature/retry",
      target_branch: "main",
      author: { id: 4, name: "Example User", username: "example" },
      reviewers: [{ id: 8, name: "Reviewer", username: "reviewer" }],
      web_url: "https://gitlab.example.test/group/project/-/merge_requests/17",
      detailed_merge_status: "mergeable",
      has_conflicts: false,
      blocking_discussions_resolved: true,
      sha: "abc123",
      head_pipeline: { id: 99, status: "success", web_url: "https://gitlab.example.test/pipelines/99" },
    }));
  }, async (baseUrl) => {
    const result = await runCli(
      ["--json", "gitlab", "mr", "get", "group/project", "17"],
      gitLabEnv(baseUrl),
    );

    assert.equal(result.status, 0, result.stderr);
    const envelope = JSON.parse(result.stdout);
    assert.equal(envelope.status, "success");
    assert.equal(envelope.data.project, "group/project");
    assert.equal(envelope.data.iid, 17);
    assert.equal(envelope.data.title, "Add retry handling");
    assert.equal(envelope.data.detailedMergeStatus, "mergeable");
    assert.equal(envelope.data.headPipeline.status, "success");
    assert.equal(envelope.context.command, "gitlab mr get");
  });

  assert.equal(requests.length, 1);
  assert.equal(
    requests[0].url,
    "/api/v4/projects/group%2Fproject/merge_requests/17",
  );
  assert.equal(requests[0].authorization, "Bearer test-token");
});

test("GitLab diff falls back to x-next-page and reports complete results", async () => {
  const requestedPages = [];
  await withServer((request, response) => {
    const url = new URL(request.url, "http://localhost");
    requestedPages.push(url.searchParams.get("page"));
    const page = url.searchParams.get("page");
    response.setHeader("content-type", "application/json");

    if (page === "1") {
      response.setHeader("x-next-page", "2");
      response.end(JSON.stringify([{
        old_path: "src/old.ts",
        new_path: "src/new.ts",
        diff: "@@ -1 +1 @@\n-old\n+new",
        renamed_file: true,
      }]));
      return;
    }

    response.setHeader("x-next-page", "");
    response.end(JSON.stringify([{
      old_path: "test/new.test.ts",
      new_path: "test/new.test.ts",
      diff: "@@ -0,0 +1 @@\n+test",
      new_file: true,
    }]));
  }, async (baseUrl) => {
    const result = await runCli(
      ["--json", "gitlab", "mr", "diff", "42", "7"],
      gitLabEnv(baseUrl),
    );

    assert.equal(result.status, 0, result.stderr);
    const envelope = JSON.parse(result.stdout);
    assert.equal(envelope.data.files.length, 2);
    assert.equal(envelope.data.files[0].renamedFile, true);
    assert.equal(envelope.data.files[1].newFile, true);
    assert.deepEqual(envelope.data.pagination, {
      pagesFetched: 2,
      perPage: 100,
      truncated: false,
      nextPage: null,
    });
  });

  assert.deepEqual(requestedPages, ["1", "2"]);
});

test("GitLab diff follows the next Link and preserves its query parameters", async () => {
  const requests = [];
  await withServer((request, response) => {
    const url = new URL(request.url, "http://localhost");
    const page = url.searchParams.get("page");
    requests.push([page, url.searchParams.get("cursor")]);
    response.setHeader("content-type", "application/json");
    if (page === "1") {
      response.setHeader("Link", '<?page=1>; rel="first", <?page=2&cursor=next%2Cpage>; rel="next"');
      response.setHeader("x-next-page", "4");
    } else if (page === "2") {
      response.setHeader("Link", '<?page=3>; rel="next"');
    }
    response.end(JSON.stringify([{ new_path: `page-${page}.txt` }]));
  }, async (baseUrl) => {
    const result = await runCli(
      ["--json", "gitlab", "mr", "diff", "42", "7"], gitLabEnv(baseUrl),
    );
    assert.equal(result.status, 0, result.stderr);
    const { data } = JSON.parse(result.stdout);
    assert.deepEqual(data.files.map((file) => file.newPath), ["page-1.txt", "page-2.txt", "page-3.txt"]);
    assert.deepEqual(data.pagination, {
      pagesFetched: 3, perPage: 100, truncated: false, nextPage: null,
    });
  });
  assert.deepEqual(requests, [["1", null], ["2", "next,page"], ["3", null]]);
});

test("GitLab diff reports incomplete results when the next Link leaves the configured API", async () => {
  let otherRequests = 0;
  await withServer((_request, response) => {
    otherRequests++;
    response.end("[]");
  }, async (otherUrl) => {
    await withServer((_request, response) => {
      response.setHeader("content-type", "application/json");
      response.setHeader("Link", `<${otherUrl}/api/v4/projects/42/merge_requests/7/diffs?page=2>; rel="next"`);
      response.end(JSON.stringify([{ new_path: "first.txt" }]));
    }, async (baseUrl) => {
      const result = await runCli(
        ["--json", "gitlab", "mr", "diff", "42", "7"], gitLabEnv(baseUrl),
      );
      assert.equal(result.status, 0, result.stderr);
      const { data } = JSON.parse(result.stdout);
      assert.equal(data.files.length, 1);
      assert.deepEqual(data.pagination, {
        pagesFetched: 1, perPage: 100, truncated: true, nextPage: null,
      });
    });
  });
  assert.equal(otherRequests, 0);
});

test("GitLab MR pipelines return status and URL metadata", async () => {
  await withServer((request, response) => {
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify([{
      id: 88,
      status: "failed",
      ref: "feature/bugfix",
      sha: "deadbeef",
      web_url: "https://gitlab.example.test/group/project/-/pipelines/88",
      created_at: "2026-12-08T10:00:00Z",
      finished_at: "2026-12-08T10:02:00Z",
      duration: 120,
    }]));
  }, async (baseUrl) => {
    const result = await runCli(
      ["--json", "gitlab", "mr", "pipelines", "42", "7"],
      gitLabEnv(baseUrl),
    );

    assert.equal(result.status, 0, result.stderr);
    const data = JSON.parse(result.stdout).data;
    assert.equal(data.pipelines.length, 1);
    assert.equal(data.pipelines[0].status, "failed");
    assert.equal(data.pipelines[0].duration, 120);
    assert.match(data.pipelines[0].webUrl, /pipelines\/88/);
  });
});

test("GitLab approvals preserve Community Edition's partial response", async () => {
  await withServer((_request, response) => {
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({
      approved: true,
      approved_by: [{
        approved_at: "2026-12-08T10:00:00Z",
        user: { id: 9, name: "Reviewer", username: "reviewer" },
      }],
      user_can_approve: false,
      user_has_approved: false,
    }));
  }, async (baseUrl) => {
    const result = await runCli(
      ["--json", "gitlab", "mr", "approvals", "42", "7"],
      gitLabEnv(baseUrl),
    );

    assert.equal(result.status, 0, result.stderr);
    const data = JSON.parse(result.stdout).data;
    assert.equal(data.approved, true);
    assert.equal(data.approvalRequirementsAvailable, false);
    assert.equal(data.approvalsRequired, null);
    assert.equal(data.approvedBy[0].user.username, "reviewer");
  });
});

test("GitLab discussions count unresolved review threads", async () => {
  await withServer((_request, response) => {
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify([
      {
        id: "discussion-open",
        notes: [{
          id: 1,
          body: "Please handle the null case.",
          resolvable: true,
          resolved: false,
          author: { id: 2, name: "Reviewer", username: "reviewer" },
        }],
      },
      {
        id: "discussion-resolved",
        notes: [{
          id: 2,
          body: "Fixed.",
          resolvable: true,
          resolved: true,
        }],
      },
    ]));
  }, async (baseUrl) => {
    const result = await runCli(
      ["--json", "gitlab", "mr", "discussions", "42", "7"],
      gitLabEnv(baseUrl),
    );

    assert.equal(result.status, 0, result.stderr);
    const data = JSON.parse(result.stdout).data;
    assert.equal(data.discussions.length, 2);
    assert.equal(data.unresolvedCount, 1);
  });
});

test("GitLab commands fail with an actionable error when configuration is missing", async () => {
  const result = await runCli(
    ["--json", "gitlab", "mr", "get", "group/project", "17"],
    {
      ENGINEER_CLI_GITLAB_URL: "",
      ENGINEER_CLI_GITLAB_TOKEN: "",
      GITLAB_URL: "",
      GITLAB_TOKEN: "",
    },
  );

  assert.equal(result.status, 2);
  const envelope = JSON.parse(result.stdout);
  assert.equal(envelope.error.code, "GITLAB_CONFIG_REQUIRED");
  assert.match(envelope.error.hint, /read_api/);
  assert.equal(JSON.stringify(envelope).includes("test-token"), false);
});

test("GitLab merge request IID is validated before making an API request", async () => {
  const result = await runCli(
    ["--json", "gitlab", "mr", "get", "group/project", "not-a-number"],
    gitLabEnv("https://gitlab.example.test"),
  );

  assert.equal(result.status, 2);
  assert.equal(
    JSON.parse(result.stdout).error.code,
    "INVALID_MERGE_REQUEST_IID",
  );
});
