import { writeProgress } from "../../../presenters/index.js";
import type { CliContext } from "../../context.js";

export async function handleStatus(context: CliContext) {
  writeProgress("Reading local runtime status.", context);

  // The service namespace is loaded only when system status is invoked.
  const service = await import("../../../services/system/index.js");
  return service.getStatus();
}
