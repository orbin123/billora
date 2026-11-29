# Receipt printing on a Windows counter

Billora sends the saved receipt to Chrome when **Print receipt** is selected and automatic printing is enabled in that browser. Chrome can send it to the Windows default printer without operator interaction. The printer needs to be installed and available to the computer. The Epson TM-T82X pilot uses the existing USB connection and Windows printer driver.

## Set up the counter once

1. In Windows **Settings → Bluetooth & devices → Printers & scanners**, select the receipt printer. If needed, turn off **Let Windows manage my default printer** so you can set the Epson as the default. Set the correct roll width in the Epson driver's printing preferences. The workspace owner sets the matching width under **Settings → Receipt printing** in Billora.
2. Update Chrome to version 144 or later. Have the Windows administrator enable the policies below on the counter computer. These Chrome policies also affect print requests from other sites, so apply them on the counter computer where the Epson should receive those jobs.
3. Open `chrome://policy` and click **Reload policies**. Confirm `SilentPrintingEnabled` and `PrintPreviewUseSystemDefaultPrinter` both show `true` with status **OK**. Restart Chrome if needed.
4. In Billora, open **New bill → Printer setup** or **Settings → Receipt printing**, then choose **Print test receipt**. Confirm the test comes out on the Epson at the correct width without requiring any action in Chrome. Select **It printed without a dialog**. Repeat the Billora confirmation if you change browser profiles or clear site data.
5. At checkout, leave **Print receipt** selected to send the receipt after the bill is saved. Uncheck it to skip printing. To print a saved bill again, use the receipt action on the payment confirmation or in Bills.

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

Billora can tell that it asked Chrome to print. Check the Epson and the Windows print queue to see whether the job is waiting. After checking the queue, reprint the saved receipt if needed. Choose **Turn off automatic printing** in Billora to stop automatic requests in that browser. To restore the normal Chrome print dialog across sites, have the administrator disable the `SilentPrintingEnabled` policy through the same method used to enable it.
