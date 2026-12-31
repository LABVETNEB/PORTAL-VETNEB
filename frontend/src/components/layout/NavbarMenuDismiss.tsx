"use client";

import { useEffect } from "react";

const OPEN_MENU = "[data-public-menu][open]";

/** Closes the full-screen menu with Escape or once a destination is chosen. */
export function NavbarMenuDismiss() {
  useEffect(() => {
    const openMenu = () => document.querySelector<HTMLDetailsElement>(OPEN_MENU);
    const onKeyDown = (event: KeyboardEvent) => {
      const menu = event.key === "Escape" ? openMenu() : null;

      if (!menu) return;
      menu.open = false;
      menu.querySelector("summary")?.focus();
    };
    const onClick = (event: MouseEvent) => {
      const menu = openMenu();

      if (menu && event.target instanceof Element && event.target.closest(`${OPEN_MENU} nav :is(a, button)`)) {
        menu.open = false;
      }
    };

    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("click", onClick);

    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("click", onClick);
    };
  }, []);

  return null;
}
