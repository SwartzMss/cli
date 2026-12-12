import { inspectDebugToolchain } from "../../../runtime/debug/toolchain.js";

export async function handleDebugDoctor(
  options: { readonly gdb?: string; readonly readelf?: string },
) {
  return inspectDebugToolchain(options);
}
