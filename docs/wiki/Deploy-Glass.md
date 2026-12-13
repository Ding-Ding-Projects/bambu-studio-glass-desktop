<!-- Made from the repository by site/wiki.mjs. Change the file it is made from, then run the script. -->

# Deploy and manage Glass

Use **Bambu Studio Glass Deploy** for the hosted workspace. The Door Monitor assistant manages a different service. The deployment assistant runs on Windows and carries its source revision in the portable executable. It never asks for a printer access code, an AWS password or a private SSH key.

## Start a deployment

1. Choose **New deployment** and a destination. Give the instance a unique name.
2. Choose a private address or the target-specific settings below. Check that the destination network is trusted before opening first registration. The first account wins ownership, so register immediately on a restricted network.
3. Select **Review**. Compare the destination, address, source revision and any costs or disk details. Go back to correct a setting. No deployment starts on review.
4. Select **Deploy**. You can cancel preparation, including browser sign-in. Once a provider starts changing resources, wait for it to finish. Do not disconnect a disk during a write.
5. Use **Check health**, then **Open Glass**. The assistant checks HTTPS and the Glass health response before handing back the link. Private certificates need a trusted installation in the browser. Compare their SHA-256 fingerprint through a trusted channel. Never turn off browser certificate verification.

The language selector supports English, Cantonese and both. The theme and language persist locally. Provider diagnostics and some control text remain in English. Use Tab, Shift+Tab, Enter and Space to operate the controls. Escape dismisses a confirmation.

## Run with Docker

Choose **This computer** for a working Docker engine and Compose v2 on the default context. Choose **SSH host** for an existing SSH connection to another Docker host. Use a private IPv4 address, a host port from 1024 to 65535 and, for SSH, a user with permission to use that engine. Establish and verify SSH host trust before starting. The assistant uses the existing client, host keys and agent. A failed connection never switches to the local engine.

Each instance uses a unique Compose project, the tracked [compose.yaml](https://github.com/Ding-Ding-Projects/bambu-studio-glass-desktop/blob/main/compose.yaml), the `glass` service and a project-specific volume mounted at `/data`. The assistant passes `GLASS_BIND`, `GLASS_PORT` and `GLASS_IMAGE`. It pulls the revision tag or specified digest, checks the OCI revision and version, and starts the checked image. If no matching image is available, choose **Build locally from the bundled source**. The build supplies the full source revision as `VCS_REF` and the version from `app/package.json` followed by a hyphen and the first twelve revision characters as `VERSION`. On SSH, the selected remote engine builds the context, so use only a host you trust with the bundled source.

**Limit first registration.** For a local or SSH deployment, enter the private IPv4 address of the computer that will create the first account in **First owner’s client IPv4 address**. For example, if the Docker host is `192.168.42.7` and you will register from a laptop at `192.168.42.10`, enter the laptop address in this field. The Review step shows the restriction. Leave it blank only if everyone who can reach Glass is trusted to register first. The first account becomes the owner. This choice applies to initial registration only.

Glass checks the connecting address it actually sees. A proxy or address translation can change it. If registration is unavailable, check the address and network path before trying again. Updates and rollback preserve the restriction. Duplicating an instance starts with the field empty, so review it again. The corresponding command-line option is `host.bat --setup-from` and Compose uses `GLASS_SETUP_CLIENT`.

For local and SSH Compose, **Printer IPv4 addresses** and **HTTPS door monitor origins** start empty. Empty lists authorize no device connections. Enter only the approved private IPv4 addresses and HTTPS origins, separated by commas. Each list accepts up to 16 distinct entries. The assistant rejects ranges, wildcards, public or loopback addresses, hostnames, embedded credentials, paths, fragments and queries. Review both lists before deploying. The assistant supplies `BSG_PRINTER_HOSTS` and `BSG_MONITOR_URLS` to that instance alone. Duplicating the settings does not grant the new instance access to these devices.

For automatic TLS verification the assistant reads the public certificate at `/data/tls/cert.pem` through the managed container. After a certificate change, verify the replacement independently before reconnecting. Docker logs are limited to the most recent lines. Treat diagnostics as private even when a line has been redacted.

## Import a virtual machine or write boot media

The published image path requires GitHub CLI with access to this repository. It checks the release target and resolved tag, asset lengths, available GitHub digests and the exact file in `SHA256SUMS.txt`. Missing or conflicting information stops the operation. For a local appliance build, the Windows Subsystem for Linux environment must provide the tools required by [the appliance builder](https://github.com/Ding-Ding-Projects/bambu-studio-glass-desktop/blob/main/appliance/build.sh) and a Docker engine capable of building the selected architecture. The assistant builds the container there, checks its version, revision and architecture, passes its exact local tag into assembly and verifies that its image ID has not changed.

| Destination | What to provide | How to verify |
| --- | --- | --- |
| VirtualBox | VBoxManage and an active bridged adapter | Enter the private IPv4 address and certificate fingerprint shown in the guest console, then choose **Verify guest**. |
| VMware Workstation | Workstation, vmrun and OVF Tool | The assistant requests EFI and bridged networking. Verify the guest as for VirtualBox. Guest tools are needed for soft lifecycle commands. |
| USB drive | Spare removable media for an x86-64 machine | A verified write compares the SHA-256 of the full image with a device readback. Boot separately. |
| Raspberry Pi | Compatible removable SD card or USB drive for arm64 | After readback, boot the Pi and look for the address on its console or in DHCP leases. |

**Writing media destroys all data on the selected disk.** Back up the device first. Refresh the list, choose the disk yourself and compare its name, number and byte count. Type the exact erase phrase. Confirm the Windows elevation prompt yourself. A missing serial number, a fixed disk, an operating system disk, an inaccessible volume or a changed device stops the operation. Some adapters report removable media as fixed. Use a supported removable reader. A cancelled prompt does not count as a write. Readback proves the image bytes only. Boot, networking and application health require separate checks.

Pair both guest services before opening the instance. Glass checks port 8080 and the network sign-in service on port 8099 against the console certificate. It also checks that a signed-out browser cannot read the sign-in controls. After pairing, you can separately verify the private Tailscale address against its own certificate. Changing the LAN address clears that second pairing.

## Deploy to AWS

Use an existing AWS CLI v2 SSO profile. **Find profiles** lists the CLI profiles. If the CLI is missing, the installation action uses an existing Chocolatey installation and Windows consent. Use **Sign in with SSO** and finish only in the official browser window, or **Check identity** for an active session. Verify the account, ARN and region. **Sign out of all AWS SSO sessions** affects other profiles using the same CLI cache.

Supply an existing VPC, two load balancer subnets and two private workload subnets in matching availability zones. Private subnets need outbound access for required services. Choose an unused hostname, its Route 53 hosted zone and a matching ACM certificate in the same region. Supply a single client IPv4 address with a `/32` mask. Use a private zone and reachable private client for internal deployments. Internet-facing deployment needs public load balancer subnets, a separate exposure confirmation and the authorized client's public address. Workloads accept port 8080 only from the load balancer. Keep Glass authentication enabled.

Private Fargate deployments can accept specific printer addresses and HTTPS monitor origins. You can also let the signed-in owner approve individual destinations. Both options start off. Confirm device access separately from billing. Existing network routes must already reach the devices. Glass creates no path into a home network. Changing the profile, account or region clears approvals. Internet-facing deployments cannot enable this access.

Review the costs before continuing. Charges may include network traffic, DNS, compute, storage, logs, the load balancer and any existing NAT infrastructure. Stopping compute leaves other charges active.

- **Fargate** uses the local Docker engine, an immutable ECR tag, a digest-pinned task, a cluster, CloudWatch logs, an IAM execution role and encrypted EFS storage. The access point gives the Glass process UID and GID 10001. Only the load balancer terminates external TLS. The task uses the internal proxy configuration.
- **EC2** needs VM Import/Export permissions and the existing `vmimport` role. The assistant stages the x86-64 image in a private stack bucket, imports a snapshot, registers a UEFI AMI and launches a private t3.small instance behind the HTTPS listener. The import object remains until you confirm **Delete temporary S3 upload**. The AMI and snapshot are preserved separately.

Review **View logs** for stack events if creation or an update stops. Check the recorded stack ID and import task in AWS before retrying a timed-out operation. Failed imports may require manual recovery of that specific upload or snapshot. Never adopt an unrelated stack to recover a deployment.

## Manage or retire an instance

The local inventory stores names, destinations, versions and provider identifiers in the assistant's user data directory. It does not store SSO passwords or SSH private keys. **Duplicate settings** opens a new review. It does not copy data, identity approvals, disk selection or billing consent. Choose a new port or hostname.

**Update** is available for Compose and Fargate when the companion carries a higher three-part release version and a different source revision. Verify it is the intended upgrade and back up data first. Compose can restore the previous image after a failed health check. Fargate uses CloudFormation rollback and restores the prior task definition after a failed endpoint check. Neither path rewinds data migrations. For a virtual machine or EC2 appliance, create a separate replacement and migrate data manually before retiring the original. Keep both until the new instance works.

**Remove** requires confirmation. A container removal preserves its data volume. Virtual machine unregistration preserves disk files. Removing an AWS stack deletes its managed compute, including an EC2 root disk. Back up first. Retained EFS, ECR, AMIs and snapshots continue to incur charges. Check their recorded identifiers in AWS. Never erase retained data without an independent backup and explicit authorization.

For EC2, deleting the stack keeps a retired record of the AMI and imported snapshot. **Check retained resources** verifies the owner account, instance tags, AMI name and backing snapshot. The separate permanent removal action displays both IDs and requires confirmation. It refuses shared resources, a snapshot backing another image and an AMI used by another instance. It deregisters the verified AMI before removing its snapshot, checking each result. A pending or failed operation keeps the record. Check billing separately for backup retention, recovery policies and other resources.

## Prepare automatic Fargate updates

Select an existing managed Fargate service. Check its account, region, stack, repository, cluster, service, target group, load balancer and dedicated update role. Opt in and choose **Export workflow draft**. The confirmation writes a local review folder in the assistant profile. It never edits a checkout, installs a role or publishes a workflow. The generated draft applies to this public Glass source repository only. Do not use it to expose private source.

1. Review `update-glass.yml.txt` and keep `GLASS_UPDATE_CONFIG.json` private. It contains deployment metadata and a restrictive session policy. Do not commit it or paste it into workflow source.
2. Configure a protected GitHub environment with the exact generated name. Limit deployment to the protected main branch, require review and set its `GLASS_UPDATE_CONFIG` variable to the exact JSON file contents without a trailing newline.
3. Use the displayed dedicated IAM role with an OIDC trust relationship limited to the GitHub provider, audience `sts.amazonaws.com` and the exact subject `repo:Ding-Ding-Projects/bambu-studio-glass-desktop:environment:<generated-name>`. Limit its permissions to the reviewed scope. The workflow requests a session restricted to the selected account, service and resources. There are no stored AWS access keys.
4. Only after approval, publish the reviewed workflow as a YAML file under `.github/workflows/`. Each main update builds without an AWS session. The deployment job checks the configuration hash and image revision before assuming the role, confirms ownership and the existing load balancer association, publishes an immutable ECR image and updates the existing CloudFormation image parameter. It waits for service stability and target health. Check the HTTPS endpoint separately from the authorized network.

Cloud charges continue while resources exist. Exporting a draft does not prove that the role, environment, publication or deployment works. Changing the target requires a new reviewed export. Do not apply a second desktop update while an automated deployment is running.

## Build and verification

The root build entrypoints invoke [the packaging script](https://github.com/Ding-Ding-Projects/bambu-studio-glass-desktop/blob/main/tools/deploy/package.ps1). Its `-PreflightOnly` mode checks the carried files before packaging. The full run checks the packaged manifest and resources, then writes `tools/deploy/dist/BambuStudio-Glass-Deploy-<version>.exe` and a checksum list. The source packer reads committed blobs, honors export exclusions, omits private key files and local configuration and verifies the archive and each entry before extraction.

Run `npm test` in `tools/deploy` for isolated validation, ownership, rollback and packaging tests. They do not deploy anything. A portable build, a launched assistant, deployment to each real provider, a disk write with verified boot and an authorized AWS deployment each require their own evidence. Workflow publication and execution, in-place appliance upgrades and verification on physical targets remain pending.
