// Is a receipt printer plugged in to this device? A web page can't read Windows' printer list, so the POS uses
// Chrome's USB access (WebUSB): once per device someone taps "Connect printer" and picks the printer from Chrome's
// list. From then on Chrome tells the page when that printer is plugged in or unplugged (switched on or off), without
// opening it. The bill itself still prints through Chrome's own printing (window.print, silent with --kiosk-printing).
import { useCallback, useEffect, useState } from "react";

/** auto: print when the paired USB printer is plugged in. always / never: this device's choice, whatever is plugged in. */
export type PrinterMode = "auto" | "always" | "never";

/** The printer picked on this device, remembered so it's found again when it's plugged back in. */
export interface PairedPrinter {
  vendorId: number;
  productId: number;
  serial: string | null;
  name: string;
}

/** The little of WebUSB the POS uses (TypeScript's DOM types don't have it). */
export interface UsbDeviceLike {
  vendorId: number;
  productId: number;
  serialNumber?: string | null;
  productName?: string | null;
  manufacturerName?: string | null;
}
interface UsbLike {
  getDevices(): Promise<UsbDeviceLike[]>;
  requestDevice(o: { filters: object[] }): Promise<UsbDeviceLike>;
  addEventListener(type: "connect" | "disconnect", fn: (e: Event & { device: UsbDeviceLike }) => void): void;
  removeEventListener(type: "connect" | "disconnect", fn: (e: Event & { device: UsbDeviceLike }) => void): void;
}

const MODE_KEY = "mausam.pos.printer_mode";
const PAIRED_KEY = "mausam.pos.printer";

export function usbOf(nav: unknown = typeof navigator === "undefined" ? undefined : navigator): UsbLike | null {
  const usb = (nav as { usb?: UsbLike } | undefined)?.usb;
  return usb && typeof usb.getDevices === "function" ? usb : null;
}

export function pairedFrom(d: UsbDeviceLike): PairedPrinter {
  const name = [d.manufacturerName, d.productName].filter(Boolean).join(" ").trim();
  return { vendorId: d.vendorId, productId: d.productId, serial: d.serialNumber || null, name: name || "USB printer" };
}

/** Is this USB device the paired printer? The serial number is checked only when both have one. */
export function isPaired(d: UsbDeviceLike, p: PairedPrinter | null): boolean {
  if (!p) return false;
  if (d.vendorId !== p.vendorId || d.productId !== p.productId) return false;
  return !p.serial || !d.serialNumber || d.serialNumber === p.serial;
}

/**
 * Should this device print? "auto" prints while the paired printer is plugged in and switched on. A browser that can't
 * look for USB devices (Safari on an iPad, Firefox) follows the switch in POS options instead, as every device did before.
 */
export function shouldPrint(o: { mode: PrinterMode; supported: boolean; present: boolean; options: boolean }): boolean {
  if (o.mode !== "auto") return o.mode === "always";
  return o.supported ? o.present : o.options;
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function writeJson(key: string, value: unknown) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // A full or blocked storage only means this device asks again next time.
  }
}

export interface Printer {
  /** This browser can check for a USB printer (Chrome or Edge on a computer or Android). */
  supported: boolean;
  mode: PrinterMode;
  paired: PairedPrinter | null;
  /** The paired printer is plugged in and switched on. */
  present: boolean;
  setMode: (m: PrinterMode) => void;
  /** Opens Chrome's list of USB devices; resolves to an error key when nothing was picked. */
  connect: () => Promise<"ok" | "cancelled" | "failed">;
  forget: () => void;
}

export function usePrinter(): Printer {
  const usb = usbOf();
  const [mode, setModeState] = useState<PrinterMode>(() => readJson<PrinterMode>(MODE_KEY, "auto"));
  const [paired, setPaired] = useState<PairedPrinter | null>(() => readJson<PairedPrinter | null>(PAIRED_KEY, null));
  const [present, setPresent] = useState(false);

  useEffect(() => {
    if (!usb || !paired) {
      setPresent(false);
      return;
    }
    let live = true;
    const check = () =>
      usb.getDevices().then(
        (list) => live && setPresent(list.some((d) => isPaired(d, paired))),
        () => live && setPresent(false),
      );
    void check();
    // Chrome's events say which device came or went; checking the whole list again keeps it simple and right.
    const changed = () => void check();
    usb.addEventListener("connect", changed);
    usb.addEventListener("disconnect", changed);
    return () => {
      live = false;
      usb.removeEventListener("connect", changed);
      usb.removeEventListener("disconnect", changed);
    };
  }, [usb, paired]);

  const setMode = useCallback((m: PrinterMode) => {
    writeJson(MODE_KEY, m === "auto" ? null : m);
    setModeState(m);
  }, []);

  const connect = useCallback(async () => {
    if (!usb) return "failed" as const;
    try {
      // No filter: receipt printers come from many makers, and some show up as a USB serial port rather than a printer.
      const d = await usb.requestDevice({ filters: [] });
      const p = pairedFrom(d);
      writeJson(PAIRED_KEY, p);
      setPaired(p);
      return "ok" as const;
    } catch (e) {
      return (e as { name?: string })?.name === "NotFoundError" ? ("cancelled" as const) : ("failed" as const);
    }
  }, [usb]);

  const forget = useCallback(() => {
    writeJson(PAIRED_KEY, null);
    setPaired(null);
  }, []);

  return { supported: !!usb, mode, paired, present, setMode, connect, forget };
}
