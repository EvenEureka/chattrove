import { chatgptAdapter } from "./chatgptAdapter.ts";
import { installJump } from "./jump.ts";
import { install } from "./sync.ts";

if (install(chatgptAdapter)) installJump("chatgpt");
