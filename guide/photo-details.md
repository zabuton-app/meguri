# Photo details

![A photo's detail view with its camera and lens tags, its capture date and exposure chips, and the Photo details section listing the camera's settings](../docs/assets/photo-details.png)

Cameras and phones write down when and how each photo was taken, in its EXIF. Meguri reads it when it scans a photo, so photos have a **capture date**: they find their day in the [timeline](./timeline) and the contribution graph when set to **Captured**, and the captured-date filter and sort include them. Photos already in your library are read on the next scan.

Open a photo to see what its EXIF says:

- Below the note, chips show when the file was captured, in this computer's time zone, along with the camera, the lens, the exposure (`f/5.6 · 1/250s · ISO 200`) and the focal length — each only when the photo gives it. The **Captured** chip shows for videos with a recording date too.
- The **Photo details** section lists the rest, like a file's properties in your file manager: the local time where the photo was taken (with its time zone), camera, lens, aperture, exposure time, ISO, exposure bias, focal length, metering mode, flash, white balance, exposure program, dimensions, software, author and copyright. Only the fields the photo has are listed. Its location is not shown.

The scan also gives each photo a `camera:` and a `lens:` tag, so the Tags screen counts your photos by camera and lens. Click one on a photo to find every photo taken with it.
