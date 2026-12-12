import { rmSync } from "node:fs";

// TypeScript leaves output from deleted source files in the build directory.
rmSync(new URL("../dist", import.meta.url), { recursive: true, force: true });
