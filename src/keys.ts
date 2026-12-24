/**
 * Whether a key is meant for an input method, such as the ones for Chinese and Japanese, and not for drey.
 * Safari and the Mac app say that nothing is being composed anymore when Enter or Escape ends it. Only the old key code still tells.
 */
export const composing = (e: KeyboardEvent) => e.isComposing || e.keyCode === 229;
