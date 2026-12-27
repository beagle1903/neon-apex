export class Input {
  private readonly down = new Set<string>();
  private readonly justPressed = new Set<string>();

  private readonly onKeyDown = (e: KeyboardEvent) => {
    if (!this.down.has(e.code)) {
      this.justPressed.add(e.code);
    }
    this.down.add(e.code);
  };

  private readonly onKeyUp = (e: KeyboardEvent) => {
    this.down.delete(e.code);
  };

  private readonly onBlur = () => {
    this.down.clear();
    this.justPressed.clear();
  };

  constructor() {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
  }

  isDown(code: string): boolean {
    return this.down.has(code);
  }

  wasPressed(code: string): boolean {
    return this.justPressed.has(code);
  }

  endFrame(): void {
    this.justPressed.clear();
  }

  clear(): void {
    this.down.clear();
    this.justPressed.clear();
  }

  destroy(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
  }
}
