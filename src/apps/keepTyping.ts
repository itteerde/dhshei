/* Foundry restores focus after a re-render, but not the caret or what was just typed. */
export interface TypingState { typing?: { name: string; value: string; start: number | null; end: number | null } }

export function saveTyping(prior: HTMLElement, state: TypingState): void {
  const field = prior.ownerDocument?.activeElement as HTMLInputElement | null | undefined;
  if (!field?.name || !prior.contains(field) || !["search", "text"].includes(field.type)) return;
  state.typing = { name: field.name, value: field.value, start: field.selectionStart, end: field.selectionEnd };
}

export function restoreTyping(next: HTMLElement, state: TypingState): void {
  if (!state.typing) return;
  const field = next.querySelector<HTMLInputElement>(`input[name="${state.typing.name}"]`);
  if (!field) return;
  field.value = state.typing.value;
  field.focus();
  field.setSelectionRange(state.typing.start, state.typing.end);
}
