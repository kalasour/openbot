import { Effect } from "effect";
import type { BrowserEngineService } from "../browser-engine-service";
import type { LanguageService } from "../language-service";
import {
  parseBrowserEnginePreferenceChange,
  parseExtensionEnabledInput,
  parseExtensionFolderPath,
} from "./browser-engine-inputs";
import { handler, type IpcGroupHandlers, payloadHandler } from "./define-ipc-group";

export interface BrowserEngineIpcDependencies {
  browserEngine: BrowserEngineService;
  language: Pick<LanguageService, "translate">;
}

export function browserEngineIpcHandlers({
  browserEngine,
  language,
}: BrowserEngineIpcDependencies): Pick<IpcGroupHandlers, "browserEngine"> {
  return {
    browserEngine: {
      getSnapshot: handler(() => Effect.runPromise(browserEngine.snapshot())),
      getPreference: handler(() => browserEngine.preference()),
      setPreference: payloadHandler(parseBrowserEnginePreferenceChange, (change) =>
        Effect.runPromise(browserEngine.setPreference(change)),
      ),
      install: handler(() => Effect.runPromise(browserEngine.install())),
      chooseExtensionFolder: handler(() =>
        browserEngine.chooseExtensionFolder(language.translate("browser.engine.chooseExtensionFolder")),
      ),
      removeExtensionFolder: payloadHandler(parseExtensionFolderPath, (path) =>
        browserEngine.removeExtensionFolder(path),
      ),
      setExtensionEnabled: payloadHandler(parseExtensionEnabledInput, ({ path, enabled }) =>
        browserEngine.setExtensionEnabled(path, enabled),
      ),
      chooseChromiumPath: handler(() =>
        browserEngine.chooseChromiumPath(language.translate("browser.engine.chooseChromiumPath")),
      ),
      clearChromiumPath: handler(() => browserEngine.clearChromiumPath()),
    },
  };
}
