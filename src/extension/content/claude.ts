import { claudeAdapter } from "./claudeAdapter.ts";
import { installJump } from "./jump.ts";
import { install } from "./sync.ts";

if (install(claudeAdapter)) installJump("claude");
