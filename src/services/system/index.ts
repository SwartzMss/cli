export async function getStatus() {
  // Load only this service's API adapter when the operation is requested.
  const api = await import("../../api/system/index.js");
  return api.readRuntimeStatus();
}
