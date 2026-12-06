import { geminiAdapter } from "./geminiAdapter.ts";
import { installHandoff } from "./handoff.ts";
import { installJump } from "./jump.ts";
import { install } from "./sync.ts";

if (install(geminiAdapter)) {
  installJump("gemini");
  installHandoff("gemini");
}
