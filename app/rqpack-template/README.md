<!-- SPDX-License-Identifier: AGPL-3.0-only -->
# Temporary packing repository

Bambu Studio Glass made this repository for one Quick pack job on a hosted
Windows runner, and deletes it when the packed disk is back on the owner's PC.

The files arrive encrypted with a password made for this job. The password is
only this repository's Actions secret. The parts sit on a draft release that
only people with write access can see, and the run log holds counts and sizes,
never file names.
