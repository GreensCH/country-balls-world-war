// Original audio clips extracted from the Unity build (game/Build/*.data).
const FILES: Record<string, string> = {
  click: "Button_-_Click.m4a",
  open: "Open.m4a",
  purchase: "Purchase.m4a",
  get: "Get_1.m4a",
  get2: "Get_2.m4a",
  cheer: "Cheer.m4a",
  lose: "Lose_1.m4a",
  youLose: "You_Lose_(5).m4a",
  attack1: "Attack_1.m4a",
  attack2: "Attack_2.m4a",
  attack3: "Attack_3.m4a",
  damage1: "Damage_1.m4a",
  damage2: "Damage_2.m4a",
  damage3: "Damage_3.m4a",
  theme: "Rezoner-Pirates-Theme.m4a",
  happy: "Happy_walk.m4a",
  nuke: "etfx_explosion_nuke.m4a",
  power: "Special_&_Powerup_(11).m4a",
};

export class GameAudio {
  private base: string;
  private muted = false;
  private theme: HTMLAudioElement | null = null;

  constructor(base: string) {
    this.base = base;
  }

  private url(key: string): string | null {
    const f = FILES[key];
    return f ? `${this.base}/audio/${encodeURIComponent(f)}` : null;
  }

  play(key: string, volume = 0.5): void {
    if (this.muted) return;
    const src = this.url(key);
    if (!src) return;
    try {
      const a = new Audio(src);
      a.volume = volume;
      void a.play().catch(() => {});
    } catch { /* ignore */ }
  }

  playTheme(): void {
    if (this.muted || !FILES.theme) return;
    if (!this.theme) {
      this.theme = new Audio(this.url("theme")!);
      this.theme.loop = true;
      this.theme.volume = 0.25;
    }
    void this.theme.play().catch(() => {});
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.theme) { if (m) this.theme.pause(); else void this.theme.play().catch(() => {}); }
  }
}
