// What design adds to ask pages: each frame's picture, by the frame's name, for the chunk page's panel. Ask finds
// this file through the registry's hook(), while design is on.

import { projectPath } from "../../shared/files.mjs";
import { designPaths, frameFiles } from "./lib/frames.mjs";

/** Each design frame's picture in the project at `root`, by the frame's name; it throws when there is no design folder. */
export const framePictures = (root, config) => new Map(frameFiles(designPaths(root, config)).map((frame) => [frame.name, projectPath(root, frame.png)]));
