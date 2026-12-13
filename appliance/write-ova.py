#!/usr/bin/env python3
"""Wrap a stream-optimized VMDK and its OVF in a deterministic OVA archive."""

import hashlib
import io
from pathlib import Path
import sys
import tarfile


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def descriptor(disk_size, file_size):
    return f'''<?xml version="1.0" encoding="UTF-8"?>
<Envelope xmlns="http://schemas.dmtf.org/ovf/envelope/1"
          xmlns:ovf="http://schemas.dmtf.org/ovf/envelope/1"
          xmlns:rasd="http://schemas.dmtf.org/wbem/wscim/1/cim-schema/2/CIM_ResourceAllocationSettingData"
          xmlns:vssd="http://schemas.dmtf.org/wbem/wscim/1/cim-schema/2/CIM_VirtualSystemSettingData"
          xmlns:vmw="http://www.vmware.com/schema/ovf">
  <References><File ovf:id="disk-file" ovf:href="appliance.vmdk" ovf:size="{file_size}"/></References>
  <DiskSection>
    <Info>Virtual disk</Info>
    <Disk ovf:diskId="disk1" ovf:fileRef="disk-file" ovf:capacity="{disk_size}"
          ovf:format="http://www.vmware.com/interfaces/specifications/vmdk.html#streamOptimized"/>
  </DiskSection>
  <NetworkSection>
    <Info>Appliance network</Info>
    <Network ovf:name="LAN"><Description>Private Ethernet LAN</Description></Network>
  </NetworkSection>
  <VirtualSystem ovf:id="bambu-studio-glass">
    <Info>Bambu Studio Glass appliance</Info>
    <Name>Bambu Studio Glass</Name>
    <OperatingSystemSection ovf:id="94" vmw:osType="ubuntu64Guest">
      <Info>Guest operating system</Info>
      <Description>Ubuntu 24.04 LTS, 64-bit</Description>
    </OperatingSystemSection>
    <VirtualHardwareSection>
      <Info>UEFI virtual hardware</Info>
      <System>
        <vssd:ElementName>Virtual hardware</vssd:ElementName>
        <vssd:InstanceID>0</vssd:InstanceID>
        <vssd:VirtualSystemIdentifier>bambu-studio-glass</vssd:VirtualSystemIdentifier>
        <vssd:VirtualSystemType>vmx-13</vssd:VirtualSystemType>
      </System>
      <Item>
        <rasd:AllocationUnits>hertz * 10^6</rasd:AllocationUnits>
        <rasd:ElementName>2 virtual CPUs</rasd:ElementName>
        <rasd:InstanceID>1</rasd:InstanceID><rasd:ResourceType>3</rasd:ResourceType>
        <rasd:VirtualQuantity>2</rasd:VirtualQuantity>
      </Item>
      <Item>
        <rasd:AllocationUnits>byte * 2^20</rasd:AllocationUnits>
        <rasd:ElementName>4096 MiB of memory</rasd:ElementName>
        <rasd:InstanceID>2</rasd:InstanceID><rasd:ResourceType>4</rasd:ResourceType>
        <rasd:VirtualQuantity>4096</rasd:VirtualQuantity>
      </Item>
      <Item>
        <rasd:Address>0</rasd:Address><rasd:ElementName>SATA controller</rasd:ElementName>
        <rasd:InstanceID>3</rasd:InstanceID>
        <rasd:ResourceSubType>vmware.sata.ahci</rasd:ResourceSubType><rasd:ResourceType>20</rasd:ResourceType>
      </Item>
      <Item>
        <rasd:AddressOnParent>0</rasd:AddressOnParent><rasd:ElementName>Appliance disk</rasd:ElementName>
        <rasd:HostResource>ovf:/disk/disk1</rasd:HostResource><rasd:InstanceID>4</rasd:InstanceID>
        <rasd:Parent>3</rasd:Parent><rasd:ResourceType>17</rasd:ResourceType>
      </Item>
      <Item>
        <rasd:AutomaticAllocation>true</rasd:AutomaticAllocation>
        <rasd:Connection>LAN</rasd:Connection><rasd:ElementName>Ethernet</rasd:ElementName>
        <rasd:InstanceID>5</rasd:InstanceID><rasd:ResourceSubType>E1000</rasd:ResourceSubType>
        <rasd:ResourceType>10</rasd:ResourceType>
      </Item>
      <vmw:Config ovf:required="false" vmw:key="firmware" vmw:value="efi"/>
    </VirtualHardwareSection>
  </VirtualSystem>
</Envelope>
'''.encode("utf-8")


def archive_entry(name, size):
    entry = tarfile.TarInfo(name)
    entry.size = size
    entry.mode = 0o644
    return entry


def write_ova(raw_size, vmdk, output):
    vmdk_size = vmdk.stat().st_size
    ovf = descriptor(raw_size, vmdk_size)
    manifest = (
        f"SHA256(appliance.ovf)= {hashlib.sha256(ovf).hexdigest()}\n"
        f"SHA256(appliance.vmdk)= {digest(vmdk)}\n"
    ).encode("ascii")
    with tarfile.open(output, "w", format=tarfile.USTAR_FORMAT) as archive:
        archive.addfile(archive_entry("appliance.ovf", len(ovf)), io.BytesIO(ovf))
        archive.addfile(archive_entry("appliance.mf", len(manifest)), io.BytesIO(manifest))
        with vmdk.open("rb") as disk:
            archive.addfile(archive_entry("appliance.vmdk", vmdk_size), disk)


if __name__ == "__main__":
    if len(sys.argv) != 4:
        raise SystemExit("Usage: write-ova.py RAW_BYTES VMDK OVA")
    write_ova(int(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3]))
