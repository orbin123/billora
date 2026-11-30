# Receipt printing on a Windows counter

Billora sends the customer receipt and kitchen order ticket (KOT) as separate print jobs. The KOT waits in Billora until the cashier removes the customer receipt and confirms. With silent printing enabled, Chrome sends each job to the Windows default printer. The Epson TM-T82X and RP327 thermal printers use their Windows printer drivers. The RP327 can print across 72 mm of an 80 mm roll. [RP327 specifications](https://rugtek.com/wp-content/uploads/2025/11/RP-327.pdf) · [Rongta RP327 Windows driver](https://www.rongtatech.com/download/)

## Set up the counter once

1. Connect the receipt printer and install the driver supplied by its manufacturer or vendor. In Windows **Settings → Bluetooth & devices → Printers & scanners**, set the receipt printer as the default. If needed, turn off **Let Windows manage my default printer**. For the 80 mm roll, save **80 × 297 mm** in the driver’s printing preferences. The workspace owner selects **80 mm** under **Settings → Receipt printing** in Billora. Use **100% / Actual size** if the driver or Chrome exposes a scale setting. Reset any custom scale left over from the pilot.
2. Update Chrome to version 144 or later. Have the Windows administrator enable the policies below on the counter computer. These Chrome policies also affect print requests from other sites, so apply them on the counter computer where the receipt printer should receive those jobs.
3. Open `chrome://policy` and click **Reload policies**. Confirm `SilentPrintingEnabled` and `PrintPreviewUseSystemDefaultPrinter` both show `true` with status **OK**. Restart Chrome if needed.
4. In Billora, open **New bill → Printer setup** or **Settings → Receipt printing**, then choose **Print test receipt**. Confirm the test comes out on the default printer without requiring any action in Chrome, with both ends of the horizontal rule visible. Select **It printed without a dialog**. Repeat the Billora confirmation if you change browser profiles or clear site data.
5. At checkout, leave **Print customer receipt after payment** selected to send the receipt when payment is saved and automatic printing is on. To start the sequence manually, select **Print customer receipt** on the payment confirmation or in Bills.
6. Take the customer receipt from the printer. Select **Receipt removed, print KOT** to send the kitchen ticket as its own job. If you close the bill while its KOT is queued, reopen it in Bills in the same browser tab to finish printing.

### Chrome policies for the Windows administrator

Use Chrome administrative templates, your device management system, or an elevated Windows PowerShell session on the counter computer. These commands enable both policies at the computer level.

```powershell
$billoraChromePolicy = 'HKLM:\SOFTWARE\Policies\Google\Chrome'
New-Item -Path $billoraChromePolicy -Force | Out-Null
New-ItemProperty -Path $billoraChromePolicy -Name SilentPrintingEnabled -PropertyType DWord -Value 1 -Force | Out-Null
New-ItemProperty -Path $billoraChromePolicy -Name PrintPreviewUseSystemDefaultPrinter -PropertyType DWord -Value 1 -Force | Out-Null
```

[Chrome silent printing policy](https://chromium.googlesource.com/chromium/src/+/refs/heads/main/components/policy/resources/templates/policy_definitions/Miscellaneous/SilentPrintingEnabled.yaml) · [Chrome system default printer policy](https://chromeenterprise.google/intl/en_ca/policies/print-preview-use-system-default-printer/)

## If a receipt does not come out

Billora can tell that it asked Chrome to print. Check the receipt printer and the Windows print queue to see whether the job is waiting. After checking the queue, reprint the saved receipt if needed. Choose **Turn off automatic printing** in Billora to stop automatic requests in that browser. To restore the normal Chrome print dialog across sites, have the administrator disable the `SilentPrintingEnabled` policy through the same method used to enable it.
