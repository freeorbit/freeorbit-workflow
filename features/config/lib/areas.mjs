// What an area's entry in the config must be: an id and a story prefix the
// kit's IDs and folders can carry, and a docs folder inside the project.
// `wf init` holds its answers to it, and the config writer a changed list.

import { relativeInside } from "../../../shared/files.mjs";
import { CHOICES } from "./config.mjs";

/** The problems with a list of areas, a line each. An area may leave its docs folder and its kind out. */
export function areaProblems(areas) {
  return areas.flatMap((area) => {
    const problems = [];
    if (!/^[a-z][a-z0-9-]*$/.test(area.id ?? "")) problems.push(`area id ${JSON.stringify(area.id)} is not lowercase words joined by hyphens`);
    if (!/^[A-Z]{2,5}$/.test(area.prefix ?? "")) problems.push(`area ${area.id} needs a story prefix of 2 to 5 capitals`);
    if (area.docs != null && (!area.docs.startsWith("docs/") || !relativeInside(area.docs))) problems.push(`area ${area.id} needs a docs folder under docs/`);
    if (area.kind != null && !Object.hasOwn(CHOICES.kind, area.kind)) problems.push(`area ${area.id} has kind ${JSON.stringify(area.kind)}, which is not one of ${Object.keys(CHOICES.kind).join(", ")}`);
    return problems;
  });
}
