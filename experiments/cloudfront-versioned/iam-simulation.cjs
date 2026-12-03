'use strict';
// Read-only IAM policy simulation. No IAM principals or policies are created.
const cp=require('node:child_process'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');const {releaseIamDesign}=require('./release-iam-design.cjs');
const aws=process.platform==='win32'?'aws.exe':'aws',dir=fs.mkdtempSync(path.join(os.tmpdir(),'vyracare-iam-sim-'));
try{
 const design=releaseIamDesign({account:'123456789012',bucket:'vyracare-nf-pilot-123456abcdef',environment:'dev',uploaderWorkflow:`vyracare/vyracare-infra-pipes-angular/.github/workflows/upload.yml@${'a'.repeat(40)}`,promoterWorkflow:`vyracare/vyracare-infra-pipes-angular/.github/workflows/promote.yml@${'b'.repeat(40)}`});
 const bucket='arn:aws:s3:::vyracare-nf-pilot-123456abcdef',files={};
 for(const role of ['uploader','promoter']){files[role]=path.join(dir,role+'.json');fs.writeFileSync(files[role],JSON.stringify([JSON.stringify(design[role].permissions)]))}
 function simulate(role,action,resource,context){const args=['iam','simulate-custom-policy','--policy-input-list',`file://${files[role].replace(/\\/g,'/')}`,'--action-names',action,'--resource-arns',bucket+'/'+resource,'--output','json'];if(context)args.push('--context-entries',`ContextKeyName=${context.name},ContextKeyValues=${context.value},ContextKeyType=string`);const result=JSON.parse(cp.execFileSync(aws,args,{encoding:'utf8',stdio:'pipe'}));return result.EvaluationResults[0].EvalDecision}
 const none={name:'s3:if-none-match',value:'*'},match={name:'s3:if-match',value:'abc'};
 const cases=[['uploader','s3:PutObject','releases/dev/test.js',none,'allowed'],['uploader','s3:PutObject','releases/dev/test.js',null,'implicitDeny'],['uploader','s3:PutObject','releases/hml/test.js',none,'implicitDeny'],['uploader','s3:DeleteObject','releases/dev/test.js',null,'implicitDeny'],['uploader','s3:PutObject','pointers/dev/current.json',none,'implicitDeny'],['promoter','s3:PutObject','pointers/dev/current.json',none,'allowed'],['promoter','s3:PutObject','pointers/dev/current.json',match,'allowed'],['promoter','s3:PutObject','pointers/dev/current.json',null,'implicitDeny'],['promoter','s3:PutObject','pointers/hml/current.json',match,'implicitDeny'],['promoter','s3:PutObject','releases/dev/test.js',none,'implicitDeny']];
 for(const [role,action,resource,context,expected] of cases){const actual=simulate(role,action,resource,context);assert.equal(actual,expected,`${role} ${action} ${resource}`)}
 console.log(JSON.stringify({success:true,cases:cases.length,resourcesCreated:0}));
}finally{fs.rmSync(dir,{recursive:true,force:true})}
