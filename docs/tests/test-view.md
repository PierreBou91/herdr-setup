# Test: the Test view, attachments (retest)

Attachments now accept any file, not only images. A small log file to use is ready at
`/tmp/claude-1000/-home-pierre-Perso-herdr/646f321e-5f96-4df1-8b3c-81073efff57b/scratchpad/demo-app.log`
(or use any file of yours). When you're done, send the results with the button at the bottom.

Screenshot: d=$(mktemp -d) && herdr-app shot "$d/s.png" >/dev/null && cat "$d/s.png"; rm -rf "$d"

## 5. One-click screenshot
Click "📷 Screenshot" on this step.
Expected: a thumbnail of the Herdr window appears, as before.

## 7. Attach and drop
Click "Attach…" and pick a non-image file (the demo log, a PDF, a text file); then drop another file of any kind onto this step.
Expected: both are accepted. A non-image shows as a card with a 📄 icon and its file name; an image still shows as a thumbnail. Clicking a card opens the file in its usual app.

## 12. Same file twice
Attach the same file twice to this step.
Expected: two cards with the same name; neither replaces the other.

## 13. A folder is refused
Drop a folder onto this step.
Expected: the line at the bottom says the folder can't be attached; nothing is added.

## 14. Remove an attachment
Click "remove" under one of the attachments on step 12.
Expected: that card disappears; the other stays.
