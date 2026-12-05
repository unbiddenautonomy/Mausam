# Printing bills at the counter

The POS is a web page. On the counter (the Posiflex Windows touchscreen), Chrome opens it full screen and prints every bill straight to the Rugtek receipt printer without a print pop-up.

**When a bill prints:**
- **Save & Print**: the order is closed as **paid in cash** and its bill prints with every item and price: once for dine-in, twice for a parcel (one copy after the other; the second is for the kitchen). To change this, go to **Manage → POS options → Copies of a dine-in bill / Copies of a parcel bill** in the admin app.
- **Cash / Pay**: if items were added after the last print, the bill prints again (the same number of copies) when it's paid.
- **Bill**, or tapping a bill in **Day End**: prints a copy marked "Duplicate".

The bill is laid out like the old POS's bill, with about 7 mm left blank on each side of the 80 mm roll. It has the token number at the top (tokens keep counting up and don't restart each day), then the restaurant's name, address and phone number, the date and time, DINEIN or PARCEL, and the bill number. Then come the items with their [variation] (Item, Qty, Price, Amount), the total quantity, the Grand Total, and "Thank You !! Visit Again !!". To change the heading or the footer, go to **Manage → POS options** in the admin app. The heading has one line each for the name, the address and the phone number.

## How the POS knows a printer is there

Each POS device looks for its own receipt printer. A web page can't read Windows' printer list, so it uses Chrome's USB access: once per device, someone picks the printer, and from then on Chrome tells the POS when that printer is plugged in and switched on. The printer button in the title bar shows it:

- **Printer ready** (green): the printer is plugged in and on. The button reads **Save & Print**, and bills print.
- **No printer** (grey): nothing found, or the printer is unplugged or switched off. The button reads **Save**: the order is still recorded as paid in cash and the screen clears for the next one, with no print pop-up. **Bill** and the day summary show the bill on screen instead. Switch the printer back on and the button changes back by itself.

Tap the printer button to see why, pick the printer, or print a test page. It also lets a device **Always print** or **Never print**, whatever is plugged in. A browser that can't look for USB devices (Safari on an iPad, Firefox) follows **Print on screens that can't find a printer** in **Manage → POS options** instead.

## One-time setup on the counter PC (about 15 minutes)

1. **Plug in the Rugtek** by USB and switch it on. Install its Windows driver from the CD or from rugtek.com, picking the 80 mm model. Print a Windows test page to check that it works.
2. **Make it the default printer.** Go to **Settings → Bluetooth & devices → Printers & scanners**, then turn off **Let Windows manage my default printer**. Click the Rugtek and choose **Set as default**.
3. **Set the paper size.** Still in the Rugtek's settings, open **Printing preferences**. Set the paper to **80 mm × receipt** (sometimes called "80(72) x 3276 mm" or "Roll paper 80"), then click **OK**.
4. **Set Chrome's print settings once.** In Chrome, open `https://<your address>/pos/` and log in. Open any bill and press **Ctrl+P**. Set **Destination** to the Rugtek, **Margins** to **None**, **Scale** to **Default**, and turn off **Headers and footers**. Click **Print**. Chrome remembers these settings.
5. **Make a shortcut that prints without the pop-up.** Right-click the desktop and choose **New → Shortcut**. Paste this as the location:
   ```
   "C:\Program Files\Google\Chrome\Application\chrome.exe" --kiosk --kiosk-printing https://<your address>/pos/
   ```
   Name the shortcut **Mausam POS**. From now on, open the POS from this shortcut. It opens full screen and prints to the default printer straight away. Press **Alt+F4** to close it.
6. **Pick the printer in the POS.** In the POS, tap **No printer** in the title bar, then **Connect printer**. Chrome lists the USB devices: pick the Rugtek and click **Connect**. The button turns green and reads **Printer ready**. Tap **Test print** to check. This is needed once per device.
7. **Optional: start the POS when the PC starts.** Press **Win+R**, type `shell:startup` and press Enter. Copy the **Mausam POS** shortcut into that folder.

## Two POS devices

The POS can run on two devices at once, for example the counter PC and a second touchscreen. Each device opens the same `/pos/` address and works on its own: two people can take orders, take payment or look at the day summary at the same time, each on their own screen. What they enter is shared:

- **Orders are shared.** An order taken on one device shows on the other within a few seconds, so either device can add items, print it or take payment. When it's paid or cancelled on one device, it disappears from the other.
- **Token numbers are shared** and keep counting up. If the two devices ever hand out the same token (for example while one was offline), the next tokens on both carry on after the highest one used, so the count corrects itself.
- **The day summary shows both devices' bills**, so the manager can end the day from either one.
- **Each device has its own counter letter.** The first time you open the POS on a device, pick **A** on one and **B** on the other. Bill numbers then start with that letter, so the two devices never print the same bill number.

If the internet drops, each device keeps billing on its own and catches up when it's back. Try not to change the same order on both devices at the same moment: the later change wins.

## If something goes wrong

- **A print pop-up still appears.** Chrome was opened some other way. Close every Chrome window, including any in the system tray, then open the **Mausam POS** shortcut.
- **The two copies come out joined, with no cut between them.** Open the Rugtek's **Printing preferences** and set the paper cut to cut after every page (sometimes called **Cut: Page** or **Partial cut each page**).
- **The bill is cut off, or very small.** Go back to step 3 and check the paper size is 80 mm. Then repeat step 4 and check Margins is **None**.
- **Nothing prints.** Check the printer has paper and its light is green, then print a Windows test page. If the printer is fine, tap the printer button in the POS title bar. If it says the printer is unplugged, check the USB cable. If Chrome's list doesn't show the Rugtek, choose **Always print** there instead.
- **The printer is broken.** Unplug it or switch it off (or choose **Never print** from the printer button). **Save** then records the order as paid in cash and clears the screen for the next one, other bills show on screen, and billing carries on.
