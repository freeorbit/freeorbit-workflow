// What the team server adds to ask pages and the questions log: publishing a page, its replies, its live state, and a
// question, and waiting on the server. Ask and wf question find this file through the registry's hook(); teamFor
// gives no server while team is off, so every page then stays on this computer.

export { pageAddress, publishPage, removePage, sendLive, sendMore, sendReply, teamFor, Unreachable } from "./lib/client.mjs";
export { closeQuestion, publishRecorded, runTeamQuestion } from "./lib/questions.mjs";
export { teamOf, waitTeam } from "./lib/wait.mjs";
