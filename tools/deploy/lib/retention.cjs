'use strict';
// SPDX-License-Identifier: AGPL-3.0-only
const {check} = require('./plan.cjs');

const retained = p => p.target === 'ami' && !!(p.ami || p.snapshot);
const confirmation = p => [p.id,p.ami || '-',p.snapshot || '-'].join(' / ');

async function inspectRetained(p,cli) {
  check(retained(p) && /^snap-[a-f0-9]{8,17}$/.test(p.snapshot) &&
    (!p.ami || /^ami-[a-f0-9]{8,17}$/.test(p.ami)), 'Missing recorded appliance image identity.');
  const owned = item => item?.OwnerId === p.account &&
    item.Tags?.some(t => t.Key === 'GlassInstance' && t.Value === p.id);
  const lookup = (command,field,id,flag) =>
    cli('ec2',command,[flag,'self','--filters','Name=' + field + ',Values=' + id]);
  const {Snapshots:snapshots} = await lookup('describe-snapshots','snapshot-id',p.snapshot,'--owner-ids');
  const snapshot = snapshots[0];
  if (!snapshots.length) check(p.snapshotRemovalStarted,'The recorded snapshot is missing.');
  else check(snapshots.length === 1 && snapshot.SnapshotId === p.snapshot && owned(snapshot),
    'The snapshot owner or instance tag changed.');
  let image;
  if (p.ami) {
    const {Images:images} = await lookup('describe-images','image-id',p.ami,'--owners');
    image = images[0];
    if (!images.length) check(p.imageRemovalStarted,'The recorded AMI is missing.');
    else check(images.length === 1 && image.ImageId === p.ami && owned(image) &&
      image.Name === p.id + '-' + p.commit && image.BlockDeviceMappings?.length === 1 &&
      image.BlockDeviceMappings[0].Ebs?.SnapshotId === p.snapshot && !!snapshot,
      'The AMI owner, instance tag or backing snapshot changed.');
  }
  return {image,snapshot};
}
async function purgeRetained(p,raw,ctx,cli) {
  check(p.retired === true && raw.confirm === confirmation(p),'Confirm the exact retained AMI and snapshot.');
  const {image,snapshot} = await inspectRetained(p,cli);
  if (snapshot) {
    const permissions = await cli('ec2','describe-snapshot-attribute',['--snapshot-id',p.snapshot,'--attribute','createVolumePermission']);
    check(permissions.CreateVolumePermissions?.length === 0,'This snapshot is shared.');
    const users = await cli('ec2','describe-images',['--owners','self','--filters','Name=block-device-mapping.snapshot-id,Values=' + p.snapshot]);
    check(users.Images.every(item => image && item.ImageId === image.ImageId),'Another image uses this snapshot.');
  }
  if (image) {
    const permissions = await cli('ec2','describe-image-attribute',['--image-id',p.ami,'--attribute','launchPermission']);
    check(!image.Public && permissions.LaunchPermissions?.length === 0,'This image is shared.');
    const users = await cli('ec2','describe-instances',['--filters','Name=image-id,Values=' + p.ami,
      'Name=instance-state-name,Values=pending,running,shutting-down,stopping,stopped']);
    check(users.Reservations.length === 0,'Another instance uses this image.');
    p.imageRemovalStarted = true;
    ctx.save(p);
    await cli('ec2','deregister-image',['--image-id',p.ami]);
    check(!(await inspectRetained(p,cli)).image,'AMI removal is still pending. Check again before deleting the snapshot.');
  }
  if (snapshot) {
    p.snapshotRemovalStarted = true;
    ctx.save(p);
    await cli('ec2','delete-snapshot',['--snapshot-id',p.snapshot]);
    check(!(await inspectRetained(p,cli)).snapshot,'Snapshot removal is still pending.');
  }
}
module.exports = {retained,confirmation,inspectRetained,purgeRetained};
