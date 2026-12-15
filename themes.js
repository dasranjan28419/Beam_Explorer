/* Color presets shared with the Python desktop app. */
(function (root) {
  const presets = {
  "Classic (Current)": {
    "bg": "#f0f0f0",
    "panel_bg": "#f0f0f0",
    "tab_bg": "#f0f0f0",
    "tab_selected_bg": "#ffffff",
    "accent": "#268cdd",
    "accent_hover": "#1f79c2",
    "text": "#222222",
    "muted_text": "#333333"
  },
  "Aurora Clay": {
    "bg": "#eef3ea",
    "panel_bg": "#dde9dd",
    "tab_bg": "#ceddce",
    "tab_selected_bg": "#f6fbf5",
    "accent": "#c05a2b",
    "accent_hover": "#a24b23",
    "text": "#1f2a1f",
    "muted_text": "#2b3c2f"
  },
  "Coastal Ink": {
    "bg": "#e8f0f3",
    "panel_bg": "#d4e2e8",
    "tab_bg": "#c5d8df",
    "tab_selected_bg": "#f3f8fa",
    "accent": "#006a86",
    "accent_hover": "#00566c",
    "text": "#1b2a33",
    "muted_text": "#2a3f4a"
  },
  "Terracotta Paper": {
    "bg": "#f7efe7",
    "panel_bg": "#ecdccf",
    "tab_bg": "#e2ccb9",
    "tab_selected_bg": "#fff8f1",
    "accent": "#b14b2b",
    "accent_hover": "#943d22",
    "text": "#34231b",
    "muted_text": "#4a3328"
  },
  "Citrus Slate": {
    "bg": "#eef2db",
    "panel_bg": "#dde4bf",
    "tab_bg": "#cfd8a7",
    "tab_selected_bg": "#f9fbe8",
    "accent": "#4f7f24",
    "accent_hover": "#41681d",
    "text": "#25321a",
    "muted_text": "#344627"
  },
  "Ruby Fog": {
    "bg": "#f3e8eb",
    "panel_bg": "#e4d3d8",
    "tab_bg": "#d8c1c8",
    "tab_selected_bg": "#fbf4f6",
    "accent": "#8f2444",
    "accent_hover": "#741d37",
    "text": "#2f1f24",
    "muted_text": "#463039"
  },
  "Midnight Mint": {
    "bg": "#dfe9e3",
    "panel_bg": "#cadcd2",
    "tab_bg": "#b7cfbf",
    "tab_selected_bg": "#eff6f1",
    "accent": "#0c5d4c",
    "accent_hover": "#094a3d",
    "text": "#173029",
    "muted_text": "#244239"
  },
  "Sandstone Navy": {
    "bg": "#efe7dd",
    "panel_bg": "#e0d3c4",
    "tab_bg": "#d1c0ae",
    "tab_selected_bg": "#f8f2eb",
    "accent": "#234a72",
    "accent_hover": "#1c3c5c",
    "text": "#232a34",
    "muted_text": "#344050"
  }
};
  const light = {
  "bg": "#f3f5f4",
  "surface": "#ffffff",
  "surface-2": "#f7f9f8",
  "ink": "#1d2a30",
  "ink-2": "#4a5a62",
  "ink-3": "#6b7a82",
  "line": "#e2e8e5",
  "accent": "#2f7d7e",
  "accent-strong": "#256566",
  "accent-soft": "#e2f1ef",
  "force": "#e0822f",
  "force-ink": "#a4541a",
  "force-soft": "#fdf0e3",
  "shear": "#3b8f4f",
  "moment": "#9c4f98",
  "deflect": "#3f6aa6",
  "rod": "#3f6aa6",
  "lin": "#8e99a3",
  "reaction": "#5f6f78",
  "dim": "#7f6fa6",
  "ok": "#2f7a45",
  "ok-bg": "#e6f4ea",
  "warn": "#8a5a14",
  "warn-bg": "#fdf1dc",
  "beam": "#a3b8c6",
  "beam-edge": "#5f7482",
  "wall": "#e0d4c2",
  "wall-hatch": "#b9aa92",
  "grid": "#d3dbd7",
  "scene-bg": "#eef2f0",
  "muted": "#4a5a62",
  "panel": "#ffffff",
  "text": "#1d2a30",
  "axis": "#8d9aa1",
  "plot-bg": "#fbfcfb"
};
  const darkColors = {
  "bg": "#101820",
  "surface": "#1a2631",
  "surface-2": "#21313e",
  "ink": "#edf3f7",
  "ink-2": "#bdcdd7",
  "ink-3": "#a5b8c5",
  "line": "#354958",
  "accent": "#377f80",
  "accent-strong": "#a2e5df",
  "accent-soft": "#254447",
  "force-ink": "#ffb976",
  "force-soft": "#463323",
  "shear": "#83ce91",
  "moment": "#d89bd5",
  "deflect": "#91bafa",
  "rod": "#91bafa",
  "lin": "#b0bdc9",
  "reaction": "#afbec9",
  "dim": "#c0a8eb",
  "ok": "#9bddad",
  "ok-bg": "#203d30",
  "warn": "#ffd391",
  "warn-bg": "#463822",
  "beam-edge": "#9bb2c1",
  "wall": "#4e4b48",
  "wall-hatch": "#8c8780",
  "grid": "#354958",
  "scene-bg": "#15212b",
  "muted": "#bdcdd7",
  "panel": "#1a2631",
  "text": "#edf3f7",
  "axis": "#9bafbd",
  "plot-bg": "#15212b"
};
  const defaultTheme = 'Midnight Mint';
  function mix(a, b, amount) {
    const channels = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
    const A = channels(a), B = channels(b);
    return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * amount).toString(16).padStart(2, '0')).join('');
  }
  function palette(name, dark = false) {
    const theme = Object.hasOwn(presets, name) ? presets[name] : presets[defaultTheme];
    if (dark) return {...light, ...darkColors,
      accent: theme.accent, 'accent-hover': theme.accent_hover, 'accent-strong': mix(theme.accent, '#ffffff', 0.65),
      'accent-soft': mix(darkColors.surface, theme.accent, 0.25)};
    return {...light, bg: theme.bg, surface: theme.tab_selected_bg,
      'surface-2': theme.panel_bg, line: theme.tab_bg,
      ink: theme.text, 'ink-2': theme.muted_text, 'ink-3': theme.muted_text,
      accent: theme.accent, 'accent-hover': theme.accent_hover, 'accent-strong': theme.accent_hover, 'accent-soft': theme.panel_bg,
      muted: theme.muted_text, text: theme.text, panel: theme.tab_selected_bg,
      axis: theme.muted_text, grid: theme.tab_bg, 'scene-bg': theme.bg,
      'plot-bg': theme.tab_selected_bg, wall: theme.panel_bg, 'wall-hatch': theme.muted_text};
  }
  const api = {presets, defaultTheme, palette};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BeamThemes = api;
})(globalThis);
