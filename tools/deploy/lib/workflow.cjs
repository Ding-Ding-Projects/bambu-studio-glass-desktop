'use strict';
// SPDX-License-Identifier: AGPL-3.0-only
// Export only. The workflow text contains no deployment addresses or cloud
// account details. Bind the private environment variable to the reviewed plan.
const {sha} = require('./source.cjs');
const {check} = require('./plan.cjs');
const project = 'Ding-Ding-Projects/bambu-studio-glass-desktop';
function target(p,options) {
  const o = p.outputs;
  const account = p.account;
  const region = p.region;
  const key = region + ':' + account;
  check(p.target === 'ecs' && !p.retired && /^[0-9]{12}$/.test(account) &&
    /^[a-z]{2}-[a-z]+-[0-9]$/.test(region) && /^glass-[0-9a-f]{24}$/.test(p.id) &&
    p.stack?.startsWith('arn:aws:cloudformation:' + key + ':stack/' + p.id + '/') &&
    /^[0-9a-f-]{36}$/.test(p.stack.split('/').at(-1)) && p.stack.split('/').length === 3,'Review the managed ECS stack.');
  check(options.project === project && options.role === 'arn:aws:iam::' + account + ':role/' + p.id + '-update',
    'Use the dedicated update role and source repository.');
  const repo = o?.Registry?.split('/')[1];
  check(/^[a-z0-9-]+$/.test(repo || '') && o.Registry === account + '.dkr.ecr.' + region + '.amazonaws.com/' + repo &&
    /^[A-Za-z0-9_-]+$/.test(o.Cluster || '') && /^[A-Za-z0-9_-]+$/.test(o.Service || '') &&
    o.Execution?.startsWith('arn:aws:iam::' + account + ':role/') &&
    /^[A-Za-z0-9+=,.@_-]+$/.test(o.Execution.split('/')[1]) && o.Execution.split('/').length === 2 &&
    o.Image?.startsWith(o.Registry + '@sha256:') && /^[a-f0-9]{64}$/.test(o.Image.split(':')[1]),
    'Deploy a managed digest-pinned ECS service before preparing updates.');
  for (const [arn,kind] of [[o.Group,'targetgroup/'],[o.Balancer,'loadbalancer/app/']])
    check(arn?.startsWith('arn:aws:elasticloadbalancing:' + key + ':' + kind) &&
      /^[a-zA-Z0-9/-]+$/.test(arn.split(':').at(-1)),'Review the managed load balancer and target group.');
  const service = 'arn:aws:ecs:' + key + ':service/' + o.Cluster + '/' + o.Service;
  const registry = 'arn:aws:ecr:' + key + ':repository/' + repo;
  const task = 'arn:aws:ecs:' + key + ':task-definition/' + p.id + ':*';
  const allow = (Resource,Action,Condition) => ({Effect:'Allow',Resource,Action,Condition});
  const policy = JSON.stringify({Version:'2012-10-17',Statement:[
    allow('*',['ecr:GetAuthorizationToken','elasticloadbalancing:DescribeTargetGroups','elasticloadbalancing:DescribeTargetHealth']),
    allow(registry,['ecr:BatchCheckLayerAvailability','ecr:CompleteLayerUpload','ecr:InitiateLayerUpload','ecr:UploadLayerPart',
      'ecr:PutImage','ecr:DescribeImages','ecr:ListTagsForResource']),
    allow(p.stack,['cloudformation:DescribeStacks','cloudformation:UpdateStack']),
    allow(service,['ecs:DescribeServices','ecs:UpdateService','ecs:ListTagsForResource']),
    allow(task,['ecs:RegisterTaskDefinition','ecs:DescribeTaskDefinition','ecs:DeregisterTaskDefinition','ecs:TagResource','ecs:ListTagsForResource']),
    allow(o.Execution,'iam:PassRole',{StringEquals:{'iam:PassedToService':'ecs-tasks.amazonaws.com'}})
  ]});
  check(policy.length <= 2048,'Target exceeds the inline session limit.');
  return {role:options.role,account,region,stack:p.stack,owner:p.id,registry:o.Registry,repo,service:o.Service,
    cluster:o.Cluster,group:o.Group,balancer:o.Balancer,policy};
}
function generate(p,options) {
  check(options.optIn === true && options.confirm === p.id,'Review this target and explicitly opt in to automatic updates.');
  const config = JSON.stringify(target(p,options));
  const digest = sha(config);
  const environment = 'glass-' + digest.slice(0,12);
  const text = [
    'name: Update managed Glass service',
    'on:',
    '  push:',
    '    branches: [main]',
    '  workflow_dispatch:',
    'permissions: {}',
    'concurrency:',
    '  group: ' + environment,
    '  cancel-in-progress: false',
    'jobs:',
    '  build:',
    "    if: github.repository == '" + project + "' && github.ref == 'refs/heads/main'",
    '    runs-on: ubuntu-24.04',
    '    timeout-minutes: 180',
    '    permissions:',
    '      contents: read',
    '    steps:',
    '      - uses: actions/checkout@v4',
    '        with:',
    '          persist-credentials: false',
    '      - name: Build the source revision',
    '        run: |',
    '          set -euo pipefail',
    '          test "$(git rev-parse HEAD)" = "$GITHUB_SHA"',
    '          version="$(jq -er .version app/package.json)-$' + '{GITHUB_SHA:0:12}"',
    '          docker build --platform linux/amd64 -f hosted/Dockerfile --build-arg VCS_REF="$GITHUB_SHA" --build-arg VERSION="$version" -t "glass:sha-$GITHUB_SHA" .',
    '          docker save "glass:sha-$GITHUB_SHA" -o "$RUNNER_TEMP/glass.tar"',
    '      - uses: actions/upload-artifact@v4',
    '        with:',
    '          name: glass-image',
    '          path: $' + '{{ runner.temp }}/glass.tar',
    '          retention-days: 1',
    '          if-no-files-found: error',
    '  deploy:',
    '    needs: build',
    '    runs-on: ubuntu-24.04',
    '    timeout-minutes: 55',
    '    environment: ' + environment,
    '    permissions:',
    '      id-token: write',
    '      actions: read',
    '    env:',
    '      TARGET: $' + '{{ vars.GLASS_UPDATE_CONFIG }}',
    '    steps:',
    '      - uses: actions/download-artifact@v4',
    '        with:',
    '          name: glass-image',
    '          path: $' + '{{ runner.temp }}',
    '      - name: Check reviewed target and image before authentication',
    '        run: |',
    '          set -euo pipefail',
    '          test "$(printf %s "$TARGET" | sha256sum | cut -d " " -f 1)" = "' + digest + '"',
    '          docker load -i "$RUNNER_TEMP/glass.tar"',
    '          docker image inspect "glass:sha-$GITHUB_SHA" | jq -e --arg sha "$GITHUB_SHA" \'.[0].Config.Labels["org.opencontainers.image.revision"] == $sha\' >/dev/null',
    '      - uses: aws-actions/configure-aws-credentials@v4',
    '        with:',
    '          role-to-assume: $' + '{{ fromJSON(env.TARGET).role }}',
    '          aws-region: $' + '{{ fromJSON(env.TARGET).region }}',
    '          allowed-account-ids: $' + '{{ fromJSON(env.TARGET).account }}',
    '          inline-session-policy: $' + '{{ fromJSON(env.TARGET).policy }}',
    '          role-session-name: glass-$' + '{{ github.run_id }}',
    '      - name: Publish and update only the selected service',
    '        run: |',
    '          set -euo pipefail',
    '          get() { jq -er ".$1" <<<"$TARGET"; }',
    '          test "$(aws sts get-caller-identity --query Account --output text)" = "$(get account)"',
    '          stack=$(get stack); repo=$(get repo); registry=$(get registry); owner=$(get owner)',
    '          stack_json=$(aws cloudformation describe-stacks --stack-name "$stack" | jq -e ".Stacks[0]")',
    '          jq -e --arg owner "$owner" --arg id "$stack" \'.StackId==$id and any(.Tags[]; .Key=="GlassInstance" and .Value==$owner)\' <<<"$stack_json" >/dev/null',
    '          for pair in Registry:registry Cluster:cluster Service:service Group:group Balancer:balancer; do',
    '            field=$(cut -d: -f1 <<<"$pair"); key=$(cut -d: -f2 <<<"$pair")',
    '            jq -e --arg f "$field" --arg v "$(get "$key")" \'any(.Outputs[]; .OutputKey==$f and .OutputValue==$v)\' <<<"$stack_json" >/dev/null',
    '          done',
    '          aws ecs describe-services --cluster "$(get cluster)" --services "$(get service)" --include TAGS | jq -e --arg owner "$owner" --arg group "$(get group)" \'(.services[0] | any(.tags[]; .key=="GlassInstance" and .value==$owner) and any(.loadBalancers[]; .targetGroupArn==$group))\' >/dev/null',
    '          host=$(cut -d/ -f1 <<<"$registry")',
    '          aws ecr get-login-password | docker login --username AWS --password-stdin "$host"',
    '          trap \'docker logout "$host" >/dev/null\' EXIT',
    '          docker tag "glass:sha-$GITHUB_SHA" "$registry:sha-$GITHUB_SHA"',
    '          docker push "$registry:sha-$GITHUB_SHA"',
    '          digest=$(aws ecr describe-images --repository-name "$repo" --image-ids imageTag="sha-$GITHUB_SHA" --query "imageDetails[0].imageDigest" --output text)',
    '          [[ "$digest" =~ ^sha256:[0-9a-f]{64}$ ]]',
    '          aws cloudformation update-stack --stack-name "$stack" --use-previous-template --capabilities CAPABILITY_IAM --parameters "ParameterKey=GlassImage,ParameterValue=$registry@$digest" >/dev/null',
    '          aws cloudformation wait stack-update-complete --stack-name "$stack"',
    '          aws ecs wait services-stable --cluster "$(get cluster)" --services "$(get service)"',
    '          aws cloudformation describe-stacks --stack-name "$stack" | jq -e --arg image "$registry@$digest" \'any(.Stacks[0].Outputs[]; .OutputKey=="Image" and .OutputValue==$image)\' >/dev/null',
    '          aws elbv2 describe-target-health --target-group-arn "$(get group)" | jq -e \'any(.TargetHealthDescriptions[]; .TargetHealth.State=="healthy")\' >/dev/null',
    ''
  ].join('\n');
  return {text,config,environment,digest};
}
module.exports = {generate,project};
