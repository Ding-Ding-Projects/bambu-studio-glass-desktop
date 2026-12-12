# Slicing for Bambu Studio Glass

This repository lets Bambu Studio Glass slice models on GitHub Actions. The app
on the owner's computer made it and is the only thing meant to use it.

How a slice goes:

1. The app seals the model and its settings with a key made on the owner's
   computer, and puts the sealed file on a draft release here.
2. The app starts the Slice workflow. It downloads the slicing engine package
   (checked against its SHA-256), opens the job with the key kept in the
   BSG_KEY secret, slices, seals the sliced file and puts it on the same draft
   release.
3. The app downloads the sealed sliced file, opens it, checks it, and deletes
   the release and the run.

The workflow only runs when the repository's owner starts it by hand or
through the app. It never runs for pushes, pull requests or forks.

What stays visible to people who can see this repository: that slices ran,
when, how long they took and the size of the sealed files. GitHub's runner
sees the opened model while it slices. Anyone given write access here could
change the workflow and read the key, so do not give anyone write access.

The engine and this workflow are licensed AGPL-3.0, like Bambu Studio.
