import type { BrowserEngineSnapshot } from "@openbot/contracts/ipc";
import { BrowserEngineSettings } from "@openbot/ui/features/settings/BrowserEngineSettings";
import { useText } from "@openbot/ui/text";
import { createSignal, onSettled } from "solid-js";

export function BrowserEngineSettingsPanel() {
  const { errorMessage, t } = useText();
  const [snapshot, setSnapshot] = createSignal<BrowserEngineSnapshot | null>(null);
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);

  const api = () => window.openbot.browserEngine;

  onSettled(() => {
    void api()
      .getSnapshot()
      .then((value) => setSnapshot(value))
      .catch((cause) => setError(errorMessage(cause, t("browser.engine.failed"))));
    const stopSnapshot = api().onSnapshot((value) => setSnapshot(value));
    const stopStatus = api().onStatus((status) => {
      setSnapshot((current) => (current ? { ...current, status } : current));
    });
    return () => {
      stopSnapshot();
      stopStatus();
    };
  });

  const run = async (operation: () => Promise<BrowserEngineSnapshot>) => {
    setBusy(true);
    setError(null);
    try {
      setSnapshot(await operation());
    } catch (cause) {
      setError(errorMessage(cause, t("browser.engine.failed")));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <BrowserEngineSettings
        snapshot={snapshot()}
        busy={busy()}
        onToggle={(enabled) => void run(() => api().setPreference({ enabled }))}
        onInstall={() => void run(() => api().install())}
        onAddExtension={() => void run(() => api().chooseExtensionFolder())}
        onRemoveExtension={(path) => void run(() => api().removeExtensionFolder(path))}
        onSetExtensionEnabled={(path, enabled) => void run(() => api().setExtensionEnabled({ path, enabled }))}
        onChooseChromiumPath={() => void run(() => api().chooseChromiumPath())}
        onClearChromiumPath={() => void run(() => api().clearChromiumPath())}
      />
      {error() ? <p class="ui-settings-section-description">{error()}</p> : null}
    </>
  );
}
