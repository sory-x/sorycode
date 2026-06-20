import path from "path"

function sliceAfterMatch(filePath: string, searchRoots: string[]) {
  const normalizedPath = filePath.replaceAll("\\", "/")
  for (const searchRoot of searchRoots) {
    const index = normalizedPath.indexOf(searchRoot)
    if (index === -1) continue
    return normalizedPath.slice(index + searchRoot.length)
  }
}

export function configEntryNameFromPath(filePath: string, searchRoots: string[]) {
  const candidate = sliceAfterMatch(filePath, searchRoots) ?? path.basename(filePath)
  const ext = path.extname(candidate)
  return ext.length ? candidate.slice(0, -ext.length) : candidate
}

export function configPluginEntryNameFromPath(filePath: string, searchRoots: string[], entryDirs: string[]) {
  const normalizedPath = filePath.replaceAll("\\", "/")
  for (const searchRoot of searchRoots) {
    const index = normalizedPath.indexOf(searchRoot)
    if (index === -1) continue

    const parts = normalizedPath.slice(index + searchRoot.length).split("/")
    const plugin = parts[0]
    const entryIndex = parts.findIndex((part, i) => i > 0 && entryDirs.includes(part))
    if (!plugin || entryIndex === -1) break

    const candidate = parts.slice(entryIndex + 1).join("/")
    const ext = path.extname(candidate)
    const name = ext.length ? candidate.slice(0, -ext.length) : candidate
    return name === plugin ? plugin : `${plugin}/${name}`
  }

  return configEntryNameFromPath(filePath, searchRoots)
}
