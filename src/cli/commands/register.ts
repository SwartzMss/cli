import type { Command } from "commander";

const domains = {
  system: {
    description: "Inspect the local CLI runtime.",
    load: () => import("./domains/system.js"),
  },
} as const;

export type CommandDomain = keyof typeof domains;

/**
 * Root help only needs lightweight domain metadata. The actual command tree
 * for a domain is imported only after that first-level domain is selected.
 */
export function registerDomainHelp(program: Command): void {
  for (const [name, descriptor] of Object.entries(domains)) {
    program
      .command(name)
      .description(descriptor.description)
      .action(() => {
        throw new Error(`A subcommand is required for ${name}.`);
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
