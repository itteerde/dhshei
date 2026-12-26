const { DialogV2 } = foundry.applications.api;

export async function askName(title: string, initial: string): Promise<string | null> {
  const name = await DialogV2.prompt({
    window: { title },
    content: `<input type="text" name="name" value="${foundry.utils.escapeHTML(initial)}" autofocus>`,
    ok: { callback: (_e: Event, button: HTMLButtonElement) => (button.form?.elements.namedItem("name") as HTMLInputElement).value.trim() },
  });
  return typeof name === "string" && name ? name : null;
}
