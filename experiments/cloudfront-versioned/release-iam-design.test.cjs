'use strict';
const {test}=require('node:test');const assert=require('node:assert/strict');const {releaseIamDesign}=require('./release-iam-design.cjs');
const opts={account:'123456789012',bucket:'vyracare-nf-pilot-123456abcdef',environment:'dev',uploaderWorkflow:`vyracare/vyracare-infra-pipes-angular/.github/workflows/upload.yml@${'a'.repeat(40)}`,promoterWorkflow:`vyracare/vyracare-infra-pipes-angular/.github/workflows/promote.yml@${'b'.repeat(40)}`};
test('separates release and pointer grants for each environment',()=>{for(const environment of ['dev','hml','production']){const p=releaseIamDesign({...opts,environment,...(environment==='hml'?{releaseRef:'refs/heads/release/v2026.12.09.13'}:{})});const u=JSON.stringify(p.uploader.permissions),r=JSON.stringify(p.promoter.permissions);assert.ok(u.includes(`/releases/${environment}/*`));assert.ok(!u.includes('current.json'));assert.ok(r.includes(`/pointers/${environment}/current.json`));assert.ok(!r.includes('/releases/'));assert.ok(!u.includes('Delete'));assert.ok(!r.includes('Delete'))}});
test('requires exact repository, environment, ref, audience and distinct pinned workflows',()=>{const p=releaseIamDesign(opts),u=p.uploader.trust.Statement[0].Condition.StringEquals,r=p.promoter.trust.Statement[0].Condition.StringEquals;assert.equal(u['token.actions.githubusercontent.com:sub'],'repo:vyracare/vyracare-app-dashboard-mfe:environment:dev');assert.equal(u['token.actions.githubusercontent.com:ref'],'refs/heads/develop');assert.equal(u['token.actions.githubusercontent.com:aud'],'sts.amazonaws.com');assert.equal(u['token.actions.githubusercontent.com:job_workflow_ref'],opts.uploaderWorkflow);assert.equal(r['token.actions.githubusercontent.com:job_workflow_ref'],opts.promoterWorkflow);assert.notEqual(u['token.actions.githubusercontent.com:job_workflow_ref'],r['token.actions.githubusercontent.com:job_workflow_ref'])});
test('supports a narrowly pinned workflow transition as an exact StringEquals list',()=>{
 const previous='c'.repeat(40),current='d'.repeat(40);
 const p=releaseIamDesign({...opts,uploaderWorkflow:[opts.uploaderWorkflow.replace(/@[a-f0-9]{40}$/,'@'+previous),opts.uploaderWorkflow.replace(/@[a-f0-9]{40}$/,'@'+current)]});
 assert.deepEqual(p.uploader.trust.Statement[0].Condition.StringEquals['token.actions.githubusercontent.com:job_workflow_ref'],[
  opts.uploaderWorkflow.replace(/@[a-f0-9]{40}$/,'@'+previous),opts.uploaderWorkflow.replace(/@[a-f0-9]{40}$/,'@'+current)
 ]);
 assert.equal(p.promoter.trust.Statement[0].Condition.StringEquals['token.actions.githubusercontent.com:job_workflow_ref'],opts.promoterWorkflow);
 assert.throws(()=>releaseIamDesign({...opts,uploaderWorkflow:[opts.uploaderWorkflow,opts.uploaderWorkflow]}));
 assert.throws(()=>releaseIamDesign({...opts,uploaderWorkflow:[opts.uploaderWorkflow,'*']}));
 assert.throws(()=>releaseIamDesign({...opts,promoterWorkflow:opts.uploaderWorkflow}));
});
test('rejects wildcards and unpinned or shared workflows',()=>{for(const patch of [{account:'*'},{bucket:'production'},{environment:'other'},{uploaderWorkflow:'*'},{uploaderWorkflow:opts.promoterWorkflow},{promoterWorkflow:opts.promoterWorkflow.replace(/@[a-f0-9]+$/,'@main')}])assert.throws(()=>releaseIamDesign({...opts,...patch}))});
test('isolated pilot bucket names must match the environment',()=>{for(const environment of ['dev','hml','production']){const bucket=`vyracare-nf-${environment}-pilot-123456abcdef`;const design=releaseIamDesign({...opts,environment,bucket,...(environment==='hml'?{releaseRef:'refs/heads/release/v2026.12.09.13'}:{})});assert.ok(JSON.stringify(design.uploader.permissions).includes(`arn:aws:s3:::${bucket}/releases/${environment}/*`));assert.throws(()=>releaseIamDesign({...opts,environment:environment==='dev'?'hml':'dev',bucket}));}});
test('allows each role to read lifecycle only on its own pilot bucket',()=>{const p=releaseIamDesign(opts);for(const role of [p.uploader,p.promoter]){const statements=role.permissions.Statement.filter(x=>x.Action==='s3:GetLifecycleConfiguration');assert.deepEqual(statements,[{Sid:'ReadBucketLifecycle',Effect:'Allow',Action:'s3:GetLifecycleConfiguration',Resource:`arn:aws:s3:::${opts.bucket}`}]);assert.ok(!JSON.stringify(role.permissions).includes('PutLifecycleConfiguration'));}});

test('keeps literal conditional create and an unqualified single-valued OIDC audience',()=>{
 for(const environment of ['dev','hml','production']){
  const p=releaseIamDesign({...opts,environment,...(environment==='hml'?{releaseRef:'refs/heads/release/v2026.12.09.13'}:{})});
  for(const [role,sid] of [[p.uploader,'CreateReleaseObjects'],[p.promoter,'CreatePointer']]){
   const condition=role.permissions.Statement.find(x=>x.Sid===sid).Condition;
   assert.deepEqual(condition,{StringEquals:{'s3:if-none-match':'*'}});
   const trust=role.trust.Statement[0].Condition;
   assert.equal(trust.StringEquals['token.actions.githubusercontent.com:aud'],'sts.amazonaws.com');
   assert.ok(!Object.keys(trust).some(operator=>operator.startsWith('ForAnyValue:')||operator.startsWith('ForAllValues:')));
  }
 }
});

test('hml requires a specific versioned release and keeps exact matching',()=>{
 const releaseRef='refs/heads/release/v2026.12.09.13';
 for(const invalid of [undefined,'refs/heads/release','refs/heads/release/*','refs/heads/release/v*','refs/heads/develop','refs/heads/release/v2026.12.09.13/extra'])assert.throws(()=>releaseIamDesign({...opts,environment:'hml',releaseRef:invalid}));
 const p=releaseIamDesign({...opts,environment:'hml',releaseRef});
 for(const role of [p.uploader,p.promoter]) {
  const condition=role.trust.Statement[0].Condition;
  assert.equal(condition.StringEquals['token.actions.githubusercontent.com:ref'],releaseRef);
  assert.equal(condition.StringLike,undefined);
 }
 assert.throws(()=>releaseIamDesign({...opts,environment:'dev',releaseRef}));
 assert.throws(()=>releaseIamDesign({...opts,environment:'production',releaseRef}));
});
