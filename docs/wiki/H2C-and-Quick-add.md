<!-- Made from the repository by site/wiki.mjs. Change the file it is made from, then run the script. -->

# Prepare an H2C plate and save a LAN printer

## Pick a slicing preset

Choose **H2C** first in setup to start with its **0.4 mm** preset when installed. If a valid printer preset is already saved, Prepare keeps it. To change it, open **Prepare** and search for **H2C** under Printer preset. The full engine supplies separate 0.2, 0.4, 0.6 and 0.8 mm presets. Check the selected process and Ink after switching. The walls-only bed setting changes the plate size and does not install a slicing preset.

The full H2C profile declares a 330 × 320 mm plate and a 325 mm maximum height. Tool 1 reaches X 0 to 325 mm and Z 320 mm. Tool 2 reaches X 25 to 330 mm and Z 325 mm. Both cover Y 0 to 320 mm. Keep parts that use both tools inside their shared area. The wrapping detection region is separate from bed exclusions.

## Save a printer while reviewing a job

1. Open **Send print job**. Choose **Quick add printer** (+) beside the printer list, even if the list is empty.
2. Enter a name, IP address, serial and access code from the printer. Leave **Detect automatically** on for a serial beginning with `31B`, or select **H2C** manually. Firmware model identifiers `O1C` and `O1C2` both identify an H2C.
3. Choose **Add printer**. The new printer is selected in Device and Send print. The job name, plate and print options stay in place. Check the Ink assignments for the new printer.
4. Review the selection before choosing **Send**. Saving alone never connects, queues or uploads the job. To cancel just the form, press Escape or choose its Cancel button. If a dropdown is open, Escape closes that list first.

## If the destination changes

Leave the dialog open. If the saved printer disappears, is replaced or loses its reviewed connection, **Send** stops. Choose the printer again or use **Quick add printer**. Check the displayed destination and Ink assignments. The job name, plate and print options stay in the dialog. A slot can keep its assignment when its number, Ink type and colour still match. Choose a new slot for any missing match.

An unreadable printer list does not mean the workshop is empty. Restore secure storage and choose **Refresh printers**. A separately configured door monitor can still queue an eligible G-code file. Its queue does not reconnect a missing direct destination.

If an upload or print start cannot be confirmed, check the file and active job on the printer before reopening Send. If the file arrived but printing did not start, check the stored file first. The dialog blocks another submission to avoid sending it twice.

A duplicate serial cannot replace an existing printer or its trusted certificate. Select the existing printer instead. If secure storage is unavailable, saving stops. Access codes are encrypted by the operating system and never returned in the saved printer list. See [LAN connection details](Printers-on-your-network) for firmware requirements.

Local checks cover model recognition, profile geometry, concurrent saves, duplicate protection, encrypted storage and simulated transfers. Physical H2C operation remains unverified.
