import { useSyncExternalStore } from "react";

import {
  readThemePreference,
  syncThemeFromPreference,
  type ThemePreference,
  writeThemePreference,
} from "../../lib/theme-preference";

const OPTIONS: readonly { value: ThemePreference; label: string }[] = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System" },
];

function subscribeTheme(onStoreChange: () => void): () => void {
  const handler = (): void => {
    onStoreChange();
  };
  window.addEventListener("osva-theme-preference", handler);
  window.addEventListener("storage", handler);
  return () => {
    window.removeEventListener("osva-theme-preference", handler);
    window.removeEventListener("storage", handler);
  };
}

export function AuthThemeControl() {
  const preference = useSyncExternalStore(
    subscribeTheme,
    readThemePreference,
    () => "system" as ThemePreference,
  );

  return (
    <div className="auth-theme-control" role="group" aria-label="Color theme">
      {OPTIONS.map((option) => (
        <button
          key={option.value}
          type="button"
          className={`auth-theme-option${preference === option.value ? " is-active" : ""}`}
          aria-pressed={preference === option.value}
          onClick={() => {
            writeThemePreference(option.value);
            syncThemeFromPreference(option.value);
            window.dispatchEvent(new Event("osva-theme-preference"));
          }}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
