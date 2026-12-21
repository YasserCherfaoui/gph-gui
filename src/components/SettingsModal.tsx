import { useState } from "react";
import { X } from "lucide-react";
import type { ThemeConfig, ThemePalette } from "../types";

interface SettingsModalProps {
  themeConfig: ThemeConfig;
  presets: string[];
  hasVault: boolean;
  onChange: (next: ThemeConfig) => void;
  onApplyPreset: (preset: string) => void;
  onSavePreset: (name: string) => void;
  onSave: () => void;
  onClose: () => void;
}

const COLOR_FIELDS: Array<{ key: keyof ThemePalette; label: string }> = [
  { key: "accent", label: "Accent" },
  { key: "accent_bright", label: "Accent Bright" },
  { key: "bg", label: "Canvas" },
  { key: "bg_elev", label: "Sidebar" },
  { key: "ribbon_bg", label: "Ribbon / Bar" },
  { key: "border", label: "Border" },
  { key: "text", label: "Text" },
  { key: "muted", label: "Muted" },
  { key: "tag", label: "Tags" },
];

export function SettingsModal({
  themeConfig,
  presets,
  hasVault,
  onChange,
  onApplyPreset,
  onSavePreset,
  onSave,
  onClose,
}: SettingsModalProps) {
  const [newPresetName, setNewPresetName] = useState("");
  const mode = themeConfig.mode;
  const palette = mode === "dark" ? themeConfig.dark : themeConfig.light;

  const updateColor = (key: keyof ThemePalette, value: string) => {
    const nextPalette: ThemePalette = { ...palette, [key]: value };
    onChange({
      ...themeConfig,
      dark: mode === "dark" ? nextPalette : themeConfig.dark,
      light: mode === "light" ? nextPalette : themeConfig.light,
    });
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="settings-modal" onClick={(e) => e.stopPropagation()}>
        <div className="settings-header">
          <div>
            <strong>Appearance & Theme Settings</strong>
            <div className="settings-sub">
              Stored at <code>.gph/theme.toml</code> · Custom presets in{" "}
              <code>.gph/themes/</code>
            </div>
          </div>
          <button className="mini-icon-btn" onClick={onClose} title="Close">
            <X size={16} />
          </button>
        </div>

        <div className="settings-body">
          <div className="settings-section">
            <div className="section-title">Presets</div>
            <div className="preset-row">
              {presets.map((preset) => (
                <button
                  key={preset}
                  className={
                    themeConfig.name.toLowerCase().replace(/\s+/g, "-") === preset.toLowerCase() ||
                    themeConfig.name.toLowerCase().includes(preset.toLowerCase())
                      ? "mini-pill active"
                      : "mini-pill"
                  }
                  onClick={() => onApplyPreset(preset)}
                >
                  {preset}
                </button>
              ))}
            </div>
            <div className="preset-save-row">
              <input
                type="text"
                placeholder="New preset name (e.g. Midnight Rose)…"
                value={newPresetName}
                onChange={(e) => setNewPresetName(e.target.value)}
              />
              <button
                disabled={!hasVault || !newPresetName.trim()}
                onClick={() => {
                  onSavePreset(newPresetName.trim());
                  setNewPresetName("");
                }}
              >
                Save as Preset
              </button>
            </div>
          </div>

          <div className="settings-section">
            <div className="section-title">Mode</div>
            <div className="mode-switch">
              {(["dark", "light"] as const).map((m) => (
                <button
                  key={m}
                  className={mode === m ? "active" : ""}
                  onClick={() => onChange({ ...themeConfig, mode: m })}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          <div className="settings-section">
            <div className="section-title">Colors ({mode})</div>
            <div className="color-grid">
              {COLOR_FIELDS.map(({ key, label }) => (
                <label className="color-field" key={key}>
                  <span>{label}</span>
                  <div className="color-input-row">
                    <input
                      type="color"
                      value={palette[key]}
                      onChange={(e) => updateColor(key, e.target.value)}
                    />
                    <input
                      type="text"
                      value={palette[key]}
                      onChange={(e) => updateColor(key, e.target.value)}
                    />
                  </div>
                </label>
              ))}
            </div>
          </div>

          <div className="settings-section">
            <div className="section-title">Typography & Geometry</div>
            <div className="typo-grid">
              <label className="color-field">
                <span>Font size ({themeConfig.typography.font_size}px)</span>
                <input
                  type="range"
                  min={11}
                  max={24}
                  step={1}
                  value={themeConfig.typography.font_size}
                  onChange={(e) =>
                    onChange({
                      ...themeConfig,
                      typography: {
                        ...themeConfig.typography,
                        font_size: Number(e.target.value),
                      },
                    })
                  }
                />
              </label>
              <label className="color-field">
                <span>Line height ({themeConfig.typography.line_height.toFixed(2)})</span>
                <input
                  type="range"
                  min={1.2}
                  max={2.2}
                  step={0.05}
                  value={themeConfig.typography.line_height}
                  onChange={(e) =>
                    onChange({
                      ...themeConfig,
                      typography: {
                        ...themeConfig.typography,
                        line_height: Number(e.target.value),
                      },
                    })
                  }
                />
              </label>
              <label className="color-field">
                <span>Border radius ({themeConfig.typography.border_radius ?? 8}px)</span>
                <input
                  type="range"
                  min={0}
                  max={18}
                  step={1}
                  value={themeConfig.typography.border_radius ?? 8}
                  onChange={(e) =>
                    onChange({
                      ...themeConfig,
                      typography: {
                        ...themeConfig.typography,
                        border_radius: Number(e.target.value),
                      },
                    })
                  }
                />
              </label>
              <label className="color-field">
                <span>Monospace font</span>
                <input
                  className="text-input"
                  type="text"
                  value={themeConfig.typography.font_mono}
                  onChange={(e) =>
                    onChange({
                      ...themeConfig,
                      typography: {
                        ...themeConfig.typography,
                        font_mono: e.target.value,
                      },
                    })
                  }
                />
              </label>
            </div>
            <label className="color-field">
              <span>UI / Sans font</span>
              <input
                className="text-input"
                type="text"
                value={themeConfig.typography.font_sans}
                onChange={(e) =>
                  onChange({
                    ...themeConfig,
                    typography: {
                      ...themeConfig.typography,
                      font_sans: e.target.value,
                    },
                  })
                }
              />
            </label>
          </div>
        </div>

        <div className="settings-footer">
          <button onClick={() => onApplyPreset("obsidian")}>Reset Default</button>
          <button className="save-btn" onClick={onSave} disabled={!hasVault}>
            Save to .gph/theme.toml
          </button>
        </div>
      </div>
    </div>
  );
}
