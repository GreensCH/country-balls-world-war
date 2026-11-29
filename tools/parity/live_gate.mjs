// Release gate: a curated subset that must match locally on the live site.
import { execFileSync } from "node:child_process";
const BASE = process.env.LIVE_BASE || "https://blog.yourenlv.top/country-balls-world-war";
const ONLY = [
  "menu", "menu_scrolled", "scroll_menu_scrolled1", "zoom_menu", "ball_china", "ball_russia",
  "selection_china", "selection_russia", "gameplay_1s", "gameplay_5s", "gameplay_30s",
  "gameplay_120s", "gameplay_240s", "brazil_1s", "canada_1s", "australia_1s",
  "russia_1s", "usa_1s", "zoom_ball_brazil",
].join(",");
execFileSync("node", ["tools/parity/accept.mjs", BASE, "reports/parity/accept-live", `--only=${ONLY}`, "--pace=4000"], { stdio: "inherit" });
