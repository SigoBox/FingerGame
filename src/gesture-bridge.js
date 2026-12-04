// The only adapter that turns a recognized gesture into gameplay. Uses public game APIs, not fake DOM clicks.
export class GestureBridge {
  constructor(spells, cleave) { this.spells = spells; this.cleave = cleave; this.casting = false; this.selected = null; }
  cancel() {
    if (this.casting) this.spells.cancel();
    this.spells.aimAt(null); this.casting = false; this.selected = null;
  }
  apply(state, active = true) {
    if (!active || !state || state.event === 'cancel') { this.cancel(); return; }
    if (this.casting && this.selected !== this.spells.selected) { this.cancel(); return; }
    // A grace sample cannot start/release/move a spell. Only an already-held input survives it.
    if (state.coasting) { if (!this.casting) this.cancel(); return; }
    if (!state.tracked) { this.cancel(); return; }
    this.spells.aimAt(state.cursor);
    this.cleave?.point(state.cursor.x, state.cursor.y);
    if (state.event === 'start') {
      if (this.spells.key === 'cleave' && !this.cleave?.beginStroke(state.cursor.x, state.cursor.y)) return;
      this.selected = this.spells.selected; this.casting = true; this.spells.press();
    } else if (state.event === 'end' && this.casting) {
      this.spells.release(); this.casting = false; this.selected = null;
    }
  }
}
