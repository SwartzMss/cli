import { writeProgress } from "../../../presenters/index.js";
import type { CliContext } from "../../context.js";

export async function handleStatus(context: CliContext) {
  writeProgress("Reading local runtime status.", context);

  // This command reads local process information; it is not a platform API.
  const runtime = await import("../../../runtime/system.js");
  return runtime.readRuntimeStatus();
}
