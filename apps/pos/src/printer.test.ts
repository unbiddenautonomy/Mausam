import { describe, expect, it } from "vitest";
import { isPaired, pairedFrom, shouldPrint, usbOf } from "./printer";

const rugtek = { vendorId: 0x0fe6, productId: 0x811e, serialNumber: "RP80-01", manufacturerName: "Rugtek", productName: "RP80" };

describe("finding the receipt printer", () => {
  it("remembers the picked printer by maker, model and serial number", () => {
    const p = pairedFrom(rugtek);
    expect(p).toEqual({ vendorId: 0x0fe6, productId: 0x811e, serial: "RP80-01", name: "Rugtek RP80" });
    expect(isPaired(rugtek, p)).toBe(true);
    expect(isPaired({ ...rugtek, serialNumber: "OTHER" }, p)).toBe(false);
    expect(isPaired({ ...rugtek, productId: 1 }, p)).toBe(false);
    expect(isPaired(rugtek, null)).toBe(false);
  });
  it("matches a printer with no serial number by maker and model", () => {
    const p = pairedFrom({ vendorId: 1, productId: 2 });
    expect(p.name).toBe("USB printer");
    expect(isPaired({ vendorId: 1, productId: 2, serialNumber: "x" }, p)).toBe(true);
  });
  it("knows when the browser can't look for USB devices", () => {
    expect(usbOf({})).toBeNull();
    expect(usbOf(undefined)).toBeNull();
    expect(usbOf({ usb: { getDevices: () => Promise.resolve([]) } })).not.toBeNull();
  });
});

describe("Save or Save & Print", () => {
  const auto = { mode: "auto" as const, supported: true, options: false };
  it("prints while the printer is plugged in and switched on", () => {
    expect(shouldPrint({ ...auto, present: true })).toBe(true);
    expect(shouldPrint({ ...auto, present: false })).toBe(false);
    expect(shouldPrint({ ...auto, present: false, options: true })).toBe(false);
  });
  it("follows POS options on a browser that can't look for a printer", () => {
    expect(shouldPrint({ ...auto, supported: false, present: false, options: true })).toBe(true);
    expect(shouldPrint({ ...auto, supported: false, present: false, options: false })).toBe(false);
  });
  it("lets a device always or never print", () => {
    expect(shouldPrint({ mode: "always", supported: true, present: false, options: false })).toBe(true);
    expect(shouldPrint({ mode: "never", supported: true, present: true, options: true })).toBe(false);
  });
});
