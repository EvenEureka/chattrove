import { installHandoff } from "./handoff.ts";
import { installJump } from "./jump.ts";
import { kimiAdapter } from "./kimiAdapter.ts";
import { install } from "./sync.ts";

if (install(kimiAdapter)) {
  installJump("kimi");
  installHandoff("kimi");
}
