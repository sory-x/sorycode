;(function () {
  var key = "sorycode-theme-id"
  var themeId = localStorage.getItem(key) || "sorycode-2"

  if (themeId === "oc-1" || themeId === "oc-2") {
    themeId = "sorycode-2"
    localStorage.setItem(key, themeId)
    localStorage.removeItem("sorycode-theme-css-light")
    localStorage.removeItem("sorycode-theme-css-dark")
  }

  var scheme = localStorage.getItem("sorycode-color-scheme") || "system"
  var isDark = scheme === "dark" || (scheme === "system" && matchMedia("(prefers-color-scheme: dark)").matches)
  var mode = isDark ? "dark" : "light"

  document.documentElement.dataset.theme = themeId
  document.documentElement.dataset.colorScheme = mode

  if (themeId === "sorycode-2") return

  var css = localStorage.getItem("sorycode-theme-css-" + mode)
  if (css) {
    var style = document.createElement("style")
    style.id = "sorycode-theme-preload"
    style.textContent =
      ":root{color-scheme:" +
      mode +
      ";--text-mix-blend-mode:" +
      (isDark ? "plus-lighter" : "multiply") +
      ";" +
      css +
      "}"
    document.head.appendChild(style)
  }
})()
