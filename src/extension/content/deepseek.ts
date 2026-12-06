import { deepseekAdapter } from "./deepseekAdapter.ts";
import { installHandoff } from "./handoff.ts";
import { installJump } from "./jump.ts";
import { install } from "./sync.ts";

if (install(deepseekAdapter)) {
  installJump("deepseek");
  installHandoff("deepseek");
}
