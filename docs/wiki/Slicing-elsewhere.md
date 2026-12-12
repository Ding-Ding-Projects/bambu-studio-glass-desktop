<!-- Made from the repository by site/wiki.mjs. Change the file it is made from, then run the script. -->

# Slicing somewhere else

A slice can run on this computer or be sent to another place, sliced there and
fetched back. To the person it is the same Slice button, the same progress bar
and the same G-code in Preview. Every place does the same three steps, and the
progress names the one it is on: sending the model, slicing, downloading the
sliced file.

| Kind | Code | What it uses |
| --- | --- | --- |
| This computer | `app/slicer.cjs` | The full engine beside the app |
| Slice service | `app/destinations/http.cjs` | A server running `engine/slice-service` (Docker), over HTTP or HTTPS with an access key |
| Docker host over SSH | `app/destinations/ssh.cjs` | A Linux host with Docker; the slice image runs once per slice |
| Windows virtual machine | `app/destinations/ssh.cjs` | A Windows computer or VM with OpenSSH Server and the engine package |
| Amazon Web Services | `app/destinations/aws.cjs` | A Windows EC2 instance, an S3 bucket and Systems Manager Run Command |
| GitHub Actions | `app/destinations/github.cjs` | A public slicing repository on the person's account, made by the app |

The list, the chosen place, the wait limit and what to do when a place fails
are in `app/destinations/index.cjs`. The window reaches them through
`window.bsg.destinations`; slicing stays `window.bsg.slice(path, opts)`, and
`opts.destination: 'local'` is "Slice on this computer" for one slice.

## The rules every place follows

- The sliced file arrives as `<name>.gcode.part` and becomes `<name>.gcode`
  only when its SHA-256 matches the one the far side gave. A short or changed
  download is thrown away and an older slice of the same name is left alone.
- A result whose numbers cannot be right (a negative or year-long print time)
  is refused, on every route.
- Whatever happens, the job is removed from the far side afterwards: the job
  folder, the S3 objects, the GitHub release and run. The answer says whether
  that worked (`cleaned`).
- A slice that runs longer than the wait limit (20 minutes unless changed) is
  stopped there as well as here.
- A failure always has the same shape, so the window can show it plainly:

  ```
  { ok: false, code, error, destination: { id, kind, label }, step, stepLabel,
    canRetry, canFallBack, needsSignIn?, needsSetUp?, drumroll?, disabled? }
  ```

  The window offers Try again and Slice on this computer. With the
  "always slice here when a place fails" choice, the app slices here at once
  and the answer keeps the failure in `fellBackFrom`.
- Secrets are kept with the system key store (Electron safeStorage) and never
  go back to the window. ssh, scp, the AWS CLI and the GitHub CLI keep their
  own sign-ins; the app never sees a password or a token.

## What each place needs from the person

### Slice service

Run the image on a machine of theirs (see `engine/slice-service/README.md`),
then give the app its address and access key. Use HTTPS when it is reached
over the internet. The same service has its own drag-and-drop page with a
searchable list of sliced files.

### Docker host over SSH

- A Linux host they can reach with `ssh` using a key (no password prompts).
- Docker on the host, with the SSH user in the `docker` group.
- The slice image built on the host:
  `docker build -f engine/slice-service/Dockerfile -t bsg-slice-service .`
- Connect once with `ssh` from a terminal so this computer trusts the host's
  key. The app never accepts a new host key by itself.

### Windows virtual machine

- OpenSSH Server turned on in Windows, and a key they can sign in with.
- The engine package (`bsg-slicer-windows-x64.zip` from this repository's
  releases) unpacked to a folder with no spaces, `C:\bsg` by default.
- The same one-time `ssh` connection to trust the machine's key.

### Amazon Web Services

- The AWS CLI on this computer, with a named profile that is signed in (for
  single sign-on they run `aws sso login` themselves).
- An S3 bucket for the jobs.
- A Windows EC2 instance that is online in Systems Manager, with the engine
  package in `C:\bsg`, the AWS CLI, and an instance role that may read and
  write `bsg-jobs/` in that bucket.
- The profile needs: `s3:PutObject`, `s3:GetObject`, `s3:DeleteObject`,
  `s3:ListBucket` on the bucket, `ssm:SendCommand`, `ssm:GetCommandInvocation`,
  `ssm:CancelCommand` and `ssm:DescribeInstanceInformation`.
- The instance and the bucket cost money while they exist; that is between
  the person and AWS.

### GitHub Actions

- The GitHub CLI (`gh`) on this computer. The app's guided sign-in runs
  `gh auth login --web --scopes workflow`, shows the one-time code and opens
  `https://github.com/login/device`; the person finishes on GitHub.
- On the person's press of Set up, the app makes a public repository on their
  account (`bsg-slicing` unless they choose another name), puts the workflow,
  its sealing script and a readme in it, allows no outside actions, makes a
  32-byte key on this computer, stores it in the repository as the `BSG_KEY`
  secret and keeps it here in the system key store.
- Public repositories run Actions without using paid minutes.

How one slice goes:

1. The model and its settings are sealed here with AES-256-GCM, bound to the
   job and the direction (`app/destinations/github-template/crypt.cjs`).
2. The sealed file goes on a draft release. Draft releases are only visible
   to people with write access.
3. The app starts the Slice workflow. It runs only on `workflow_dispatch`,
   only for the repository's owner, never for pushes, pull requests or forks.
   It downloads the engine package pinned in
   `app/destinations/engine-release.json` and checks its SHA-256, opens the
   job with the secret, slices, seals the sliced file and puts it on the same
   draft release. The engine's output goes to files; the log shows step names
   only.
4. The app downloads the sealed file, opens it, checks the G-code's SHA-256,
   and deletes the release and the run.

When GitHub refuses to start the run with HTTP 422 because Actions is turned
off, the failure is `actions-disabled` with `disabled: { kind, name }`, where
`kind` is `user`, `organization` or `repository` and `name` is the account or
`owner/repository`. The window plays the drumroll and then shows that name
(boards in `design/slice-destinations`). Any other 422 is an ordinary failure.

### What the GitHub route cannot keep private

- That a slice ran, when, how long it took, the size of the sealed files and
  which engine package it used are visible to anyone who can see the
  repository and its Actions history until the run is deleted.
- The repository and the account name are public.
- GitHub's runner sees the opened model and G-code while it slices.
- Anyone given write access to the repository could change the workflow to
  read the key, so the person should give no one else write access.
- Deleting a release or a run removes it from GitHub's pages; what GitHub
  keeps internally after that is up to GitHub.

## Tests

`app/tests/destinations.test.cjs`, `slice-service.test.cjs`,
`ssh-destination.test.cjs`, `aws-destination.test.cjs` and
`github-destination.test.cjs`. Stand-ins take the place of ssh, scp, docker,
the AWS CLI, the GitHub CLI and GitHub, and the engine, so every route runs
end to end on one machine, including each failure above. The GitHub stand-in
runs the real sealing script on both sides.

Not tested against the real services: a real Docker host, a real Windows VM
(cmd and PowerShell quoting is kept to paths with no spaces for that reason),
a real AWS account, and real GitHub (draft releases through `gh release`,
the workflow on a real runner).
