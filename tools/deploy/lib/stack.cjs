'use strict';
// SPDX-License-Identifier: AGPL-3.0-only
// One CloudFormation stack per instance. Its immutable StackId, account and
// ownership tag are checked before every operation, including deletion.
const {ecsDevices} = require('./plan.cjs');
const ref = Ref => ({Ref});
const attr = (name,field) => ({'Fn::GetAtt':[name,field]});
const resource = (Type,Properties,extra) => ({Type:'AWS::' + Type, Properties, ...extra});
const retain = {DeletionPolicy:'Retain',UpdateReplacePolicy:'Retain'};
function stack(p, payload) {
  const R = {};
  const Outputs = {};
  const ecs = p.target === 'ecs';
  const tags = [{Key:'GlassInstance',Value:p.id}];
  if (ecs) {
    R.Registry = resource('ECR::Repository',{ImageTagMutability:'IMMUTABLE',ImageScanningConfiguration:{ScanOnPush:true},Tags:tags},retain);
    Outputs.Registry = {Value:attr('Registry','RepositoryUri')};
  } else {
    R.ImportBucket = resource('S3::Bucket',{
      BucketName:p.id + '-import',
      BucketEncryption:{ServerSideEncryptionConfiguration:[{ServerSideEncryptionByDefault:{SSEAlgorithm:'AES256'}}]},
      PublicAccessBlockConfiguration:{BlockPublicAcls:true,BlockPublicPolicy:true,IgnorePublicAcls:true,RestrictPublicBuckets:true},
      Tags:tags
    });
    Outputs.Bucket = {Value:ref('ImportBucket')};
  }
  if (!payload) return {Resources:R,Outputs};
  const group = (desc,ingress) => resource('EC2::SecurityGroup',{
    GroupDescription:desc,VpcId:p.vpc,SecurityGroupIngress:[ingress],Tags:tags
  });
  const rule = (port,source) => ({IpProtocol:'tcp',FromPort:port,ToPort:port,...source});
  R.Edge = group('Glass HTTPS client',rule(443,{CidrIp:p.client}));
  R.Workload = group('Glass behind load balancer',rule(8080,{SourceSecurityGroupId:ref('Edge')}));
  R.Balancer = resource('ElasticLoadBalancingV2::LoadBalancer',{
    Type:'application',Scheme:p.public ? 'internet-facing' : 'internal',
    SecurityGroups:[ref('Edge')],Subnets:p.subnets.slice(0,2),Tags:tags
  });
  R.Group = resource('ElasticLoadBalancingV2::TargetGroup',{
    TargetType:ecs ? 'ip' : 'instance',Protocol:ecs ? 'HTTP' : 'HTTPS',Port:8080,VpcId:p.vpc,
    HealthCheckProtocol:ecs ? 'HTTP' : 'HTTPS', HealthCheckPath:'/healthz',Matcher:{HttpCode:'200'},Tags:tags,
    ...(!ecs && {Targets:[{Id:ref('Machine'),Port:8080}]})
  });
  R.Listener = resource('ElasticLoadBalancingV2::Listener',{
    LoadBalancerArn:ref('Balancer'),Protocol:'HTTPS',Port:443,
    SslPolicy:'ELBSecurityPolicy-TLS13-1-2-2021-06',Certificates:[{CertificateArn:p.cert}],
    DefaultActions:[{Type:'forward',TargetGroupArn:ref('Group')}]
  });
  R.Address = resource('Route53::RecordSet',{
    HostedZoneId:p.zone,Type:'A',Name:p.domain + '.',
    AliasTarget:{DNSName:attr('Balancer','DNSName'),HostedZoneId:attr('Balancer','CanonicalHostedZoneID')}
  });
  if (ecs) {
    R.Cluster = resource('ECS::Cluster',{Tags:tags});
    R.Logs = resource('Logs::LogGroup',{RetentionInDays:14,Tags:tags});
    R.Execution = resource('IAM::Role',{
      AssumeRolePolicyDocument:{Version:'2012-10-17',Statement:[{
        Effect:'Allow',Principal:{Service:'ecs-tasks.amazonaws.com'},Action:'sts:AssumeRole'
      }]},
      ManagedPolicyArns:['arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy'],Tags:tags
    });
    R.Data = resource('EFS::FileSystem',{Encrypted:true,FileSystemTags:tags},retain);
    R.Access = resource('EFS::AccessPoint',{
      FileSystemId:ref('Data'),AccessPointTags:tags,PosixUser:{Uid:'10001',Gid:'10001'},
      RootDirectory:{Path:'/glass',CreationInfo:{OwnerUid:'10001',OwnerGid:'10001',Permissions:'750'}}
    });
    R.Storage = group('Glass data only from the service',rule(2049,{SourceSecurityGroupId:ref('Workload')}));
    for (const [i,name] of ['MountA','MountB'].entries()) R[name] = resource('EFS::MountTarget',{
      FileSystemId:ref('Data'),SecurityGroups:[ref('Storage')],SubnetId:p.subnets[2+i]
    });
    const devices = ecsDevices(p);
    const vars = {BSG_INTERNAL_PROXY:'1',BSG_PUBLIC_ORIGIN:'https://' + p.domain,
      BSG_PRINTER_HOSTS:devices.printerHosts,BSG_MONITOR_URLS:devices.monitorUrls,
      BSG_ALLOW_OWNER_TARGETS:devices.allowOwnerTargets ? '1' : '0',
      BSG_SECURE_COOKIE:'1',BSG_PORT:'8080',BSG_HOST:'0.0.0.0',BSG_DATA_DIR:'/data'};
    R.Task = resource('ECS::TaskDefinition',{
      Family:p.id,Cpu:'1024',Memory:'2048',NetworkMode:'awsvpc',RequiresCompatibilities:['FARGATE'],
      ExecutionRoleArn:attr('Execution','Arn'),Tags:tags,
      Volumes:[{Name:'data',EFSVolumeConfiguration:{
        FilesystemId:ref('Data'),TransitEncryption:'ENABLED',AuthorizationConfig:{AccessPointId:ref('Access')}
      }}],
      ContainerDefinitions:[{
        Name:'glass',Image:ref('GlassImage'),Essential:true,PortMappings:[{ContainerPort:8080}],
        Environment:Object.entries(vars).map(([Name,Value]) => ({Name,Value})),
        MountPoints:[{SourceVolume:'data',ContainerPath:'/data'}],
        LogConfiguration:{LogDriver:'awslogs',Options:{'awslogs-group':ref('Logs'),'awslogs-region':p.region,'awslogs-stream-prefix':'glass'}}
      }]
    });
    R.Service = resource('ECS::Service',{
      Cluster:ref('Cluster'),TaskDefinition:ref('Task'),LaunchType:'FARGATE',DesiredCount:1,
      DeploymentConfiguration:{MaximumPercent:100,MinimumHealthyPercent:0,DeploymentCircuitBreaker:{Enable:true,Rollback:true}},
      HealthCheckGracePeriodSeconds:120,PropagateTags:'SERVICE',Tags:tags,
      NetworkConfiguration:{AwsvpcConfiguration:{AssignPublicIp:'DISABLED',Subnets:p.subnets.slice(2),SecurityGroups:[ref('Workload')]}},
      LoadBalancers:[{ContainerName:'glass',ContainerPort:8080,TargetGroupArn:ref('Group')}]
    },{DependsOn:['Listener','MountA','MountB']});
    Outputs.Cluster = {Value:ref('Cluster')};
    Outputs.Service = {Value:attr('Service','Name')};
    Outputs.Execution = {Value:attr('Execution','Arn')};
    Outputs.Balancer = {Value:ref('Balancer')};
    Outputs.Group = {Value:ref('Group')};
    Outputs.Image = {Value:ref('GlassImage')};
    Outputs.Logs = {Value:ref('Logs')};
    Outputs.Data = {Value:ref('Data')};
  } else {
    R.Machine = resource('EC2::Instance',{
      InstanceType:'t3.small',ImageId:payload,MetadataOptions:{HttpTokens:'required'},Tags:tags,
      NetworkInterfaces:[{DeviceIndex:'0',AssociatePublicIpAddress:false,GroupSet:[ref('Workload')],SubnetId:p.subnets[2]}]
    });
    Outputs.Machine = {Value:ref('Machine')};
  }
  return {Resources:R,Outputs,...(ecs && {Parameters:{GlassImage:{Type:'String',Default:payload,
    AllowedPattern:'[a-z0-9.-]+/[a-z0-9-]+@sha256:[0-9a-f]{64}'}}})};
}
module.exports = {stack};
