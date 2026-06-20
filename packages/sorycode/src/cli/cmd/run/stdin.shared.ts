function promptWithStdinContext(prompt: string, stdinText: string) {
  return `${prompt}\n\n<stdin>\n${stdinText}${stdinText.endsWith("\n") ? "" : "\n"}</stdin>`
}

export function resolveRunInput(value?: string, piped?: string) {
  if (!value) {
    return piped
  }

  if (!piped) {
    return value
  }

  return promptWithStdinContext(value, piped)
}
