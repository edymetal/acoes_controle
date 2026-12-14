import { useEffect, useState } from "react";
import { getDatabase, onValue, ref, runTransaction } from "firebase/database";
import { auth } from "../firebase";
import type { StrategySettings } from "../types";
import { loadStrategySettings, normalizeStrategySettings, saveStrategySettings } from "./settings";
import { decodePositions, encodePositions, mergePositions, migratePositions } from "./positionSync";

function positionsRef() {
  const user = auth.currentUser;
  if (!user) throw new Error("Sessão encerrada");
  return ref(getDatabase(auth.app), "stockPositions/" + user.uid);
}

export function usePositionSync() {
  const [settings, setSettings] = useState(loadStrategySettings);
  const [connected, setConnected] = useState(false);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const target = positionsRef();
    let active = true;
    const timeout = window.setTimeout(() => setStatus("error"), 10000);
    const fail = () => {
      if (active) setStatus("error");
    };
    const stopConnection = onValue(ref(getDatabase(auth.app), ".info/connected"), snapshot => {
      setConnected(snapshot.val() === true);
    });
    const stop = onValue(target, async snapshot => {
      try {
        let value = snapshot.val();
        if (value === null) {
          const local = loadStrategySettings().positionSizeByTicker;
          // Um navegador novo não deve impedir a migração de outro dispositivo.
          if (Object.keys(local).length) {
            const result = await runTransaction(target, current =>
              migratePositions(current, local), { applyLocally: false });
            if (!active || !result.committed) return;
            value = result.snapshot.val();
          }
        }
        const sizes = value === null ? {} : decodePositions(value);
        setSettings(previous => ({ ...previous, positionSizeByTicker: sizes }));
        window.clearTimeout(timeout);
        setStatus("ready");
      } catch { fail(); }
    }, fail);
    return () => {
      active = false;
      window.clearTimeout(timeout);
      stop();
      stopConnection();
    };
  }, [attempt]);

  useEffect(() => {
    if (status === "ready") {
      try { saveStrategySettings(settings); } catch { /* A nuvem continua disponível. */ }
    }
  }, [settings, status]);

  const available = connected && status === "ready";
  const updateSettings = async (draft: StrategySettings, reset: boolean) => {
    if (!available) throw new Error("Sem conexão com o Firebase");
    const next = normalizeStrategySettings(draft);
    const base = settings.positionSizeByTicker;
    const result = await runTransaction(positionsRef(), current => {
      const latest = current === null ? {} : decodePositions(current);
      return encodePositions(reset ? {} : mergePositions(base, next.positionSizeByTicker, latest));
    }, { applyLocally: false });
    if (!result.committed) throw new Error("Gravação não confirmada");
    const confirmed = { ...next, positionSizeByTicker: decodePositions(result.snapshot.val()) };
    setSettings(confirmed);
    saveStrategySettings(confirmed);
  };

  return { settings, updateSettings, available, loading: status === "loading",
    retry: () => { setStatus("loading"); setAttempt(previous => previous + 1); } };
}
