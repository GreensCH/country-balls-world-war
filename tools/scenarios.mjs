/*
 * Deterministic capture scenario.
 *
 * Every step advances the game by an exact number of 60 Hz frames; nothing
 * depends on wall-clock time. Coordinates are in the game's 960x600 space.
 */
export const VIEWPORT = { width: 960, height: 600 };

export const SCENARIO = [
  { pump: 45, shot: "00_menu", note: "主菜单淡入完成" },
  { move: [480, 300], pump: 15 },
  { shot: "01_menu_hover", note: "悬停标题区" },
  { click: [425, 483], pump: 45, shot: "02_select_china", note: "列表选中 China" },
  { click: [480, 551], pump: 90, shot: "03_game_start", note: "START，镜头推进到中国" },
  { pump: 600, shot: "04_play_12s", note: "开局 12 秒，各地征兵" },
  { drag: [[505, 410], [480, 280]], pump: 12, shot: "05_attack_launch", note: "从本土省拖向北方邻省出兵" },
  { pump: 60, shot: "06_attack_resolve", note: "出兵结算" },
  { pump: 900, shot: "07_play_28s", note: "AI 与玩家继续扩张" },
  { pump: 1800, shot: "08_play_58s", note: "中期局面" },
  { pump: 1800, shot: "09_play_88s", note: "后期局面" },
  { pump: 0, shot: "10_repeat", note: "同一状态二次截图，验证采集稳定" },
];

export const TOTAL_FRAMES = SCENARIO.reduce((sum, step) => sum + (step.pump || 0), 0);
