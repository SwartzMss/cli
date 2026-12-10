import type { Command } from "commander";
import { attachCommandAction } from "../execute.js";
import { setCommandMetadata } from "../metadata.js";

function registerCommand(
  command: Command,
  name: string,
  access: "read" | "local",
  handler: () => Promise<unknown>,
): void {
  setCommandMetadata(command, { name, access });
  attachCommandAction(command, handler);
}

function analysisOption(command: Command): Command {
  return command.requiredOption(
    "--analysis <analysis-id>",
    "Local Analysis Session ID returned by debug core analyze.",
  );
}

export function registerDomain(program: Command): void {
  const debug = program
    .command("debug")
    .description("Inspect Linux Core Dumps and collect debugger evidence.");

  const doctor = debug
    .command("doctor")
    .description("Check the local Linux debugging toolchain.")
    .option("--gdb <path>", "GDB executable to check.", "gdb")
    .option("--readelf <path>", "readelf executable to check.", "readelf");

  registerCommand(doctor, "debug doctor", "read", async () => {
    const handler = await import("../../handlers/debug/doctor.js");
    return handler.handleDebugDoctor(doctor.opts());
  });

  const core = debug
    .command("core")
    .description("Inspect and analyze Linux ELF Core Dumps.");

  const inspect = core
    .command("inspect")
    .description("Inspect Core and executable ELF metadata.")
    .requiredOption("--core <path>", "Path to the ELF Core Dump.")
    .requiredOption("--exe <path>", "Path to the matching executable.");

  registerCommand(inspect, "debug core inspect", "read", async () => {
    const handler = await import("../../handlers/debug/core.js");
    const options = inspect.opts<{ core: string; exe: string }>();
    return handler.handleCoreInspect(options.core, options.exe);
  });

  const analyze = core
    .command("analyze")
    .description("Create a local Analysis Session and collect initial Core evidence.")
    .requiredOption("--core <path>", "Path to the ELF Core Dump.")
    .requiredOption("--exe <path>", "Path to the matching executable.")
    .option("--gdb <path>", "GDB executable or cross-GDB path.", "gdb")
    .option("--gdb-timeout <milliseconds>", "Per-command GDB timeout (1000-300000 ms).", "60000")
    .option("--sysroot <path>", "Target system root used to resolve shared libraries.")
    .option("--solib-search-path <paths>", "Shared-library search directories separated by the platform path delimiter.")
    .option("--source-root <path>", "Source directory used for source lookup.");

  registerCommand(analyze, "debug core analyze", "local", async () => {
    const handler = await import("../../handlers/debug/core.js");
    return handler.handleCoreAnalyze(analyze.opts());
  });

  const threads = analysisOption(
    core
      .command("threads")
      .description("List threads from an existing Analysis Session."),
  );

  registerCommand(threads, "debug core threads", "local", async () => {
    const handler = await import("../../handlers/debug/core.js");
    return handler.handleCoreThreads(threads.opts<{ analysis: string }>().analysis);
  });

  const backtrace = analysisOption(
    core
      .command("backtrace")
      .description("Collect the backtrace for one thread or all threads."),
  )
    .option("--thread <id>", "Thread ID returned by debug core threads.")
    .option("--all", "Collect backtraces for all threads.");

  registerCommand(backtrace, "debug core backtrace", "local", async () => {
    const handler = await import("../../handlers/debug/core.js");
    return handler.handleCoreBacktrace(
      backtrace.opts<{ analysis: string; thread?: string; all?: boolean }>().analysis,
      backtrace.opts(),
    );
  });

  const frame = analysisOption(
    core
      .command("frame")
      .description("Inspect one stack frame and optionally its locals.")
      .requiredOption("--thread <id>", "Thread ID returned by debug core threads.")
      .requiredOption("--frame <level>", "Zero-based frame level returned by backtrace."),
  ).option("--locals", "Include local variables and function arguments.");

  registerCommand(frame, "debug core frame", "local", async () => {
    const handler = await import("../../handlers/debug/core.js");
    return handler.handleCoreFrame(
      frame.opts<{ analysis: string; thread: string; frame: string; locals?: boolean }>().analysis,
      frame.opts(),
    );
  });

  const registers = analysisOption(
    core
      .command("registers")
      .description("Read register values for a thread.")
      .requiredOption("--thread <id>", "Thread ID returned by debug core threads."),
  );

  registerCommand(registers, "debug core registers", "local", async () => {
    const handler = await import("../../handlers/debug/core.js");
    const options = registers.opts<{ analysis: string; thread: string }>();
    return handler.handleCoreRegisters(options.analysis, options.thread);
  });

  const libraries = analysisOption(
    core
      .command("libraries")
      .description("List shared libraries loaded in the Core Dump."),
  );

  registerCommand(libraries, "debug core libraries", "local", async () => {
    const handler = await import("../../handlers/debug/core.js");
    return handler.handleCoreLibraries(libraries.opts<{ analysis: string }>().analysis);
  });

  const exportCommand = analysisOption(
    core
      .command("export")
      .description("Export collected Analysis Session evidence.")
      .option("--format <format>", "Export format: markdown or json.", "markdown")
      .option("--output <path>", "Optional output path. Existing files are not overwritten."),
  );

  registerCommand(exportCommand, "debug core export", "local", async () => {
    const handler = await import("../../handlers/debug/core.js");
    return handler.handleCoreExport(
      exportCommand.opts<{ analysis: string; format?: string; output?: string }>().analysis,
      exportCommand.opts(),
    );
  });
}
