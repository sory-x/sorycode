import { describe, expect, test } from "bun:test"

import { PermissionPolicy } from "../src/permission/policy"
import { bashPatternRisk, filterPersistableAlwaysPatterns } from "../src/permission/exec-policy"

describe("permission exec-policy guardrails", () => {
  test("classifies broad bash prefixes", () => {
    expect(bashPatternRisk("git *")).toBe("broad_prefix")
    expect(bashPatternRisk("bash -lc *")).toBe("broad_prefix")
    expect(bashPatternRisk("bun add *")).toBe("broad_prefix")
    expect(bashPatternRisk("npm install *")).toBe("broad_prefix")
    expect(bashPatternRisk("git status *")).toBe("safe")
  })

  test("classifies dangerous command families", () => {
    expect(bashPatternRisk("rm *")).toBe("dangerous")
    expect(bashPatternRisk("Remove-Item *")).toBe("dangerous")
    expect(bashPatternRisk("chmod *")).toBe("dangerous")
    expect(bashPatternRisk("sudo *")).toBe("dangerous")
    expect(bashPatternRisk("apt *")).toBe("dangerous")
    expect(bashPatternRisk("systemctl *")).toBe("dangerous")
  })

  test("filters only auto-persisted bash always patterns", () => {
    expect(
      filterPersistableAlwaysPatterns("bash", ["git *", "git status *", "rm *", "cargo install *", "npm run build *"]),
    ).toEqual(["git status *", "npm run build *"])
    expect(filterPersistableAlwaysPatterns("edit", ["*"])).toEqual(["*"])
  })

  test("reports risky bash allow patterns", () => {
    expect(
      PermissionPolicy.report({
        bash: {
          "git *": "allow",
          "rm *": "allow",
          "git status *": "allow",
        },
      }).findings.map((finding) => [finding.level, finding.rule?.pattern]),
    ).toContainEqual(["warning", "git *"])
    expect(
      PermissionPolicy.report({
        bash: {
          "git *": "allow",
          "rm *": "allow",
          "git status *": "allow",
        },
      }).findings.map((finding) => [finding.level, finding.rule?.pattern]),
    ).toContainEqual(["error", "rm *"])
  })
})
