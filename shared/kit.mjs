// The kit's own folder: the package a project installs, and the plugin Claude Code copies, whatever part of the kit
// asks. It names no feature, so every part can find the kit's files from it.

import { fileURLToPath } from "node:url";

/** The kit's root folder, with a trailing separator. */
export const KIT_ROOT = fileURLToPath(new URL("../", import.meta.url));
