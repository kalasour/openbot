import type {
  BrowserEngineExtensionInfo,
  BrowserEngineSnapshot,
  BrowserEngineStatusKind,
} from "@openbot/contracts/ipc";
import { For, Show } from "solid-js";
import { Badge } from "../../badge";
import { Button } from "../../button";
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemTitle } from "../../item";
import { SettingsSection } from "../../settings";
import { SwitchField } from "../../switch";
import { useText } from "../../text";

export interface BrowserEngineSettingsProps {
  snapshot: BrowserEngineSnapshot | null;
  busy?: boolean;
  onToggle: (enabled: boolean) => void;
  onInstall: () => void;
  onAddExtension: () => void;
  onRemoveExtension: (path: string) => void;
  onSetExtensionEnabled: (path: string, enabled: boolean) => void;
  onChooseChromiumPath: () => void;
  onClearChromiumPath: () => void;
}

const STATUS_KEY = {
  disabled: "browser.engine.status.disabled",
  missing: "browser.engine.status.missing",
  downloading: "browser.engine.status.downloading",
  ready: "browser.engine.status.ready",
  error: "browser.engine.status.error",
} as const satisfies Record<
  BrowserEngineStatusKind,
  | "browser.engine.status.disabled"
  | "browser.engine.status.missing"
  | "browser.engine.status.downloading"
  | "browser.engine.status.ready"
  | "browser.engine.status.error"
>;

export function BrowserEngineSettings(props: BrowserEngineSettingsProps) {
  const { t, format } = useText();
  const status = () => props.snapshot?.status;
  const preference = () => props.snapshot?.preference;
  const extensions = () => props.snapshot?.extensions ?? [];

  return (
    <SettingsSection title={t("browser.engine.title")} description={t("browser.engine.subtitle")}>
      <ItemGroup>
        <SwitchField
          data-settings-row="browser.engine.toggle"
          label={t("browser.engine.toggle")}
          description={t("browser.engine.toggleDescription")}
          checked={preference()?.enabled === true}
          disabled={props.busy}
          onChange={(enabled) => props.onToggle(enabled)}
        />
        <Item>
          <ItemContent>
            <ItemTitle>{t(STATUS_KEY[status()?.kind ?? "disabled"])}</ItemTitle>
            <Show when={status()?.error}>{(error) => <ItemDescription>{error()}</ItemDescription>}</Show>
            <Show when={status()?.kind === "downloading" && status()?.download}>
              {(download) => (
                <ItemDescription>
                  {download().totalBytes
                    ? t("browser.engine.downloadProgress", {
                        received: format.fileSize(download().receivedBytes),
                        total: format.fileSize(download().totalBytes ?? 0),
                      })
                    : t("browser.engine.downloadProgressUnknown", {
                        received: format.fileSize(download().receivedBytes),
                      })}
                </ItemDescription>
              )}
            </Show>
            <Show when={status()?.executablePath}>{(path) => <ItemDescription>{path()}</ItemDescription>}</Show>
          </ItemContent>
          <ItemActions>
            <Show when={preference()?.enabled && (status()?.kind === "missing" || status()?.kind === "error")}>
              <Button type="button" size="sm" variant="outline" loading={props.busy} onClick={() => props.onInstall()}>
                {t("browser.engine.install")}
              </Button>
            </Show>
          </ItemActions>
        </Item>
        <Item>
          <ItemContent>
            <ItemTitle>{t("browser.engine.customPath")}</ItemTitle>
            <ItemDescription>{preference()?.chromiumPath ?? t("browser.engine.customPathDescription")}</ItemDescription>
          </ItemContent>
          <ItemActions>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={props.busy}
              onClick={() => props.onChooseChromiumPath()}
            >
              {t("browser.engine.chooseChromiumPath")}
            </Button>
            <Show when={preference()?.chromiumPath}>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={props.busy}
                onClick={() => props.onClearChromiumPath()}
              >
                {t("browser.engine.clearCustomPath")}
              </Button>
            </Show>
          </ItemActions>
        </Item>
      </ItemGroup>

      <div class="ui-settings-section" style={{ "margin-top": "1.5rem" }}>
        <ItemGroup>
          <Item>
            <ItemContent>
              <ItemTitle>{t("browser.engine.extensionsTitle")}</ItemTitle>
              <Show when={extensions().length === 0}>
                <ItemDescription>{t("browser.engine.extensionsEmpty")}</ItemDescription>
              </Show>
            </ItemContent>
            <ItemActions>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={props.busy || !preference()?.enabled}
                onClick={() => props.onAddExtension()}
              >
                {t("browser.engine.addExtension")}
              </Button>
            </ItemActions>
          </Item>
          <For each={extensions()}>
            {(extension) => (
              <ExtensionRow
                extension={extension}
                busy={props.busy}
                onRemoveExtension={props.onRemoveExtension}
                onSetExtensionEnabled={props.onSetExtensionEnabled}
              />
            )}
          </For>
        </ItemGroup>
      </div>
    </SettingsSection>
  );
}

function ExtensionRow(props: {
  extension: BrowserEngineExtensionInfo;
  busy?: boolean;
  onRemoveExtension: (path: string) => void;
  onSetExtensionEnabled: (path: string, enabled: boolean) => void;
}) {
  const { t } = useText();
  const extension = () => props.extension;
  return (
    <Item>
      <ItemContent>
        <ItemTitle>
          {extension().name}{" "}
          <Badge variant="secondary">
            {t("browser.engine.manifestVersion", { version: String(extension().manifestVersion || "?") })}
          </Badge>
        </ItemTitle>
        <ItemDescription>
          {extension().version ? `v${extension().version} · ` : ""}
          {extension().path}
        </ItemDescription>
        <Show when={extension().permissions.length > 0}>
          <ItemDescription>
            {t("browser.engine.permissions", { permissions: extension().permissions.join(", ") })}
          </ItemDescription>
        </Show>
        <Show when={extension().error}>{(error) => <ItemDescription>{error()}</ItemDescription>}</Show>
      </ItemContent>
      <ItemActions>
        <SwitchField
          label={extension().enabled ? t("browser.engine.disableExtension") : t("browser.engine.enableExtension")}
          checked={extension().enabled}
          disabled={props.busy || extension().source === "env"}
          onChange={(enabled) => props.onSetExtensionEnabled(extension().path, enabled)}
        />
        <Show when={extension().source === "settings"}>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={props.busy}
            onClick={() => props.onRemoveExtension(extension().path)}
          >
            {t("browser.engine.removeExtension")}
          </Button>
        </Show>
      </ItemActions>
    </Item>
  );
}
