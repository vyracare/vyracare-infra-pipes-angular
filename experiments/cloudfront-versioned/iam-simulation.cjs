'use strict';
// Read-only IAM policy simulation. No IAM principals or policies are created.
const cp=require('node:child_process'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');const {releaseIamDesign}=require('./release-iam-design.cjs');
const aws=process.platform==='win32'?'aws.exe':'aws',dir=fs.mkdtempSync(path.join(os.tmpdir(),'vyracare-iam-sim-'));
try{
 const environment=process.argv[2]||'dev';
 if(!['dev','hml','production'].includes(environment))throw Error('Invalid pilot environment');
 const bucketName=`vyracare-nf-${environment}-pilot-123456abcdef`;
 const design=releaseIamDesign({account:'123456789012',bucket:bucketName,environment,...(environment==='hml'?{releaseRef:'refs/heads/release/v2026.12.09.13'}:{}),uploaderWorkflow:`vyracare/vyracare-infra-pipes-angular/.github/workflows/upload.yml@${'a'.repeat(40)}`,promoterWorkflow:`vyracare/vyracare-infra-pipes-angular/.github/workflows/promote.yml@${'b'.repeat(40)}`});
 const bucket=`arn:aws:s3:::${bucketName}`,files={};
 for(const role of ['uploader','promoter']){files[role]=path.join(dir,role+'.json');fs.writeFileSync(files[role],JSON.stringify([JSON.stringify(design[role].permissions)]))}
 function simulate(role,action,resource,context){const args=['iam','simulate-custom-policy','--policy-input-list',`file://${files[role].replace(/\\/g,'/')}`,'--action-names',action,'--resource-arns',bucket+'/'+resource,'--output','json'];if(context)args.push('--context-entries',`ContextKeyName=${context.name},ContextKeyValues=${context.value},ContextKeyType=string`);const result=JSON.parse(cp.execFileSync(aws,args,{encoding:'utf8',stdio:'pipe'}));return result.EvaluationResults[0].EvalDecision}
 const none={name:'s3:if-none-match',value:'*'},nonLiteral={name:'s3:if-none-match',value:'other'},match={name:'s3:if-match',value:'abc'};
 const other=environment==='dev'?'hml':'dev',release=`releases/${environment}/test.js`,pointer=`pointers/${environment}/current.json`;
 const cases=[['uploader','s3:PutObject',release,none,'allowed'],['uploader','s3:PutObject',release,nonLiteral,'implicitDeny'],['uploader','s3:PutObject',release,null,'implicitDeny'],['uploader','s3:PutObject',`releases/${other}/test.js`,none,'implicitDeny'],['uploader','s3:DeleteObject',release,null,'implicitDeny'],['uploader','s3:PutObject',pointer,none,'implicitDeny'],['promoter','s3:PutObject',pointer,none,'allowed'],['promoter','s3:PutObject',pointer,nonLiteral,'implicitDeny'],['promoter','s3:PutObject',pointer,match,'allowed'],['promoter','s3:PutObject',pointer,null,'implicitDeny'],['promoter','s3:PutObject',`pointers/${other}/current.json`,match,'implicitDeny'],['promoter','s3:PutObject',release,none,'implicitDeny']];
 for(const [role,action,resource,context,expected] of cases){const actual=simulate(role,action,resource,context);assert.equal(actual,expected,`${role} ${action} ${resource}`)}
 console.log(JSON.stringify({success:true,environment,cases:cases.length,resourcesCreated:0}));
}finally{for(const name of ['uploader.json','promoter.json']){const file=path.join(dir,name);if(fs.existsSync(file))fs.unlinkSync(file)}fs.rmdirSync(dir)}
