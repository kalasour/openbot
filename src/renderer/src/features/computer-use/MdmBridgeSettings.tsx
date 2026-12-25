import type { MdmBridgePreferenceChange, MdmBridgeState } from "@openbot/contracts/ipc";
import type { AppTranslate } from "@openbot/i18n";
import {
  Alert,
  AlertContent,
  AlertDescription,
  Badge,
  Button,
  ItemGroup,
  SettingsSection,
  SwitchField,
} from "@openbot/ui";
import { useText } from "@openbot/ui/text";
import { createSignal, onCleanup, onSettled, Show } from "solid-js";
import { mdmBridgePort } from "./mdm-bridge-port";

function connectionLabel(state: MdmBridgeState, t: AppTranslate): string {
  const connection = state.connection;
  if (connection.state === "disabled") return t("computerUse.mdm.connection.disabled");
  if (connection.state === "connected") {
    return connection.version
      ? t("computerUse.mdm.connection.connected", { version: connection.version })
      : t("computerUse.mdm.connection.connectedUnknown");
  }
  switch (connection.why) {
    case "not-installed":
      return t("computerUse.mdm.connection.notInstalled");
    case "not-running":
      return t("computerUse.mdm.connection.notRunning");
    case "forbidden":
      return t("computerUse.mdm.connection.forbidden");
    case "timeout":
      return t("computerUse.mdm.connection.timeout");
    default:
      return t("computerUse.mdm.connection.hostFailed");
  }
}

export function MdmBridgeSettings() {
  const { t, errorMessage } = useText();
  const [state, setState] = createSignal<MdmBridgeState | null>(null);
  const [loading, setLoading] = createSignal(false);
  const [testing, setTesting] = createSignal(false);
  const [saving, setSaving] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  let disposed = false;

  async function load(): Promise<void> {
    if (loading()) return;
    setLoading(true);
    setError(null);
    try {
      const next = await mdmBridgePort().mdmBridge.getState();
      if (!disposed) setState(next);
    } catch (cause) {
      if (!disposed) setError(errorMessage(cause, t("computerUse.mdm.error.load")));
    } finally {
      if (!disposed) setLoading(false);
    }
  }

  async function setPreference(change: MdmBridgePreferenceChange): Promise<void> {
    if (saving() || testing()) return;
    setSaving(true);
    setError(null);
    try {
      const next = await mdmBridgePort().mdmBridge.setPreference(change);
      if (!disposed) setState(next);
    } catch (cause) {
      if (!disposed) setError(errorMessage(cause, t("computerUse.mdm.error.load")));
    } finally {
      if (!disposed) setSaving(false);
    }
  }

  async function testConnection(): Promise<void> {
    if (testing() || saving()) return;
    setTesting(true);
    setError(null);
    try {
      const next = await mdmBridgePort().mdmBridge.testConnection();
      if (!disposed) setState(next);
    } catch (cause) {
      if (!disposed) setError(errorMessage(cause, t("computerUse.mdm.error.load")));
    } finally {
      if (!disposed) setTesting(false);
    }
  }

  onSettled(() => {
    void load();
    const stop = mdmBridgePort().mdmBridge.onPreference((next) => {
      if (!disposed) setState(next);
    });
    onCleanup(() => {
      disposed = true;
      stop();
    });
  });

  const current = () => state();

  return (
    <SettingsSection
      data-settings-row="computerUse.mdm.title"
      title={t("computerUse.mdm.title")}
      description={t("computerUse.mdm.description")}
    >
      <ItemGroup class="settings-modal-card computer-use-card">
        <SwitchField
          data-settings-row="computerUse.mdm.enabled.title"
          checked={current()?.preference.enabled === true}
          disabled={loading() || saving() || testing() || current() === null}
          onChange={(enabled) => void setPreference({ enabled })}
          label={t("computerUse.mdm.enabled.title")}
          description={t("computerUse.mdm.enabled.description")}
        />
        <Show when={current()?.preference.enabled && current()}>
          {(active) => (
            <>
              <div class="computer-use-mdm-status">
                <Badge variant={active().connection.state === "connected" ? "success-light" : "secondary"}>
                  {connectionLabel(active(), t)}
                </Badge>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  loading={testing()}
                  loadingLabel={t("computerUse.mdm.testing")}
                  disabled={saving() || loading()}
                  onClick={() => void testConnection()}
                >
                  {t("computerUse.mdm.testConnection")}
                </Button>
              </div>
              <SwitchField
                data-settings-row="computerUse.mdm.interceptDownloads.title"
                checked={active().preference.interceptDownloads === true}
                disabled={loading() || saving() || testing()}
                onChange={(interceptDownloads) => void setPreference({ interceptDownloads })}
                label={t("computerUse.mdm.interceptDownloads.title")}
                description={t("computerUse.mdm.interceptDownloads.description")}
              />
              <SwitchField
                data-settings-row="computerUse.mdm.detectMediaStreams.title"
                checked={active().preference.detectMediaStreams === true}
                disabled={loading() || saving() || testing()}
                onChange={(detectMediaStreams) => void setPreference({ detectMediaStreams })}
                label={t("computerUse.mdm.detectMediaStreams.title")}
                description={t("computerUse.mdm.detectMediaStreams.description")}
              />
              <div class="computer-use-mdm-host" data-settings-row="computerUse.mdm.hostPath.title">
                <div>
                  <div class="computer-use-mdm-host-title">{t("computerUse.mdm.hostPath.title")}</div>
                  <p class="computer-use-mdm-host-description">{t("computerUse.mdm.hostPath.description")}</p>
                  <p class="computer-use-mdm-host-path">
                    {active().preference.hostPath || active().resolvedHostPath || t("computerUse.mdm.hostPath.auto")}
                  </p>
                </div>
                <div class="computer-use-mdm-host-actions">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={saving() || testing() || loading()}
                    onClick={() => void mdmBridgePort().mdmBridge.pickHostPath().then(setState)}
                  >
                    {t("computerUse.mdm.hostPath.pick")}
                  </Button>
                  <Show when={active().preference.hostPath}>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={saving() || testing() || loading()}
                      onClick={() => void mdmBridgePort().mdmBridge.clearHostPath().then(setState)}
                    >
                      {t("computerUse.mdm.hostPath.clear")}
                    </Button>
                  </Show>
                </div>
              </div>
            </>
          )}
        </Show>
      </ItemGroup>
      <Show when={error()}>
        <Alert tone="danger" class="computer-use-alert" role="alert">
          <AlertContent>
            <AlertDescription>{error()}</AlertDescription>
          </AlertContent>
        </Alert>
      </Show>
    </SettingsSection>
  );
}
