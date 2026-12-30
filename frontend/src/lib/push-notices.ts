"use client";

import { useCallback, useEffect, useState } from "react";

import {
  deletePushSubscription,
  getPushPublicKey,
  isPushSubscriptionActive,
  savePushSubscription,
  type DashboardNotificationSurface,
} from "@/lib/api";

const MESSAGES = {
  on: "Listo. Le avisaremos en este equipo cuando haya un informe nuevo.",
  off: "Este equipo ya no recibirá avisos.",
  blocked:
    "El navegador tiene bloqueados los avisos de este sitio. Permítalos en la configuración del navegador e intente otra vez.",
  failed: "No se pudieron cambiar los avisos. Intente nuevamente.",
  homeScreen:
    "Para recibir avisos en el iPhone o iPad, agregue el portal a la pantalla de inicio y ábralo desde ahí.",
} as const;

async function getRegistration() {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    return null;
  }

  return (await navigator.serviceWorker.getRegistration("/")) ?? null;
}

const needsHomeScreen = () =>
  /iPhone|iPad/.test(navigator.userAgent) && !("PushManager" in window);

/** Notices of the installed app: on and off for this browser, only where they work. */
export function usePushNotices(surface: DashboardNotificationSurface, isVisible: boolean) {
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [isOn, setIsOn] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (surface === "admin" || !isVisible) return;

    let isCurrent = true;

    async function load(owner: "clinic" | "particular") {
      const registration = await getRegistration();
      if (!registration && !needsHomeScreen()) return;

      const key = await getPushPublicKey(owner);
      if (!isCurrent || !key) return;

      if (!registration) {
        setMessage(MESSAGES.homeScreen);
        return;
      }

      const subscription = await registration.pushManager.getSubscription();
      // The browser may be subscribed for another account: only the server knows.
      const isOwned = subscription
        ? await isPushSubscriptionActive(owner, subscription.endpoint)
        : false;
      if (!isCurrent) return;

      setPublicKey(key);
      setIsOn(isOwned);
    }

    load(surface).catch(() => undefined);

    return () => {
      isCurrent = false;
      setMessage(null);
    };
  }, [isVisible, surface]);

  const toggle = useCallback(async () => {
    if (surface === "admin" || !publicKey) return;

    setIsBusy(true);
    setMessage(null);

    try {
      // Asked first: Safari only shows the question right after the click.
      if (!isOn && (await Notification.requestPermission()) !== "granted") {
        setMessage(MESSAGES.blocked);
        return;
      }

      const registration = await getRegistration();
      const current = await registration?.pushManager.getSubscription();

      if (isOn) {
        if (current) {
          await deletePushSubscription(surface, current.endpoint);
          await current.unsubscribe();
        }
        setIsOn(false);
        setMessage(MESSAGES.off);
        return;
      }

      // One left by another account or key would keep its old owner.
      await current?.unsubscribe();
      const subscription = await registration!.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: publicKey,
      });
      await savePushSubscription(surface, subscription.toJSON());
      setIsOn(true);
      setMessage(MESSAGES.on);
    } catch {
      setMessage(MESSAGES.failed);
    } finally {
      setIsBusy(false);
    }
  }, [isOn, publicKey, surface]);

  return { isOffered: publicKey !== null, isOn, isBusy, message, toggle };
}
