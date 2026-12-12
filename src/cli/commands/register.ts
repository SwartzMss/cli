import type { Command } from "commander";
import { setCommandMetadata } from "./metadata.js";

const domains = {
  system: {
    description: "Inspect or update the local CLI runtime.",
    load: () => import("./domains/system.js"),
  },
  gitlab: {
    description: "Inspect GitLab projects and merge requests.",
    load: () => import("./domains/gitlab.js"),
  },
  jenkins: {
    description: "Inspect Jenkins jobs and build results.",
    load: () => import("./domains/jenkins.js"),
  },
  event: {
    description: "Capture and inspect local Agent events.",
    load: () => import("./domains/event.js"),
  },
  debug: {
    description: "Inspect Linux Core Dumps and collect debugger evidence.",
    load: () => import("./domains/debug.js"),
  },
  skills: {
    description: "Manage bundled Agent Skills for TRAE.",
    load: () => import("./domains/skills.js"),
  },
} as const;

export type CommandDomain = keyof typeof domains;

/**
 * Root help only needs lightweight domain metadata. The actual command tree
 * for a domain is imported only after that first-level domain is selected.
 */
export function registerDomainHelp(program: Command): void {
  for (const [name, descriptor] of Object.entries(domains)) {
    const command = program
      .command(name)
      .description(descriptor.description);

    setCommandMetadata(command, {
      name,
      access: "read",
    });
    // The placeholder action only reports that a subcommand is required.
    command.action(() => {
      throw new Error("A subcommand is required for " + name + ".");
    });
  }
}

export async function registerSelectedDomain(
  program: Command,
  name: string,
): Promise<boolean> {
  if (!Object.hasOwn(domains, name)) {
    registerDomainHelp(program);
    return false;
  }

  const descriptor = domains[name as CommandDomain];
  const domainModule = await descriptor.load();
  domainModule.registerDomain(program);
  return true;
}
