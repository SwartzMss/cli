import {
  cp,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CliError } from "../../../utils/errors.js";
import type { WriteOperation } from "../../../utils/safety/write.js";

const PACKAGE_SKILLS_DIRECTORY = fileURLToPath(
  new URL("../../../../skills/", import.meta.url),
);
const PACKAGE_FILE_URL = new URL("../../../../package.json", import.meta.url);
const MANAGEMENT_FILE = ".leap-cli-managed.json";

type SkillScope = "global" | "project";
type InstalledStatus = "installed" | "not-installed" | "conflict";

interface SkillTargetOptions {
  readonly scope?: string;
  readonly workspace?: string;
}

interface SkillPackage {
  readonly name: string;
  readonly description: string;
  readonly sourceDirectory: string;
}

interface SkillTarget {
  readonly scope: SkillScope;
  readonly directory: string;
}

interface ManagementRecord {
  readonly managedBy: "leap-cli";
  readonly skillName: string;
  readonly packageVersion: string;
}

interface InstalledState {
  readonly status: InstalledStatus;
  readonly packageVersion?: string;
}

interface SkillAction {
  readonly skill: string;
  readonly action: "install" | "update" | "uninstall" | "skip" | "blocked";
  readonly reason?: string;
  readonly installedVersion?: string;
  readonly packageVersion?: string;
  readonly path: string;
}

function fail(
  code: string,
  message: string,
  hint: string,
  details?: unknown,
): never {
  throw new CliError(code, message, {
    hint,
    exitCode: 2,
    ...(details === undefined ? {} : { details }),
  });
}

function isMissingFile(error: unknown): boolean {
  return (
    error !== null &&
    typeof error === "object" &&
    "code" in error &&
    error.code === "ENOENT"
  );
}

function readFrontmatterValue(source: string, key: string): string | undefined {
  const frontmatter = source.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!frontmatter) return undefined;

  const match = frontmatter[1]?.match(
    new RegExp("^" + key + ":\\s*(.*?)\\s*$", "m"),
  );
  if (!match?.[1]) return undefined;

  const value = match[1].trim();
  if (
    value.length >= 2 &&
    ((value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'")))
  ) {
    return value.slice(1, -1);
  }

  return value;
}

async function readPackageVersion(): Promise<string> {
  const packageInfo = JSON.parse(await readFile(PACKAGE_FILE_URL, "utf8")) as {
    version?: unknown;
  };

  if (typeof packageInfo.version !== "string" || !packageInfo.version) {
    throw new CliError(
      "SKILL_PACKAGE_INVALID",
      "The installed leap-cli package does not declare a version.",
      { hint: "Reinstall leap-cli from a valid package release." },
    );
  }

  return packageInfo.version;
}

async function loadPackagedSkills(): Promise<SkillPackage[]> {
  let entries;

  try {
    entries = await readdir(PACKAGE_SKILLS_DIRECTORY, {
      withFileTypes: true,
    });
  } catch (error) {
    if (!isMissingFile(error)) throw error;
    throw new CliError(
      "SKILL_PACKAGE_MISSING",
      "The packaged Skills directory could not be found.",
      {
        hint: "Reinstall leap-cli from a package that includes its skills/ directory.",
        details: { directory: PACKAGE_SKILLS_DIRECTORY },
      },
    );
  }

  const skills: SkillPackage[] = [];

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;

    const sourceDirectory = join(PACKAGE_SKILLS_DIRECTORY, entry.name);
    const skillFile = join(sourceDirectory, "SKILL.md");
    let source: string;

    try {
      source = await readFile(skillFile, "utf8");
    } catch (error) {
      if (isMissingFile(error)) continue;
      throw error;
    }

    const declaredName = readFrontmatterValue(source, "name");
    if (declaredName !== entry.name) {
      throw new CliError(
        "SKILL_PACKAGE_INVALID",
        'Skill directory "' + entry.name + '" does not match its SKILL.md name.',
        {
          hint: "Make the directory name and the SKILL.md frontmatter name identical.",
          details: { directory: entry.name, declaredName: declaredName ?? null },
        },
      );
    }

    skills.push({
      name: entry.name,
      description:
        readFrontmatterValue(source, "description") ??
        "No description provided.",
      sourceDirectory,
    });
  }

  skills.sort((left, right) => left.name.localeCompare(right.name));

  if (skills.length === 0) {
    throw new CliError(
      "SKILL_PACKAGE_EMPTY",
      "No valid Skills were found in the installed leap-cli package.",
      { hint: "Check that each packaged Skill directory contains a valid SKILL.md." },
    );
  }

  return skills;
}

async function resolveTarget(options: SkillTargetOptions): Promise<SkillTarget> {
  const scope = options.scope ?? "global";

  if (scope !== "global" && scope !== "project") {
    fail(
      "SKILL_SCOPE_INVALID",
      'Unsupported Skill installation scope "' + scope + '".',
      'Use "--scope global" or "--scope project".',
    );
  }

  if (scope === "global") {
    if (options.workspace) {
      fail(
        "SKILL_WORKSPACE_NOT_ALLOWED",
        "The --workspace option can only be used with project scope.",
        'Use "--scope project --workspace <path>", or omit --workspace for global installation.',
      );
    }

    return {
      scope,
      directory: join(homedir(), ".trae-cn", "skills"),
    };
  }

  const workspace = resolve(options.workspace || process.cwd());
  let workspaceInfo;

  try {
    workspaceInfo = await stat(workspace);
  } catch (error) {
    if (isMissingFile(error)) {
      fail(
        "SKILL_WORKSPACE_NOT_FOUND",
        "The selected project workspace does not exist.",
        "Provide an existing workspace directory with --workspace.",
        { workspace },
      );
    }
    throw error;
  }

  if (!workspaceInfo.isDirectory()) {
    fail(
      "SKILL_WORKSPACE_INVALID",
      "The selected project workspace is not a directory.",
      "Provide an existing workspace directory with --workspace.",
      { workspace },
    );
  }

  return {
    scope,
    directory: join(workspace, ".trae", "skills"),
  };
}

async function readInstalledState(
  targetDirectory: string,
  skillName: string,
): Promise<InstalledState> {
  const skillDirectory = join(targetDirectory, skillName);
  let directoryInfo;

  try {
    directoryInfo = await lstat(skillDirectory);
  } catch (error) {
    if (isMissingFile(error)) return { status: "not-installed" };
    throw error;
  }

  if (!directoryInfo.isDirectory() || directoryInfo.isSymbolicLink()) {
    return { status: "conflict" };
  }

  const markerPath = join(skillDirectory, MANAGEMENT_FILE);
  let markerInfo: Awaited<ReturnType<typeof lstat>>;
  let markerSource: string;

  try {
    markerInfo = await lstat(markerPath);
    if (!markerInfo.isFile() || markerInfo.isSymbolicLink()) {
      return { status: "conflict" };
    }
    markerSource = await readFile(markerPath, "utf8");
  } catch (error) {
    if (isMissingFile(error)) return { status: "conflict" };
    throw error;
  }

  let marker: Partial<ManagementRecord>;
  try {
    marker = JSON.parse(markerSource) as Partial<ManagementRecord>;
  } catch {
    return { status: "conflict" };
  }

  if (
    marker.managedBy !== "leap-cli" ||
    marker.skillName !== skillName ||
    typeof marker.packageVersion !== "string"
  ) {
    return { status: "conflict" };
  }

  return {
    status: "installed",
    packageVersion: marker.packageVersion,
  };
}

function createManagementRecord(
  skillName: string,
  packageVersion: string,
): ManagementRecord {
  return {
    managedBy: "leap-cli",
    skillName,
    packageVersion,
  };
}

async function stageSkill(
  skill: SkillPackage,
  targetRoot: string,
  packageVersion: string,
): Promise<{ stagingRoot: string; stagedSkillDirectory: string }> {
  await mkdir(targetRoot, { recursive: true });
  const stagingRoot = await mkdtemp(join(targetRoot, ".leap-cli-stage-"));
  const stagedSkillDirectory = join(stagingRoot, skill.name);

  try {
    await cp(skill.sourceDirectory, stagedSkillDirectory, {
      recursive: true,
      errorOnExist: true,
      force: false,
    });
    await writeFile(
      join(stagedSkillDirectory, MANAGEMENT_FILE),
      JSON.stringify(createManagementRecord(skill.name, packageVersion), null, 2) + "\n",
      { encoding: "utf8", flag: "wx" },
    );
    return { stagingRoot, stagedSkillDirectory };
  } catch (error) {
    await rm(stagingRoot, { recursive: true, force: true });
    throw error;
  }
}

async function installOne(
  skill: SkillPackage,
  target: SkillTarget,
  packageVersion: string,
): Promise<void> {
  const targetDirectory = join(target.directory, skill.name);
  const state = await readInstalledState(target.directory, skill.name);

  if (state.status === "installed") {
    throw new CliError(
      "SKILL_ALREADY_INSTALLED",
      'Skill "' + skill.name + '" is already managed by leap-cli.',
      { hint: 'Run "leap-cli --yes skills update ' + skill.name + '" to refresh it.' },
    );
  }

  if (state.status === "conflict") {
    throw new CliError(
      "SKILL_INSTALL_CONFLICT",
      'The target for Skill "' + skill.name + '" already exists and is not managed by leap-cli.',
      {
        hint: "Move or rename the existing directory before installing. leap-cli will not overwrite an unmanaged Skill.",
        details: { path: targetDirectory },
      },
    );
  }

  const staged = await stageSkill(skill, target.directory, packageVersion);
  try {
    const latestState = await readInstalledState(target.directory, skill.name);
    if (latestState.status !== "not-installed") {
      throw new CliError(
        latestState.status === "installed"
          ? "SKILL_ALREADY_INSTALLED"
          : "SKILL_INSTALL_CONFLICT",
        'The target for Skill "' + skill.name + '" changed during installation.',
        {
          hint: "Inspect the target directory and retry. leap-cli will not overwrite an existing Skill.",
          details: { path: targetDirectory, status: latestState.status },
        },
      );
    }
    await rename(staged.stagedSkillDirectory, targetDirectory);
  } finally {
    await rm(staged.stagingRoot, { recursive: true, force: true });
  }
}

async function updateOne(
  skill: SkillPackage,
  target: SkillTarget,
  packageVersion: string,
): Promise<void> {
  const targetDirectory = join(target.directory, skill.name);
  const state = await readInstalledState(target.directory, skill.name);

  if (state.status !== "installed") {
    throw new CliError(
      state.status === "conflict"
        ? "SKILL_UPDATE_CONFLICT"
        : "SKILL_NOT_INSTALLED",
      'Skill "' + skill.name + '" is not a leap-cli-managed installation.',
      {
        hint: "Install it first with leap-cli, or inspect the existing directory before changing it.",
        details: { path: targetDirectory, status: state.status },
      },
    );
  }

  const staged = await stageSkill(skill, target.directory, packageVersion);
  const backupDirectory = join(staged.stagingRoot, "previous");
  let previousMoved = false;

  try {
    const latestState = await readInstalledState(target.directory, skill.name);
    if (latestState.status !== "installed") {
      throw new CliError(
        "SKILL_UPDATE_CONFLICT",
        'Skill "' + skill.name + '" changed during update.',
        {
          hint: "Re-run skills list and inspect the target before retrying.",
          details: { path: targetDirectory, status: latestState.status },
        },
      );
    }
    await rename(targetDirectory, backupDirectory);
    previousMoved = true;
    await rename(staged.stagedSkillDirectory, targetDirectory);
    previousMoved = false;
    await rm(backupDirectory, { recursive: true, force: true }).catch(() => undefined);
  } catch (error) {
    if (previousMoved) {
      await rename(backupDirectory, targetDirectory).catch(() => undefined);
    }
    throw error;
  } finally {
    await rm(staged.stagingRoot, { recursive: true, force: true });
  }
}

function selectSkills(
  name: string | undefined,
  all: boolean,
  skills: readonly SkillPackage[],
  operation: string,
): SkillPackage[] {
  if (all && name) {
    fail(
      "SKILL_SELECTION_INVALID",
      "Specify either a Skill name or --all for " + operation + ", not both.",
      'Use "leap-cli skills ' + operation + ' <name>" or "leap-cli skills ' + operation + ' --all".',
    );
  }

  if (!all && !name) {
    fail(
      "SKILL_SELECTION_REQUIRED",
      "Specify a Skill name or --all for " + operation + ".",
      'Use "leap-cli skills ' + operation + ' <name>" or "leap-cli skills ' + operation + ' --all".',
    );
  }

  if (all) return [...skills];

  const selected = skills.find((skill) => skill.name === name);
  if (!selected) {
    fail(
      "SKILL_NOT_FOUND",
      'Skill "' + name + '" is not included in this leap-cli package.',
      "Run leap-cli skills list to see the available Skills.",
      { requestedSkill: name, availableSkills: skills.map((skill) => skill.name) },
    );
  }

  return [selected];
}

async function buildInstallPlan(
  skills: readonly SkillPackage[],
  target: SkillTarget,
  packageVersion: string,
): Promise<{
  agent: "TRAE";
  scope: SkillScope;
  targetDirectory: string;
  actions: SkillAction[];
}> {
  const actions: SkillAction[] = [];

  for (const skill of skills) {
    const state = await readInstalledState(target.directory, skill.name);
    actions.push({
      skill: skill.name,
      action:
        state.status === "not-installed"
          ? "install"
          : state.status === "installed"
            ? "skip"
            : "blocked",
      ...(state.packageVersion
        ? { installedVersion: state.packageVersion }
        : {}),
      packageVersion,
      ...(state.status === "installed"
        ? { reason: "already-managed" }
        : state.status === "conflict"
          ? { reason: "target-exists-and-is-not-managed" }
          : {}),
      path: join(target.directory, skill.name),
    });
  }

  return {
    agent: "TRAE",
    scope: target.scope,
    targetDirectory: target.directory,
    actions,
  };
}

export async function listSkills(
  options: SkillTargetOptions,
): Promise<{
  agent: "TRAE";
  scope: SkillScope;
  targetDirectory: string;
  packageVersion: string;
  skills: Array<{
    name: string;
    description: string;
    status: InstalledStatus;
    installedVersion?: string;
    path: string;
  }>;
}> {
  const [skills, target, packageVersion] = await Promise.all([
    loadPackagedSkills(),
    resolveTarget(options),
    readPackageVersion(),
  ]);

  const result = [];
  for (const skill of skills) {
    const state = await readInstalledState(target.directory, skill.name);
    result.push({
      name: skill.name,
      description: skill.description,
      status: state.status,
      ...(state.packageVersion
        ? { installedVersion: state.packageVersion }
        : {}),
      path: join(target.directory, skill.name),
    });
  }

  return {
    agent: "TRAE",
    scope: target.scope,
    targetDirectory: target.directory,
    packageVersion,
    skills: result,
  };
}

export async function createInstallOperation(
  name: string | undefined,
  all: boolean,
  options: SkillTargetOptions,
): Promise<WriteOperation<unknown, unknown>> {
  const [skills, target, packageVersion] = await Promise.all([
    loadPackagedSkills(),
    resolveTarget(options),
    readPackageVersion(),
  ]);
  const selected = selectSkills(name, all, skills, "install");

  return {
    preview: async () =>
      buildInstallPlan(selected, target, packageVersion),
    commit: async () => {
      const plan = await buildInstallPlan(selected, target, packageVersion);
      const blocked = plan.actions.filter((action) => action.action === "blocked");
      if (blocked.length > 0) {
        throw new CliError(
          "SKILL_INSTALL_CONFLICT",
          "One or more Skill targets already exist and are not managed by leap-cli.",
          {
            hint: "Inspect or move the conflicting directories. leap-cli never overwrites unmanaged Skills.",
            details: { conflicts: blocked },
            exitCode: 2,
          },
        );
      }

      const installed: string[] = [];
      const skipped: string[] = [];

      for (const action of plan.actions) {
        const skill = selected.find((item) => item.name === action.skill)!;
        if (action.action === "skip") {
          skipped.push(skill.name);
          continue;
        }
        await installOne(skill, target, packageVersion);
        installed.push(skill.name);
      }

      return {
        agent: "TRAE",
        scope: target.scope,
        targetDirectory: target.directory,
        installed,
        skipped,
      };
    },
  };
}

export async function createUpdateOperation(
  name: string | undefined,
  all: boolean,
  options: SkillTargetOptions,
): Promise<WriteOperation<unknown, unknown>> {
  const [skills, target, packageVersion] = await Promise.all([
    loadPackagedSkills(),
    resolveTarget(options),
    readPackageVersion(),
  ]);
  const selected = selectSkills(name, all, skills, "update");

  async function getManagedSkills(): Promise<{
    selected: SkillPackage[];
    actions: SkillAction[];
  }> {
    const managed: SkillPackage[] = [];
    const actions: SkillAction[] = [];

    for (const skill of selected) {
      const state = await readInstalledState(target.directory, skill.name);
      if (state.status === "conflict") {
        if (!all) {
          throw new CliError(
            "SKILL_UPDATE_CONFLICT",
            'Skill "' + skill.name + '" exists but is not managed by leap-cli.',
            {
              hint: "leap-cli will not overwrite a Skill it does not own.",
              details: { path: join(target.directory, skill.name) },
              exitCode: 2,
            },
          );
        }
        continue;
      }
      if (state.status === "not-installed") {
        if (!all) {
          throw new CliError(
            "SKILL_NOT_INSTALLED",
            'Skill "' + skill.name + '" is not installed for TRAE.',
            {
              hint: 'Install it first with "leap-cli --yes skills install ' + skill.name + '".',
              details: { path: join(target.directory, skill.name) },
              exitCode: 2,
            },
          );
        }
        continue;
      }

      managed.push(skill);
      actions.push({
        skill: skill.name,
        action: "update",
        ...(state.packageVersion
          ? { installedVersion: state.packageVersion }
          : {}),
        packageVersion,
        path: join(target.directory, skill.name),
      });
    }

    return { selected: managed, actions };
  }

  return {
    preview: async () => {
      const plan = await getManagedSkills();
      return {
        agent: "TRAE",
        scope: target.scope,
        targetDirectory: target.directory,
        actions: plan.actions,
        note: "Updating replaces the contents of each leap-cli-managed Skill directory.",
      };
    },
    commit: async () => {
      const plan = await getManagedSkills();
      for (const skill of plan.selected) {
        await updateOne(skill, target, packageVersion);
      }
      return {
        agent: "TRAE",
        scope: target.scope,
        targetDirectory: target.directory,
        updated: plan.selected.map((skill) => skill.name),
      };
    },
  };
}

export async function createUninstallOperation(
  name: string | undefined,
  all: boolean,
  options: SkillTargetOptions,
): Promise<WriteOperation<unknown, unknown>> {
  const [skills, target] = await Promise.all([
    loadPackagedSkills(),
    resolveTarget(options),
  ]);
  const selected = selectSkills(name, all, skills, "uninstall");

  async function getManagedSkills(): Promise<{
    selected: SkillPackage[];
    actions: SkillAction[];
  }> {
    const managed: SkillPackage[] = [];
    const actions: SkillAction[] = [];

    for (const skill of selected) {
      const state = await readInstalledState(target.directory, skill.name);
      if (state.status !== "installed") {
        if (!all) {
          throw new CliError(
            state.status === "conflict"
              ? "SKILL_UNINSTALL_CONFLICT"
              : "SKILL_NOT_INSTALLED",
            'Skill "' + skill.name + '" is not a leap-cli-managed installation.',
            {
              hint: "Only Skills installed and marked by leap-cli can be removed by this command.",
              details: { path: join(target.directory, skill.name), status: state.status },
              exitCode: 2,
            },
          );
        }
        continue;
      }

      managed.push(skill);
      actions.push({
        skill: skill.name,
        action: "uninstall",
        ...(state.packageVersion
          ? { installedVersion: state.packageVersion }
          : {}),
        path: join(target.directory, skill.name),
      });
    }

    return { selected: managed, actions };
  }

  return {
    preview: async () => {
      const plan = await getManagedSkills();
      return {
        agent: "TRAE",
        scope: target.scope,
        targetDirectory: target.directory,
        actions: plan.actions,
      };
    },
    commit: async () => {
      const plan = await getManagedSkills();
      for (const skill of plan.selected) {
        const state = await readInstalledState(target.directory, skill.name);
        if (state.status !== "installed") {
          throw new CliError(
            "SKILL_UNINSTALL_CONFLICT",
            'Skill "' + skill.name + '" changed before it could be removed.',
            {
              hint: "Re-run skills list and inspect the target before retrying.",
              details: { path: join(target.directory, skill.name) },
              exitCode: 2,
            },
          );
        }
        await rm(join(target.directory, skill.name), {
          recursive: true,
          force: false,
        });
      }

      return {
        agent: "TRAE",
        scope: target.scope,
        targetDirectory: target.directory,
        uninstalled: plan.selected.map((skill) => skill.name),
      };
    },
  };
}
