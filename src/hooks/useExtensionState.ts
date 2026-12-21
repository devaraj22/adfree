import { useCallback, useEffect, useState } from 'react';
import type { CompiledSummary, ExtensionSettings } from '../core/types';
import {
  createDefaultSettings,
  loadCompiledSummary,
  loadSettings,
  STORAGE_KEYS,
  subscribeStorageChanges,
  updateSettings,
} from '../services/storage.service';

export function useExtensionState() {
  const [settings, setSettings] = useState<ExtensionSettings>(() =>
    createDefaultSettings()
  );
  const [summary, setSummary] = useState<CompiledSummary | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let active = true;

    void Promise.all([loadSettings(), loadCompiledSummary()]).then(
      ([loadedSettings, loadedSummary]) => {
        if (!active) return;
        setSettings(loadedSettings);
        setSummary(loadedSummary);
        setLoaded(true);
      }
    );

    const unsubscribe = subscribeStorageChanges(
      [STORAGE_KEYS.SETTINGS, STORAGE_KEYS.COMPILED_SUMMARY],
      (changedKeys) => {
        if (changedKeys.includes(STORAGE_KEYS.SETTINGS)) {
          void loadSettings().then((next) => {
            if (active) setSettings(next);
          });
        }
        if (changedKeys.includes(STORAGE_KEYS.COMPILED_SUMMARY)) {
          void loadCompiledSummary().then((next) => {
            if (active) setSummary(next);
          });
        }
      }
    );

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const mutateSettings = useCallback(
    async (updater: (current: ExtensionSettings) => ExtensionSettings) => {
      const next = await updateSettings((prev) => ({
        ...updater(prev),
        lastSyncedAt: new Date().toISOString(),
      }));
      setSettings(next);
      return next;
    },
    []
  );

  return { settings, summary, loaded, mutateSettings };
}
