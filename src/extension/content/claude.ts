import { claudeAdapter } from "./claudeAdapter.ts";
import { installHandoff } from "./handoff.ts";
import { installJump } from "./jump.ts";
import { install } from "./sync.ts";

if (install(claudeAdapter)) {
  installJump("claude");
  installHandoff("claude");
}
