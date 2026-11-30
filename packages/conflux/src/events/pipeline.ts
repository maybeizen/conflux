/**
 * Per-instance event pipeline state controller for halting and resuming event dispatch.
 */
export class EventPipelineController {
  private halted = false;

  /**
   * Halts event handler execution on this controller.
   */
  halt(): void {
    this.halted = true;
  }

  /**
   * Resumes event handler execution on this controller.
   */
  resume(): void {
    this.halted = false;
  }

  /**
   * Returns whether event handling is currently halted.
   *
   * @returns `true` when halted, otherwise `false`.
   */
  isHalted(): boolean {
    return this.halted;
  }
}
